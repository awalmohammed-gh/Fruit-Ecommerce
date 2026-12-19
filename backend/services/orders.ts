/** Orders, checkout pricing and stock operations within a verified seller's scope. */
import { randomInt } from "node:crypto";
import mongoose, { type ClientSession } from "mongoose";
import { GREENFARM_VENDOR_ID, vendorData } from "../config/vendorOwnership.js";
import Product, { listingAvailability } from "../models/Product.js";
import Vendor, { availableVendorStatus, lockSellingVendor } from "../models/Vendor.js";
import Order, { BEFORE_RIDER, OTP_VISIBLE_STATUSES, type OrderDocument, type OrderStatus } from "../models/Order.js";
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

export async function restoreStock(order: OrderDocument, session: ClientSession) {
  const data = vendorData(order.vendorId ?? GREENFARM_VENDOR_ID);
  const target = data.where({ _id: order._id }, true);
  const fresh = await Order.findOne(target).select("+stockRestored").session(session);
  if (!fresh || fresh.stockRestored) return;
  // Scope every referenced product in the bulk. A removed product or a bad historical reference is skipped.
  if (fresh.items.length) await Product.bulkWrite(fresh.items.map(item => ({ updateOne: {
    filter: data.where({ _id: item.product }, true), update: { $inc: { stock: item.quantity } },
  } })), { session });
  await Order.updateOne(target, { stockRestored: true }, { session });
}

export const newDeliveryOtp = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

export function setStatus(order: OrderDocument, status: OrderStatus, note: string) {
  order.status = status;
  order.statusHistory.push({ status, note, timestamp: new Date() });
  if (status === "Delivered" && order.paymentMethod === "cash" && !order.isPaid) {
    // Cash is collected at the door.
    order.isPaid = true;
    order.paidAt = new Date();
  }
}

/** Runs `work` in a transaction; the replica set required by connectDatabase makes this available everywhere. */
/**
 * Runs `work` in a MongoDB transaction. Order emails queued during it (services/orderEmails.ts) are sent only once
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
export function present(order: Pick<OrderDocument, "toObject" | "status" | "total" | "fulfilment">, audience: Audience) {
  const { deliveryOtp, stockRestored: _restored, checkoutFingerprint: _fingerprint, __v: _version, ...fields } = order.toObject();
  const status = order.status as OrderStatus;
  const showOtp = audience === "customer" && (order.fulfilment === "pickup" ? BEFORE_RIDER.includes(status) : OTP_VISIBLE_STATUSES.includes(status));
  return { ...fields, ...(showOtp && deliveryOtp ? { deliveryOtp } : {}), total: roundMoney(order.total) };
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
      setStatus(order, "Cancelled", note);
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
