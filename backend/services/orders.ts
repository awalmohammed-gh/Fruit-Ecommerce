/**
 * Orders, checkout pricing and stock operations within a verified seller's scope.
 * Module: orders. Used by the checkout, order, admin order, seller order and delivery controllers and services.
 * Dependencies: models/Order.ts (statuses and ORDER_TRANSITIONS), models/Product.ts, models/Vendor.ts,
 * config/vendorOwnership.ts (vendorData scopes every read and write to one seller), services/notifications.ts and
 * services/orderEmails.ts.
 *
 * Concurrency and integrity (Phase 12; MARKETPLACE_PHASE_12_ORDERS.md explains each):
 * - reserveStock: one conditional decrement per line ({stock: {$gte: quantity}} with $inc), so two shoppers can't both
 *   buy the last unit. It runs inside the checkout transaction, so a later failure puts every decrement back.
 * - restoreStock: claims the order's stockRestored flag with one conditional update first and only then adds the
 *   stock back, so a cancelled order restocks exactly once even if two cancels race.
 * - setStatus: every status change is checked against ORDER_TRANSITIONS for the actor making it.
 * - transaction: wraps dependent writes; MongoDB rejects the second of two transactions writing the same document,
 *   and the retry re-reads the new state, so conflicting status changes are serialized.
 */
import { randomInt } from "node:crypto";
import mongoose, { type ClientSession } from "mongoose";
import { GREENFARM_VENDOR_ID, vendorData } from "../config/vendorOwnership.js";
import Product, { listingAvailability } from "../models/Product.js";
import Vendor, { availableVendorStatus, lockSellingVendor } from "../models/Vendor.js";
import Order, { BEFORE_RIDER, OTP_VISIBLE_STATUSES, canTransition, paymentStatus, type OrderActor, type OrderDocument, type OrderStatus } from "../models/Order.js";
import { orderTotals, roundMoney } from "../config/pricing.js";
import { HttpError } from "../middleware/errors.js";
import { orderLimits } from "../config/orderLimits.js";
import { notifyOrder, notifyStockChange, notifyVendorStock } from "./notifications.js";
import { sendOrderEmails, startOrderEmails } from "./orderEmails.js";

export interface CartLine { productId: string; quantity: number }

async function sellingVendor(vendorId: mongoose.Types.ObjectId, session: ClientSession | null) {
  return !!await Vendor.exists({ _id: vendorId, ...availableVendorStatus }).session(session);
}

/**
 * Prices a cart from the database. `problems` lists lines that can't be fulfilled
 * (removed product, not enough stock) instead of failing, so the storefront can explain them.
 * `deliveryFee` is the order's delivery rate (services/deliveryFees.ts); left out, the default fee.
 */
export async function quoteCart(vendorId: mongoose.Types.ObjectId, lines: CartLine[], session: ClientSession | null = null, deliveryFee?: number) {
  const products = await sellingVendor(vendorId, session) ? await Product.find(vendorData(vendorId).where({
    _id: { $in: lines.map((line) => line.productId) }, ...listingAvailability(vendorId),
  }, true)).session(session) : [];
  const byId = new Map(products.map((product) => [String(product._id), product]));
  const items = [];
  const problems: { productId: string; name?: string; reason: "unavailable" | "insufficient_stock"; available: number }[] = [];
  for (const line of lines) {
    const product = byId.get(line.productId);
    if (!product) { problems.push({ productId: line.productId, reason: "unavailable", available: 0 }); continue; }
    if (product.stock < line.quantity) problems.push({ productId: line.productId, name: product.name, reason: "insufficient_stock", available: product.stock });
    items.push({ product: product._id, name: product.name, image: product.image, unit: product.unit, price: product.price, quantity: line.quantity,
      originalPrice: product.originalPrice ?? product.price, stock: product.stock });
  }
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  return { items, problems, ...orderTotals(subtotal, deliveryFee) };
}

/** The seller's own low-stock level (Vendor.lowStockThreshold, 10 by default). Reads one vendor. */
async function vendorLowStock(vendorId: mongoose.Types.ObjectId, session: ClientSession) {
  const vendor = await Vendor.findById(vendorId).select("lowStockThreshold").session(session).lean();
  return vendor?.lowStockThreshold ?? 10;
}

