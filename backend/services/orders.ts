/**
 * Orders, checkout pricing and stock operations within a verified seller's scope.
 * Module: orders. Used by the checkout, order, admin order, seller order and delivery controllers and services.
 * Dependencies: models/Order.ts (statuses and ORDER_TRANSITIONS), models/Product.ts, models/Vendor.ts,
 * config/vendorOwnership.ts (vendorData scopes every read and write to one seller), services/notifications.ts and
 * services/orderEmails.ts.
 *
 * Concurrency and integrity (Phase 12; MARKETPLACE_PHASE_12_ORDERS.md explains each):
 * - reserveStock: one conditional decrement per line, on the chosen selling option (stock >= quantity with $inc), so two
 *   shoppers can't both buy the last unit. It runs inside the checkout transaction, so a later failure puts every
 *   decrement back.
 * - restoreStock: claims the order's stockRestored flag with one conditional update first and only then adds the
 *   stock back to the option that was bought, so a cancelled order restocks exactly once even if two cancels race.
 * - The product's summary fields (price, unit and stock shown on cards) follow the options in the same transaction.
 * - Pre-orders: restoreStock frees a cancelled pre-order's place, and gives goods back only if they had come; what was
 *   set aside goes to the next customer waiting (services/preorderFulfilment.ts), not to stock.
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
import { orderTotals, productCount, roundMoney, type DeliveryCharges } from "../config/pricing.js";
import { sellableStock } from "../models/preorderOptions.js";
import { activeOption, hasOptions, optionName, optionsOf, summaryOf, type ProductOption, type SoldProduct } from "../models/productOptions.js";
import { deliveryCharges } from "./deliveryFees.js";
import { HttpError } from "../middleware/errors.js";
import { orderLimits } from "../config/orderLimits.js";
import { notifyOrder, notifyStockChange, notifyVendorStock } from "./notifications.js";
import { sendOrderEmails, startOrderEmails } from "./orderEmails.js";
import { customerPaymentState, receiptOf } from "./receipts.js";
import { afterCommit, runAfterCommit, startAfterCommit } from "./afterCommit.js";
import { queueStandingRefresh } from "./vendorStanding.js";
import { safeMessage } from "./securityLog.js";
// These two modules use each other, but only inside functions, so the order they load in doesn't matter.
import { catchUp } from "./preorderFulfilment.js";

/** One selling option and how many of it. `variantId` is the product's own ID for its first (or only) option. */
export interface CartLine { productId: string; variantId: string; quantity: number }
/** A line that can't be bought as asked, and how many could be. The preorder reasons come from services/preorders.ts. */
export interface LineProblem {
  productId: string; variantId: string; name?: string; available: number;
  reason: "unavailable" | "insufficient_stock" | "preorder_closed" | "preorder_full" | "customer_limit";
}
const optionFields = { name: 1, unit: 1, price: 1, originalPrice: 1, discount: 1, stock: 1, variants: 1 } as const;

async function sellingVendor(vendorId: mongoose.Types.ObjectId, session: ClientSession | null) {
  return !!await Vendor.exists({ _id: vendorId, ...availableVendorStatus }).session(session);
}

/** A priced line as it goes on the order: everything about the option is copied, so later edits never change it. */
export const quotedItem = (product: { _id: mongoose.Types.ObjectId; name: string; image: string }, option: ProductOption, quantity: number, price: number) => ({
  product: product._id, variant: option._id, name: product.name, image: product.image, unit: option.label, price, quantity,
  sellingUnit: option.sellingUnit || undefined, packageQuantity: option.packageQuantity ?? undefined, measurementUnit: option.measurementUnit ?? undefined,
  approximate: option.approximate || undefined, itemCount: option.itemCount ?? undefined, itemUnit: option.itemUnit ?? undefined, sizeName: option.sizeName ?? undefined,
  sku: option.sku ?? undefined,
});

/**
 * Prices what a cart buys from stock, from the database (pre-orders: services/preorders.ts quotePreorder). `problems` lists lines that can't be fulfilled
 * (removed product or option, not enough stock) instead of failing, so the storefront can explain them.
 * `delivery` has the current charges and the order's rate (services/deliveryFees.ts); left out, they are read here and
 * the default fee applies. `delivery.sellerChecked`: the caller has just read this seller as approved and open, in the
 * same quote or transaction (services/oneCheckout.ts), so it isn't read again.
 * `plain` lists the products read without saved options, so reserveStock can try the right form first.
 */
