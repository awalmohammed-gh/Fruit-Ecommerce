/**
 * Marketplace checkout (Phase 11): quotes and places one customer checkout that may span several sellers.
 *
 * Purpose: turns the customer's chosen lines (product IDs and quantities, nothing else) into one priced quote per
 * seller, and, inside the caller's transaction, into one CustomerOrder receipt with one child Order per seller.
 * Module: orders. Used by controllers/orderController.ts (quote, create and replay); the cart's own grouping lives in
 * controllers/cartController.ts.
 * Dependencies: services/orders.ts (quoteCart and reserveStock, per seller), models/CustomerOrder.ts, models/Order.ts,
 * models/Product.ts, models/Vendor.ts, config/pricing.ts and config/marketplaceCheckout.ts.
 *
 * Security and vendor isolation:
 * - The seller of every line is the vendorId stored on the product in the database (no owner means GreenFarm). A
 *   vendor ID, price, total or stock figure sent by the client is never read.
 * - Each seller's lines are priced and checked by quoteCart within that seller's own scope (vendorData), so a line
 *   can't be billed to, or reserved from, a seller that doesn't own it. Seller status is checked there too, and
 *   reserveStock takes the seller's registry write lock (lockSellingVendor) so a suspension and a checkout can't
 *   cross. models/Order.ts re-checks ownership, availability and the parent when each child order is saved.
 * - All or nothing: any problem in any seller's part stops the whole checkout before stock moves, and a failure
 *   while reserving rolls the transaction back. A customer never gets half a checkout by surprise.
 * - With marketplace checkout switched off, every line is treated as GreenFarm's, exactly as before Phase 11, so an
 *   independent listing is reported as unavailable.
 * - Independent sellers' exact stock stays private: quotes show at most orderLimits.maxPerProduct, the most one
 *   customer could buy anyway.
 */
import { randomUUID } from 'node:crypto';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { GREENFARM_VENDOR_ID, greenFarmOwnership } from '../config/vendorOwnership.js';
import { marketplaceCheckout } from '../config/marketplaceCheckout.js';
import { orderLimits } from '../config/orderLimits.js';
import { orderTotals, roundMoney } from '../config/pricing.js';
import { HttpError } from '../middleware/errors.js';
import CustomerOrder from '../models/CustomerOrder.js';
import Order, { type OrderDocument } from '../models/Order.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import { newDeliveryOtp, present, quoteCart, reserveStock, withPartner, type CartLine } from './orders.js';

type SellerPriced = Awaited<ReturnType<typeof quoteCart>>;
type Problem = SellerPriced['problems'][number];

/** One seller's part of a quote. `vendorId` and `lines` stay on the server; publicQuote leaves them out. */
export interface SellerQuote extends SellerPriced {
  vendorId: Types.ObjectId;
  seller: { name: string; slug: string };
  lines: CartLine[];
}

/** A whole checkout's quote: the sellers' parts, every problem, and totals that are exactly the sum of the parts. */
export interface CheckoutQuote {
  groups: SellerQuote[];
  items: SellerPriced['items'];
  problems: Problem[];
  subtotal: number; deliveryFee: number; tax: number; total: number;
}

const cents = (value: number) => Math.round(value * 100);
/** Adds money amounts in pesewas, so a sum of rounded amounts never drifts. */
const sum = (values: number[]) => roundMoney(values.reduce((total, value) => total + cents(value), 0) / 100);

/**
 * Splits the lines by the seller that owns each product, as stored in the database. Lines whose product doesn't
 * exist, or has an unreadable owner, come back in `missing`. With marketplace checkout off, all lines are GreenFarm's.
 * Reads: Product (owner only) for the lines' IDs.
 */
async function bySeller(lines: CartLine[], session: ClientSession | null) {
  if (!marketplaceCheckout()) return { groups: [{ vendorId: GREENFARM_VENDOR_ID, lines }], missing: [] as CartLine[] };
  const owners = await Product.find({ _id: { $in: lines.map((line) => line.productId) } }).select('vendorId').session(session).lean();
  const ownerOf = new Map(owners.map((product) => [String(product._id), product.vendorId ?? GREENFARM_VENDOR_ID]));
  const groups = new Map<string, { vendorId: Types.ObjectId; lines: CartLine[] }>();
  const missing: CartLine[] = [];
  for (const line of lines) {
    const vendorId = ownerOf.get(line.productId);
    if (!(vendorId instanceof mongoose.Types.ObjectId)) { missing.push(line); continue; }
    const group = groups.get(String(vendorId)) ?? { vendorId, lines: [] };
    group.lines.push(line);
    groups.set(String(vendorId), group);
  }
  return { groups: [...groups.values()], missing };
}