// Conditional decrement: two shoppers can't both buy the last unit. Tells the admin when a product runs low or out.
export async function reserveStock(vendorId: mongoose.Types.ObjectId, lines: CartLine[], session: ClientSession) {
  // The reserved seller has no platform lifecycle mutations. Only independent sellers need the registry write lock.
  const selling = vendorId.equals(GREENFARM_VENDOR_ID)
    ? await sellingVendor(vendorId, session)
    : await lockSellingVendor(vendorId, session);
  if (!selling)
    throw new HttpError(409, "A seller in your cart is no longer available");
  const data = vendorData(vendorId);
  const listing = listingAvailability(vendorId);
  let threshold: number | undefined;
  for (const line of lines) {
    const before = await Product.findOneAndUpdate(data.where({ _id: line.productId, stock: { $gte: line.quantity }, ...listing }, true), { $inc: { stock: -line.quantity } },
      { session, returnDocument: "before", projection: { name: 1, stock: 1 } });
    if (!before) {
      const product = await Product.findOne(data.where({ _id: line.productId, ...listing }, true)).session(session);
      throw new HttpError(409, product ? `Only ${product.stock} of ${product.name} left. Update your cart and try again.` : "A product in your cart is no longer available");
    }
    // The existing low-stock alert uses the GreenFarm threshold and platform recipient. An independent seller's team is
    // told instead, at the business's own level (Phase 9).
    if (vendorId.equals(GREENFARM_VENDOR_ID)) await notifyStockChange(before, before.stock, before.stock - line.quantity, session);
    else await notifyVendorStock(vendorId, before, before.stock, before.stock - line.quantity, threshold ??= await vendorLowStock(vendorId, session), session);
  }
}

/**
 * Puts a cancelled order's items back into stock, once. The order's stockRestored flag is claimed first with one
 * conditional update (only a cancelled order whose flag isn't set matches); only the caller that flips it adds the
 * stock back. A second cancel, a retry or a racing request finds nothing to claim and changes nothing.
 * Call it inside the transaction that cancelled the order, after saving it. Returns whether stock was put back.
 */
export async function restoreStock(order: OrderDocument, session: ClientSession) {
  const data = vendorData(order.vendorId ?? GREENFARM_VENDOR_ID);
  const claimed = await Order.findOneAndUpdate(
    data.where({ _id: order._id, status: "Cancelled", stockRestored: { $ne: true } }, true),
    { $set: { stockRestored: true } },
    { session, projection: { items: 1 } },
  );
  if (!claimed) return false;
  // Scope every referenced product in the bulk. A removed product or a bad historical reference is skipped.
  if (claimed.items.length) await Product.bulkWrite(claimed.items.map(item => ({ updateOne: {
    filter: data.where({ _id: item.product }, true), update: { $inc: { stock: item.quantity } },
  } })), { session });
  return true;
}

export const newDeliveryOtp = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

/**
 * Moves an order to `status` and records it in the status history. Refused (409) unless ORDER_TRANSITIONS lets
 * `actor` make that change from the order's current status, so no workflow can skip or reverse a step it shouldn't.
 * Delivered cash orders are marked paid.
 */
export function setStatus(order: OrderDocument, status: OrderStatus, note: string, actor: OrderActor) {
  if (!canTransition(order.status, status, actor))
    throw new HttpError(409, `This order can't go from "${order.status}" to "${status}"`);
  order.status = status;
  order.statusHistory.push({ status, note, timestamp: new Date() });
  if (status === "Delivered" && order.paymentMethod === "cash" && !order.isPaid) {
    // Cash is collected at the door.
    order.isPaid = true;
    order.paidAt = new Date();
  }
}

/**
 * Runs `work` in a MongoDB transaction (the replica set required by connectDatabase makes this available
 * everywhere). Mongoose retries the whole callback on a transient error such as a write conflict, so `work` must
 * re-read what it changes inside the transaction. Order emails queued during it (services/orderEmails.ts) are sent only once
 * it has committed; each retry of a transaction starts with an empty queue.
 */
export async function transaction<T>(work: (session: ClientSession) => Promise<T>) {
  // Set inside the callback, so TypeScript must not narrow it to null.
  let used = null as ClientSession | null;
  const result = await mongoose.connection.transaction((session) => {
    used = session;
    startOrderEmails(session);
    return work(session);
  });
  if (used) sendOrderEmails(used);
  return result;
}