export async function quoteCart(vendorId: mongoose.Types.ObjectId, lines: CartLine[], session: ClientSession | null = null, delivery?: { charges: DeliveryCharges; fee?: number | undefined; sellerChecked?: boolean }) {
  const products = delivery?.sellerChecked || await sellingVendor(vendorId, session) ? await Product.find(vendorData(vendorId).where({
    _id: { $in: lines.map((line) => line.productId) }, ...listingAvailability(vendorId),
  }, true)).session(session) : [];
  const byId = new Map(products.map((product) => [String(product._id), product]));
  const items = [];
  const problems: LineProblem[] = [];
  for (const line of lines) {
    const product = byId.get(line.productId);
    const option = product && activeOption(product, line.variantId);
    const { productId, variantId } = line;
    if (!product || !option) { problems.push({ productId, variantId, ...(product && { name: product.name }), reason: "unavailable", available: 0 }); continue; }
    const stock = sellableStock(option);
    if (stock < line.quantity) problems.push({ productId, variantId, name: optionName(product, option), reason: "insufficient_stock", available: stock });
    items.push({ ...quotedItem(product, option, line.quantity, option.price), originalPrice: option.originalPrice ?? option.price, stock });
  }
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const plain = products.filter((product) => !product.variants?.length).map((product) => String(product._id));
  return { items, problems, plain, ...orderTotals(subtotal, productCount(items.map((item) => item.product)), delivery?.charges ?? await deliveryCharges(session), delivery?.fee) };
}

/** The seller's own low-stock level (Vendor.lowStockThreshold, 10 by default). Reads one vendor. */
async function vendorLowStock(vendorId: mongoose.Types.ObjectId, session: ClientSession) {
  const vendor = await Vendor.findById(vendorId).select("lowStockThreshold").session(session).lean();
  return vendor?.lowStockThreshold ?? 10;
}

/** Brings the product's summary fields in line with its options, when they differ. Inside the stock change's transaction. */
export async function saveSummary(product: SoldProduct, session: ClientSession) {
  if (!hasOptions(product)) return;
  const summary = summaryOf(optionsOf(product));
  if ((Object.keys(summary) as (keyof typeof summary)[]).some((key) => summary[key] !== product[key]))
    await Product.updateOne({ _id: product._id }, { $set: summary }, { session });
}

/**
 * Takes the lines' stock, or throws (409) when an option is gone or has too little, which rolls the checkout back.
 * Conditional decrement: two shoppers can't both buy the last unit. Tells the seller when an option runs low or out.
 * `hints.plain`: products the same transaction just read without saved options (quoteCart's `plain`). Their own-stock
 * form is tried first, which saves one database call for each; both forms are still tried, so the hint never changes
 * what is taken, only how fast.
 */
export async function reserveStock(vendorId: mongoose.Types.ObjectId, lines: CartLine[], session: ClientSession, hints: { plain?: ReadonlySet<string> } = {}) {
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
    const variant = new mongoose.Types.ObjectId(line.variantId);
    const enough = { $gte: line.quantity };
    const options = { session, returnDocument: "after", projection: optionFields } as const;
    const fromOption = () => Product.findOneAndUpdate(
      data.where({ _id: line.productId, ...listing, variants: { $elemMatch: { _id: variant, isActive: true, availability: { $in: [null, "in-stock"] }, stock: enough } } }, true),
      { $inc: { "variants.$.stock": -line.quantity, stock: -line.quantity } }, options).lean();
    // A product without saved options: its own stock is the stock of its one option, which has the product's ID.
    const ownStock = line.variantId === line.productId;
    const fromProduct = () => Product.findOneAndUpdate(
      data.where({ _id: line.productId, ...listing, "variants.0": { $exists: false }, stock: enough }, true),
      { $inc: { stock: -line.quantity } }, options).lean();
    // The two forms can never both match (with saved options, or without any), so the order only decides speed.
    const product = ownStock && hints.plain?.has(line.productId)
      ? await fromProduct() ?? await fromOption()
      : await fromOption() ?? (ownStock ? await fromProduct() : null);
    if (!product) {
      const current = await Product.findOne(data.where({ _id: line.productId, ...listing }, true)).session(session);
      const option = current && activeOption(current, line.variantId);
      throw new HttpError(409, option ? `Only ${sellableStock(option)} of ${optionName(current, option)} left. Update your cart and try again.`
        : "A product in your cart is no longer available");
    }
    await saveSummary(product, session);
    const sold = activeOption(product, line.variantId)!;
    const notice = { _id: product._id, name: optionName(product, sold) };
    const left = sold.stock;
    // The existing low-stock alert uses the GreenFarm threshold and platform recipient. An independent seller's team is
    // told instead, at the business's own level (Phase 9).
    if (vendorId.equals(GREENFARM_VENDOR_ID)) await notifyStockChange(notice, left + line.quantity, left, session, product.name);
    else await notifyVendorStock(vendorId, notice, left + line.quantity, left, threshold ??= await vendorLowStock(vendorId, session), session);
  }
}