/**
 * Prices the lines from the database, one part per seller, in the order the sellers first appear in the lines.
 * A seller with nothing that can be bought (closed, or all its lines gone) has no part: its lines are reported as
 * unavailable problems instead, and add nothing to the totals. Pass the checkout's session to price inside it.
 * @param lines product IDs and quantities, already validated and merged (validate.cartItems).
 * Reads: Product, Vendor.
 */
export async function quoteCheckout(lines: CartLine[], session: ClientSession | null = null): Promise<CheckoutQuote> {
  const { groups, missing } = await bySeller(lines, session);
  const problems: Problem[] = missing.map((line) => ({ productId: line.productId, reason: 'unavailable', available: 0 }));
  // One seller at a time: a transaction's session can't run operations in parallel.
  const priced = [];
  for (const group of groups) priced.push({ ...group, ...await quoteCart(group.vendorId, group.lines, session) });
  const open = priced.filter((group) => group.items.length);
  const sellers = await Vendor.find({ _id: { $in: open.map((group) => group.vendorId) } }).select('name slug').session(session).lean();
  const sellerOf = new Map(sellers.map((seller) => [String(seller._id), { name: seller.name, slug: seller.slug }]));
  const parts: SellerQuote[] = [];
  for (const group of priced) {
    problems.push(...group.problems);
    const seller = sellerOf.get(String(group.vendorId));
    if (group.items.length && seller) parts.push({ ...group, seller });
  }
  return {
    groups: parts,
    items: parts.flatMap((part) => part.items),
    problems,
    subtotal: sum(parts.map((part) => part.subtotal)),
    deliveryFee: sum(parts.map((part) => part.deliveryFee)),
    tax: sum(parts.map((part) => part.tax)),
    total: sum(parts.map((part) => part.total)),
  };
}

/** Caps an independent seller's stock figure at what one customer may buy, so their exact stock stays private. */
function shownStock<T extends { stock: number }>(vendorId: Types.ObjectId, item: T): T {
  return vendorId.equals(GREENFARM_VENDOR_ID) ? item : { ...item, stock: Math.min(item.stock, orderLimits.maxPerProduct) };
}

/**
 * The quote as the storefront receives it. The flat items, problems and totals keep the shape the storefront has
 * always read (they now add up every seller's part), and `groups` adds each seller's name, items and totals. No
 * vendor IDs.
 */
export function publicQuote(quote: CheckoutQuote) {
  const groups = quote.groups.map(({ vendorId, seller, items, problems, subtotal, deliveryFee, tax, total }) => ({
    seller, items: items.map((item) => shownStock(vendorId, item)), problems, subtotal, deliveryFee, tax, total,
  }));
  return {
    items: groups.flatMap((group) => group.items),
    problems: quote.problems.map((problem) => ({ ...problem, available: Math.min(problem.available, orderLimits.maxPerProduct) })),
    subtotal: quote.subtotal, deliveryFee: quote.deliveryFee, tax: quote.tax, total: quote.total,
    groups,
  };
}

/** What the customer is told about the first problem that stops a checkout. */
function problemMessage(problem: Problem) {
  return problem.reason === 'unavailable'
    ? 'A product in your cart is no longer available. Remove it and try again.'
    : `Only ${Math.min(problem.available, orderLimits.maxPerProduct)} of ${problem.name} left. Update your cart and try again.`;
}

/** The short reference customers see for a whole checkout, the same way an order's number is made. */
export const checkoutNumber = (id: Types.ObjectId) => String(id).slice(-8).toUpperCase();

export interface CheckoutInput {
  user: { _id: Types.ObjectId; fullName: string; email: string; phone?: string | null };
  lines: CartLine[];
  shippingAddress: Record<string, unknown>;
  paymentMethod: 'cash';
  deliveryInstructions: string;
  /** The storefront's Idempotency-Key, or null; a random key is stored when there is none. */
  checkoutKey: string | null;
}

/**
 * Places a checkout inside the caller's transaction: prices every seller's part from the database, stops with 409 on
 * any problem, reserves stock seller by seller (sellers in ID order), then writes the CustomerOrder receipt and one
 * child Order per seller with its own number and delivery code. Nothing here notifies anyone: the caller does that
 * in the same transaction, once it has the orders.
 * @returns the receipt and the seller orders, in the order the sellers first appear in the lines.
 * Writes: Product stock, the sellers' registry lock, CustomerOrder, Order (all in `session`).
 * @throws HttpError 409 with `problems` (the public quote's problem list) when anything can't be bought.
 */