const partnerFields = "fullName phone transportType";
export const withPartner = <Q extends { populate: (path: string, select: string) => Q }>(query: Q) => query.populate("deliveryPartner", partnerFields);

type Audience = "customer" | "admin" | "partner";
/**
 * Shapes an order for who's asking. Only the customer ever receives the delivery code: once a GreenFarm rider is on
 * the way, or straight away when their own rider is collecting it (the rider gives it at the store).
 */
// Accepts populated and unpopulated documents alike.
export function present(order: Pick<OrderDocument, "toObject" | "status" | "total" | "fulfilment" | "isPaid">, audience: Audience) {
  const { deliveryOtp, stockRestored: _restored, checkoutFingerprint: _fingerprint, __v: _version, ...fields } = order.toObject();
  const status = order.status as OrderStatus;
  const showOtp = audience === "customer" && (order.fulfilment === "pickup" ? BEFORE_RIDER.includes(status) : OTP_VISIBLE_STATUSES.includes(status));
  return { ...fields, ...(showOtp && deliveryOtp ? { deliveryOtp } : {}), total: roundMoney(order.total), paymentStatus: paymentStatus(order) };
}

/** Overall progress of a Phase 11 receipt, worked out from its seller orders. */
export type ReceiptStatus = "in_progress" | "completed" | "partly_completed" | "cancelled";
export type ReceiptPayment = "unpaid" | "partly_paid" | "paid" | "void";
/**
 * The overall status of a receipt from the combined checkout, from its seller orders (never stored, so it can't go
 * stale): every order cancelled → cancelled; every order finished with at least one delivered → completed, or
 * partly_completed when some were cancelled; anything still open → in_progress. Payment: void when nothing is
 * left to pay for, paid when every order that wasn't cancelled is paid, partly_paid when some are, else unpaid.
 */
export function receiptStatus(orders: { status: string; isPaid?: boolean | null }[]) {
  const count = (status: OrderStatus) => orders.filter(order => order.status === status).length;
  const delivered = count("Delivered");
  const cancelled = count("Cancelled");
  const open = orders.length - delivered - cancelled;
  const status: ReceiptStatus = open ? "in_progress" : !delivered ? "cancelled" : cancelled ? "partly_completed" : "completed";
  const due = orders.filter(order => order.status !== "Cancelled");
  const paid = due.filter(order => order.isPaid).length;
  const payment: ReceiptPayment = !due.length ? "void" : paid === due.length ? "paid" : paid ? "partly_paid" : "unpaid";
  return { status, paymentStatus: payment, progress: { total: orders.length, delivered, cancelled, open } };
}

/**
 * Cancels orders a vendor hasn't confirmed within orderLimits.confirmWithinHours and puts their stock back
 * on sale, so unconfirmed orders can't hold stock indefinitely. Returns how many were cancelled.
 */
export async function cancelUnconfirmedOrders(now = new Date()) {
  const cutoff = new Date(now.getTime() - orderLimits.confirmWithinHours * 3_600_000);
  const note = `Cancelled automatically: not confirmed within ${orderLimits.confirmWithinHours} hours`;
  let cancelled = 0;
  // Platform maintenance enumerates only expired orders and pins each mutation to the recorded owner.
  const expired = await Order.find({ status: "Order Placed", createdAt: { $lt: cutoff } }).select("_id vendorId").limit(200).lean();
  for (const { _id, vendorId } of expired) {
    const data = vendorData(vendorId ?? GREENFARM_VENDOR_ID);
    const done = await transaction(async (session) => {
      // Re-read inside the transaction: the admin may have confirmed it in the meantime.
      const order = await Order.findOne(data.where({ _id, status: "Order Placed" }, true)).session(session);
      if (!order) return false;
      setStatus(order, "Cancelled", note, "system");
      await notifyOrder(order, "Cancelled", session, "automatic");
      order.cancelReason = note;
      order.$where = data.where({}, true);
      await order.save({ session });
      await restoreStock(order, session);
      return true;
    });
    if (done) cancelled += 1;
  }
  return cancelled;
}