/**
 * Puts a cancelled order's items back into stock, once. The order's stockRestored flag is claimed first with one
 * conditional update (only a cancelled order whose flag isn't set matches); only the caller that flips it adds the
 * stock back. A second cancel, a retry or a racing request finds nothing to claim and changes nothing.
 * A cancelled pre-order gives its place back, in the opening it was taken in, and goods only for lines whose goods had
 * come. Goods for an option that is on pre-order now are set aside for whoever is waiting, never added to stock.
 * Call it inside the transaction that cancelled the order, after saving it. Returns whether stock was put back.
 */
export async function restoreStock(order: OrderDocument, session: ClientSession) {
  const data = vendorData(order.vendorId ?? GREENFARM_VENDOR_ID);
  const claimed = await Order.findOneAndUpdate(
    data.where({ _id: order._id, status: "Cancelled", stockRestored: { $ne: true } }, true),
    { $set: { stockRestored: true } },
    { session, projection: { items: 1, preorder: 1 } },
  );
  if (!claimed) return false;
  // Each product is looked up in this seller's scope. A removed product or a bad historical reference is skipped.
  for (const item of claimed.items) {
    const options = { session, returnDocument: "after", projection: optionFields } as const;
    const variant = item.variant ?? item.product;
    const next = () => afterCommit(session, `Pre-orders waiting for ${String(variant)}`, () => catchUp(order.vendorId ?? GREENFARM_VENDOR_ID, item.product, variant));
    const place = claimed.preorder?.lines.find((line) => line.variant.equals(variant));
    if (place) {
      await Product.updateOne(data.where({ _id: item.product, variants: { $elemMatch: { _id: variant, "preorder.round": place.round } } }, true),
        { $inc: { "variants.$.preorder.reserved": -place.quantity, ...(place.readyAt && { "variants.$.preorder.allocated": -place.quantity }) } }, { session });
      // Goods that wait for this customer's whole quantity may now be enough for the next one.
      next();
      if (!place.readyAt) continue;
    }
    const setAside = await Product.updateOne(data.where({ _id: item.product, variants: { $elemMatch: { _id: variant, availability: "pre-order" } } }, true),
      { $inc: { "variants.$.preorder.held": item.quantity } }, { session });
    if (setAside.matchedCount) { next(); continue; }
    // Orders from before options name no option: the product's first one, which has the product's ID. An option that
    // has been switched off since still gets its stock back; it just isn't counted as on sale.
    const product = await Product.findOneAndUpdate(data.where({ _id: item.product, "variants._id": variant }, true),
      { $inc: { "variants.$.stock": item.quantity } }, options).lean();
    if (product) await saveSummary(product, session);
    else await Product.updateOne(data.where({ _id: item.product, "variants.0": { $exists: false } }, true), { $inc: { stock: item.quantity } }, { session });
  }
  return true;
}

export const newDeliveryOtp = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

/**
 * Moves an order to `status` and records it in the status history. Refused (409) unless ORDER_TRANSITIONS lets
 * `actor` make that change from the order's current status, so no workflow can skip or reverse a step it shouldn't.
 * A delivered order is paid: a rider's delivery records how first (services/riderPayments.ts); an order collected at
 * the store was paid in cash at the counter.
 */