export async function placeCheckout(input: CheckoutInput, session: ClientSession) {
  const quote = await quoteCheckout(input.lines, session);
  if (quote.problems.length || !quote.groups.length) {
    const { problems } = publicQuote(quote);
    throw new HttpError(409, problems[0] ? problemMessage(problems[0]) : 'Your cart is empty', { problems });
  }
  for (const part of [...quote.groups].sort((a, b) => String(a.vendorId).localeCompare(String(b.vendorId))))
    await reserveStock(part.vendorId, part.lines, session);
  const [parent] = await CustomerOrder.create([{
    user: input.user._id,
    checkoutKey: input.checkoutKey ?? randomUUID(),
    paymentMethod: input.paymentMethod,
    subtotal: quote.subtotal, deliveryFee: quote.deliveryFee, tax: quote.tax, total: quote.total,
  }], { session });
  const orders: OrderDocument[] = [];
  for (const part of quote.groups) {
    const order = new Order({
      vendorId: part.vendorId,
      parentOrderId: parent!._id,
      user: input.user._id,
      customer: { name: input.user.fullName, email: input.user.email, phone: input.user.phone ?? '' },
      items: part.items.map(({ product, name, image, unit, price, quantity }) => ({ product, name, image, unit, price, quantity })),
      shippingAddress: input.shippingAddress,
      paymentMethod: input.paymentMethod,
      deliveryInstructions: input.deliveryInstructions,
      subtotal: part.subtotal, deliveryFee: part.deliveryFee, tax: part.tax, total: part.total,
      deliveryOtp: newDeliveryOtp(),
      statusHistory: [{ status: 'Order Placed', note: 'Order placed', timestamp: new Date() }],
    });
    await order.save({ session });
    orders.push(order);
  }
  return { parent: parent!, orders };
}

type Receipt = Pick<InstanceType<typeof CustomerOrder>, '_id' | 'currency' | 'paymentMethod' | 'subtotal' | 'deliveryFee' | 'tax' | 'total'>
  // The schema's timestamps write createdAt, which its inferred type leaves out.
  & { createdAt?: Date };

/** The checkout as its customer sees it: the receipt's totals and number, and each seller's order (present). */
export function presentCheckout(parent: Receipt, orders: OrderDocument[]) {
  return {
    _id: parent._id, number: checkoutNumber(parent._id), currency: parent.currency, paymentMethod: parent.paymentMethod,
    subtotal: parent.subtotal, deliveryFee: parent.deliveryFee, tax: parent.tax, total: parent.total, createdAt: parent.createdAt,
    orders: orders.map((order) => present(order, 'customer')),
  };
}

/**
 * The checkout an earlier send with the same Idempotency-Key placed, if any: a receipt and its seller orders, or an
 * order placed before Phase 11 (its key is on the order itself, and it has no receipt). Only the customer's own.
 * Reads: CustomerOrder, Order (with the rider and the delivery code, for the customer).
 */
export async function placedWith(userId: Types.ObjectId, checkoutKey: string | null) {
  if (!checkoutKey) return null;
  const parent = await CustomerOrder.findOne({ user: userId, checkoutKey });
  if (parent) {
    const orders = await withPartner(Order.find({ parentOrderId: parent._id, user: userId }).sort({ _id: 1 }).select('+deliveryOtp'));
    return { parent, orders };
  }
  const earlier = await withPartner(Order.findOne({ user: userId, checkoutKey, ...greenFarmOwnership }).select('+deliveryOtp'));
  return earlier ? { parent: null, orders: [earlier] } : null;
}

/**
 * How many of the customer's checkouts are waiting for confirmation: a checkout counts once, however many of its
 * seller orders are still "Order Placed". Orders placed before Phase 11 count one each.
 * Reads: Order (the customer's own, by status).
 */
export async function checkoutsAwaitingConfirmation(userId: Types.ObjectId, session: ClientSession) {
  const [result] = await Order.aggregate<{ count: number }>([
    { $match: { user: userId, status: 'Order Placed' } },
    { $group: { _id: { $ifNull: ['$parentOrderId', '$_id'] } } },
    { $count: 'count' },
  ]).session(session);
  return result?.count ?? 0;
}