export function setStatus(order: OrderDocument, status: OrderStatus, note: string, actor: OrderActor) {
  if (!canTransition(order.status, status, actor))
    throw new HttpError(409, `This order can't go from "${order.status}" to "${status}"`);
  // Paid by mobile money on the order page (services/paystack.ts) before it was delivered: the money has to go back
  // first, and refunds of these payments aren't built yet.
  if (status === "Cancelled" && order.isPaid)
    throw new HttpError(409, "This order is already paid, so it can't be cancelled. Contact GreenFarm to refund the customer first.");
  order.status = status;
  order.statusHistory.push({ status, note, timestamp: new Date() });
  // The seller's scores (services/vendorStanding.ts) are worked out again once this change is saved.
  const session = order.$session();
  if ((status === "Delivered" || status === "Cancelled") && session) queueStandingRefresh(session, order.vendorId ?? GREENFARM_VENDOR_ID);
  if (status === "Delivered" && order.paymentMethod === "cash" && !order.isPaid) {
    // Cash at the counter.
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
    startAfterCommit(session);
    return work(session);
  });
  if (used) { sendOrderEmails(used); runAfterCommit(used); }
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
  // GreenFarm's percentage, the rider's part and the payment to the seller are on the Finance pages only.
  const { deliveryOtp, stockRestored: _restored, checkoutFingerprint: _fingerprint, __v: _version, commission: _commission, riderShare: _share, payout: _payout, refunded, refundedDelivery: _delivery, payment, liveLocation, ...fields } = order.toObject();
  const status = order.status as OrderStatus;
  // The seller's stock codes are for the seller and GreenFarm, not the customer or the rider.
  const items = fields.items.map(({ sku, commissionRate: _rate, commission: _part, commissionRule: _rule, ...item }) => audience === "admin" && sku ? { ...item, sku } : item);
  const showOtp = audience === "customer" && (order.fulfilment === "pickup" ? BEFORE_RIDER.includes(status) : OTP_VISIBLE_STATUSES.includes(status));
  // How it was paid. Who holds the cash and the office's notes are for staff only; the customer sees whether their money
  // has been confirmed, and the receipt once it has (services/receipts.ts).
  const paid = payment && (audience === "admin" ? payment : { method: payment.method, amount: payment.amount, at: payment.at,
    ...(payment.reference && { reference: payment.reference }), ...(audience === "customer" && { state: customerPaymentState(payment) }) });
  const receipt = audience === "customer" ? receiptOf({ isPaid: order.isPaid, number: fields.number, fulfilment: order.fulfilment, payment }) : null;
  // Where the rider is, only while they are on the way: afterwards it is nobody's business.
  const onTheMap = status === "Out for Delivery" && liveLocation?.updatedAt ? { liveLocation } : {};
  return { ...fields, items, ...onTheMap, ...(refunded && audience !== "partner" && { refunded }), ...(paid && { payment: paid }), ...(receipt && { receipt }), ...(showOtp && deliveryOtp ? { deliveryOtp } : {}), total: roundMoney(order.total), paymentStatus: paymentStatus(order) };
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
 * on sale, so unconfirmed orders can't hold stock indefinitely. Oldest first; an order that can't be cancelled (a
 * damaged record) is logged and skipped, so it never holds up the others. Returns how many were cancelled.
 */
export async function cancelUnconfirmedOrders(now = new Date()) {
  const cutoff = new Date(now.getTime() - orderLimits.confirmWithinHours * 3_600_000);
  const note = `Cancelled automatically: not confirmed within ${orderLimits.confirmWithinHours} hours`;
  let cancelled = 0;
  // Platform maintenance enumerates only expired orders and pins each mutation to the recorded owner.
  const expired = await Order.find({ status: "Order Placed", createdAt: { $lt: cutoff } }).select("_id vendorId").sort({ createdAt: 1 }).limit(200).lean();
  for (const { _id, vendorId } of expired) {
    const data = vendorData(vendorId ?? GREENFARM_VENDOR_ID);
    const done = await transaction(async (session) => {
      // Re-read inside the transaction: the admin may have confirmed it in the meantime.
      const order = await Order.findOne(data.where({ _id, status: "Order Placed" }, true)).session(session);
      if (!order) return false;
      setStatus(order, "Cancelled", note, "system");
      await notifyOrder(order, "Cancelled", session, "automatic");
      order.cancelReason = note;
      order.cancelCode = "automatic";
      order.$where = data.where({}, true);
      await order.save({ session });
      await restoreStock(order, session);
      return true;
    }).catch((error: unknown) => {
      console.error(`Unable to cancel unconfirmed order ${_id}:`, safeMessage(error));
      return false;
    });
    if (done) cancelled += 1;
  }
  return cancelled;
}
