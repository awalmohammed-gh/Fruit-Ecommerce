/**
 * Vendor checkout: quotes and places one seller's order at a time.
 *
 * Purpose: one seller's checkout (/checkout/:vendorSlug, kept for links and pages opened before 2026-12-22) creates
 * exactly one Order owned by that seller. Since 2026-12-22 the storefront checks out every seller at once
 * (services/oneCheckout.ts), which reuses the helpers here and writes CustomerOrder receipts again; presentCheckout
 * shows those and Phase 11's alike.
 * Module: orders. Used by controllers/checkoutController.ts (GET quote and POST order for one seller),
 * controllers/orderController.ts (the older POST /api/orders, which now takes one seller's lines only, and the public
 * cart quote) and controllers/cartController.ts.
 * Dependencies: services/orders.ts (quoteCart, reserveStock), services/deliveryFees.ts (the delivery rate),
 * services/notifications.ts, models/Order.ts, models/Cart.ts, models/Address.ts, models/Vendor.ts, models/Product.ts.
 *
 * Request lifecycle (POST /api/checkout/:vendorSlug/orders), all inside one transaction:
 *   seller (approved and open) → the customer's own address → that seller's lines from the customer's server cart →
 *   prices, stock and the delivery rate from the database → the customer's expected total must match → stock is
 *   reserved with conditional decrements → one Order is written → those cart lines are removed (only if the cart
 *   hasn't changed since it was read) → notifications are queued. Any failure rolls all of it back.
 *
 * Security and vendor isolation:
 * - The seller is found by slug, but which lines belong to it is decided by Product.vendorId in the database, and
 *   quoteCart/reserveStock price and reserve only inside that seller's scope (vendorData). A vendor ID, price, fee or
 *   total sent by the browser is never used; `expectedTotal` is only compared, so a changed price is never charged
 *   silently.
 * - The address must belong to the signed-in customer; its copy goes on the order.
 * - Duplicate orders: the Idempotency-Key is stored on the order (unique per customer, models/Order.ts), with a
 *   fingerprint of the request. The same key and request returns the first order; the same key with a different
 *   request is refused (422).
 * - Pre-orders are a checkout of their own (`mode`): the same steps, but places are taken instead of stock, and the
 *   customer must have accepted the dates they were shown (`expectedTerms`, compared like the total). Which lines are
 *   pre-orders is decided by the product, so a request can't buy a pre-order from stock or the other way round.
 * - Quotes show stock up to orderLimits.maxPerProduct, the most one order may hold (the product pages show it all).
 */
import { createHash } from 'node:crypto';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { marketplaceCheckout } from '../config/marketplaceCheckout.js';
import { orderLimits } from '../config/orderLimits.js';
import { orderTotals, pricing, roundMoney } from '../config/pricing.js';
import { chargeCommission } from './commission.js';
import { commissionOn, financeSettings, taxPercent } from './finance.js';
import { HttpError } from '../middleware/errors.js';
import Address from '../models/Address.js';
import Cart from '../models/Cart.js';
import CustomerOrder from '../models/CustomerOrder.js';
import Order, { type OrderDocument } from '../models/Order.js';
import Product from '../models/Product.js';
import Vendor, { availableVendorStatus, vendorSlug } from '../models/Vendor.js';
import { afterCommit } from './afterCommit.js';
import { catchUp } from './preorderFulfilment.js';
import { deliveryCharges, deliveryFeeFor, type DeliveryFee } from './deliveryFees.js';
import { notifyOrder } from './notifications.js';
import { newDeliveryOtp, present, quoteCart, receiptStatus, reserveStock, withPartner, type CartLine, type LineProblem } from './orders.js';
import { checkOpenPreorders, expectedSentence, latestExpected, linesFor, preorderTerms, quotePreorder, takePlaces, termsKey, type PreorderItem, type SaleMode } from './preorders.js';

// `plain` is a hint for reserveStock in the one checkout (services/oneCheckout.ts); these quotes don't use it.
type SellerPriced = Omit<Awaited<ReturnType<typeof quoteCart>>, 'plain'>;
type Problem = LineProblem;

/** One seller's part of the public cart quote. `vendorId` and `lines` stay on the server; publicQuote leaves them out. */
export interface SellerQuote extends SellerPriced {
  vendorId: Types.ObjectId;
  seller: { name: string; slug: string };
  lines: CartLine[];
}

/** The public cart quote: the sellers' parts, every problem, and totals that are exactly the sum of the parts. */
export interface CheckoutQuote {
  groups: SellerQuote[];
  items: SellerPriced['items'];
  problems: Problem[];
  subtotal: number; deliveryFee: number; tax: number; total: number;
}

const cents = (value: number) => Math.round(value * 100);
/** Adds money amounts in pesewas, so a sum of rounded amounts never drifts. */
const sum = (values: number[]) => roundMoney(values.reduce((total, value) => total + cents(value), 0) / 100);
const cedis = (value: number) => `GH₵${value.toFixed(2)}`;

/**
 * Splits the lines by the seller that owns each product, as stored in the database. Lines whose product doesn't
 * exist, or has an unreadable owner, come back in `missing`. With marketplace checkout off, all lines are GreenFarm's.
 * Reads: Product (owner only) for the lines' IDs.
 */
export async function bySeller(lines: CartLine[], session: ClientSession | null) {
  if (!marketplaceCheckout()) return { groups: lines.length ? [{ vendorId: GREENFARM_VENDOR_ID, lines }] : [], missing: [] as CartLine[] };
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
 * The public cart quote (POST /api/orders/quote): prices the lines from the database, one part per seller, in the
 * order the sellers first appear. Delivery uses the default fee, because the cart has no address yet; the seller's
 * checkout quote has the real rate. A seller with nothing that can be bought has no part: its lines are reported as
 * unavailable problems instead.
 * @param lines product and option IDs and quantities, already validated and merged (validate.cartItems).
 * Reads: Product, Vendor.
 */
export async function quoteCheckout(lines: CartLine[], session: ClientSession | null = null): Promise<CheckoutQuote> {
  const { groups, missing } = await bySeller(lines, session);
  const problems: Problem[] = missing.map((line) => ({ productId: line.productId, variantId: line.variantId, reason: 'unavailable', available: 0 }));
  // One seller at a time: a transaction's session can't run operations in parallel.
  const priced = [];
  const charges = await deliveryCharges(session);
  for (const group of groups) priced.push({ ...group, ...await quoteCart(group.vendorId, group.lines, session, { charges }) });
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

/**
 * A line as the customer sees it: without the seller's stock code, and an independent seller's stock capped at what
 * one order may hold (the basket's stepper never needs more; product pages show the full figure).
 */
export function shownStock<T extends { stock: number; sku?: string | undefined }>(vendorId: Types.ObjectId, { sku: _sku, ...item }: T) {
  return vendorId.equals(GREENFARM_VENDOR_ID) ? item : { ...item, stock: Math.min(item.stock, orderLimits.maxPerProduct) };
}
export const shownProblems = (problems: Problem[]) => problems.map((problem) => ({ ...problem, available: Math.min(problem.available, orderLimits.maxPerProduct) }));

/** The public cart quote as the storefront receives it: flat items, problems and totals, plus `groups`. No vendor IDs. */
export function publicQuote(quote: CheckoutQuote) {
  const groups = quote.groups.map(({ vendorId, seller, items, problems, subtotal, deliveryFee, tax, total }) => ({
    seller, items: items.map((item) => shownStock(vendorId, item)), problems, subtotal, deliveryFee, tax, total,
  }));
  return {
    items: groups.flatMap((group) => group.items),
    problems: shownProblems(quote.problems),
    subtotal: quote.subtotal, deliveryFee: quote.deliveryFee, tax: quote.tax, total: quote.total,
    groups,
  };
}

/** What the customer is told about the first problem that stops a checkout. */
export function problemMessage(problem: Problem) {
  if (problem.reason === 'preorder_closed') return `${problem.name} can't be pre-ordered any more. Remove it and try again.`;
  if (problem.reason === 'preorder_full') return problem.available ? `Only ${problem.available} of ${problem.name} can still be pre-ordered. Update your cart and try again.` : `Every ${problem.name} on pre-order has been taken. Remove it and try again.`;
  if (problem.reason === 'customer_limit') return problem.available ? `You can pre-order ${problem.available} more of ${problem.name}. Update your cart and try again.` : `You have already pre-ordered as many of ${problem.name} as one customer can.`;
  return problem.reason === 'unavailable'
    ? 'A product in your cart is no longer available. Remove it and try again.'
    : `Only ${Math.min(problem.available, orderLimits.maxPerProduct)} of ${problem.name} left. Update your cart and try again.`;
}

/** The seller being checked out: its ID, name, slug and logo. */
export interface CheckoutSeller { _id: Types.ObjectId; name: string; slug: string; logo: string }

/**
 * The seller named in the checkout address (/checkout/:vendorSlug). The slug only says which seller the customer
 * asked for: it must be an approved, open seller, and with marketplace checkout off only GreenFarm. A closed,
 * suspended or unknown seller looks the same (404).
 * Reads: Vendor (public fields only).
 */
export async function checkoutSeller(slug: unknown, session: ClientSession | null = null): Promise<CheckoutSeller> {
  const missing = new HttpError(404, "This seller isn't taking orders right now");
  if (typeof slug !== 'string' || slug.length > 60 || !vendorSlug.test(slug)) throw missing;
  const vendor = await Vendor.findOne({ slug, ...availableVendorStatus }).select('name slug logo').session(session).lean();
  if (!vendor || (!marketplaceCheckout() && !vendor._id.equals(GREENFARM_VENDOR_ID))) throw missing;
  return { _id: vendor._id, name: vendor.name, slug: vendor.slug, logo: vendor.logo ?? '' };
}

/**
 * This seller's lines in the customer's server cart, and the cart's version (for removing exactly what was bought).
 * Which lines are the seller's comes from Product.vendorId (bySeller), and which are pre-orders from the product's
 * option (linesFor), never from the request.
 * Reads: Cart, Product (owner only).
 */
export async function sellerCart(userId: Types.ObjectId, vendorId: Types.ObjectId, mode: SaleMode, session: ClientSession | null = null) {
  const cart = await Cart.findOne({ user: userId }).select('items __v').session(session).lean();
  const all = cart?.items.map((line) => ({ productId: String(line.product), variantId: String(line.variant ?? line.product), quantity: line.quantity })) ?? [];
  const { groups } = await bySeller(all, session);
  const lines = await linesFor(mode, groups.find((group) => group.vendorId.equals(vendorId))?.lines ?? [], session);
  return { cart: cart ? { _id: cart._id, version: cart.__v ?? 0 } : null, lines };
}

/**
 * The customer's own saved address, and the copy that goes on the order. Another customer's address looks like one
 * that doesn't exist.
 * Reads: Address (filtered by the customer).
 */
export async function customerAddress(userId: Types.ObjectId, addressId: string, session: ClientSession | null = null) {
  const address = await Address.findOne({ _id: addressId, user: userId }).session(session);
  if (!address) throw new HttpError(404, 'Choose one of your saved delivery addresses');
  const { user: _owner, _id: _addressId, createdAt: _c, updatedAt: _u, __v: _v, ...shippingAddress } = address.toObject();
  return { region: address.region, shippingAddress };
}

/** One seller's checkout quote, as the server keeps it. */
export interface SellerCheckoutQuote extends SellerPriced {
  seller: CheckoutSeller;
  lines: CartLine[];
  /** The pre-order lines, for a pre-order checkout: the same entries as `items`, with their dates. */
  preorderItems: PreorderItem[] | null;
  /** The delivery rate for the chosen address; null before an address is chosen (the default fee is shown). */
  delivery: DeliveryFee | null;
}

/**
 * Prices one seller's lines from the database, with the delivery rate to `toRegion` (or the default fee without one).
 * @param preorderFor the customer, for a pre-order checkout (their own limit counts); null to buy from stock.
 * Reads: Product, Vendor, DeliveryRate.
 */
export async function quoteSeller(seller: CheckoutSeller, lines: CartLine[], toRegion: string | null, session: ClientSession | null = null, preorderFor: Types.ObjectId | null = null): Promise<SellerCheckoutQuote> {
  const charges = await deliveryCharges(session);
  const delivery = toRegion ? await deliveryFeeFor(seller._id, toRegion, charges, session) : null;
  if (lines.length && preorderFor) {
    const priced = await quotePreorder(seller._id, preorderFor, lines, session, { charges, fee: delivery?.fee });
    return { ...priced, preorderItems: priced.items, seller, lines, delivery };
  }
  const priced = lines.length ? await quoteCart(seller._id, lines, session, { charges, fee: delivery?.fee }) : { items: [], problems: [], ...orderTotals(0, charges, delivery?.fee) };
  return { ...priced, preorderItems: null, seller, lines, delivery };
}

/**
 * The seller's checkout quote as the storefront receives it: the seller's public details, items with line totals,
 * problems, the totals, COD, and whether the chosen address can be delivered to. No vendor ID or pickup region.
 */
export function publicSellerQuote(quote: SellerCheckoutQuote) {
  const { seller, items, problems, subtotal, deliveryFee, tax, total, delivery, preorderItems } = quote;
  const shown = preorderItems?.map(({ preorder: { round: _round, revision: _revision, ...dates }, ...item }) => ({ ...item, preorder: dates })) ?? items;
  return {
    seller: { name: seller.name, slug: seller.slug, logo: seller.logo },
    items: shown.map((item) => ({ ...shownStock(seller._id, item), lineTotal: roundMoney(cents(item.price) * item.quantity / 100) })),
    problems: shownProblems(problems),
    subtotal, deliveryFee, tax, total,
    currency: pricing.currency,
    paymentMethod: 'cash' as const,
    delivery: delivery && { available: delivery.available, region: delivery.toRegion },
    // When the whole pre-order is expected, and the key that stands for the dates and notes shown.
    ...(preorderItems?.length && { preorder: { ...latestExpected(preorderItems.map((item) => item.preorder)), terms: termsKey(preorderItems) } }),
  };
}

/**
 * Stops when the customer already has orderLimits.maxAwaitingConfirmation orders waiting to be confirmed. A
 * receipt from the earlier combined checkout counts once, however many of its orders are waiting.
 * Reads: Order (the customer's own, by status). `message`: the wording, for staff ordering for a customer.
 */
export async function checkWaitingLimit(userId: Types.ObjectId, session: ClientSession,
  message = (waiting: number) => `You have ${waiting} orders waiting to be confirmed. You can place another once one of them is confirmed.`) {
  const [result] = await Order.aggregate<{ count: number }>([
    { $match: { user: userId, status: 'Order Placed' } },
    { $group: { _id: { $ifNull: ['$parentOrderId', '$_id'] } } },
    { $count: 'count' },
  ]).session(session);
  const waiting = result?.count ?? 0;
  if (waiting >= orderLimits.maxAwaitingConfirmation)
    throw new HttpError(409, message(waiting));
}

/** What one seller checkout request asked for, hashed: the same Idempotency-Key must always mean the same request. */
export function checkoutFingerprint(vendorId: Types.ObjectId, addressId: string, deliveryInstructions: string, expectedTotal: number, expectedTerms?: string) {
  return createHash('sha256').update(JSON.stringify([String(vendorId), addressId, deliveryInstructions, cents(expectedTotal), ...(expectedTerms ? [expectedTerms] : [])])).digest('base64url');
}

const reusedKey = () => new HttpError(422, 'This checkout was already used for a different order. Refresh the page and try again.', { code: 'checkout_key_reused' });

/**
 * The order an earlier send of this seller checkout placed (a double click, or a retry after the answer was lost),
 * with the rider and code for the customer; null when the key is new. A key used for a different request, or by
 * the earlier combined checkout, is refused (422) so it can never return someone else's order to this request.
 * Reads: Order, CustomerOrder (the customer's own).
 */
export async function replayedOrder(userId: Types.ObjectId, checkoutKey: string, fingerprint: string) {
  const earlier = await withPartner(Order.findOne({ user: userId, checkoutKey }).select('+deliveryOtp +checkoutFingerprint'));
  if (!earlier) {
    if (await CustomerOrder.exists({ user: userId, checkoutKey })) throw reusedKey();
    return null;
  }
  if (earlier.checkoutFingerprint !== fingerprint) throw reusedKey();
  return earlier;
}

export interface SellerOrderInput {
  user: { _id: Types.ObjectId; fullName: string; email: string; phone?: string | null };
  seller: CheckoutSeller;
  /** The seller's lines: from the server cart (vendor checkout) or, for the older endpoint, from the request. */
  lines: CartLine[];
  toRegion: string;
  shippingAddress: Record<string, unknown>;
  deliveryInstructions: string;
  /** The Idempotency-Key, stored on the order; null when the older endpoint was sent without one. */
  checkoutKey: string | null;
  fingerprint?: string;
  /** The total the customer reviewed. Only compared: a different server total stops the checkout (409). */
  expectedTotal?: number;
  /** For a pre-order: the dates the customer accepted (termsKey). Left out, the lines are bought from stock. */
  expectedTerms?: string | undefined;
  /** The cart the lines were read from, and its version; when given, the bought lines leave only that version. */
  cart?: { _id: Types.ObjectId; version: number } | null;
  /** GreenFarm places it for a customer who phoned: their basket is left alone and the order's history says so. */
  byStaff?: boolean;
}

/**
 * Places one seller's order inside the caller's transaction and returns it.
 * Steps: price and check the lines (409 with `problems`), check delivery to the address (409), compare the expected
 * total (409 with the new `quote`), reserve stock, write the Order (models/Order.ts re-checks the seller and that
 * it owns every line), remove the bought lines from the cart, and queue the notifications and receipt email.
 * Writes: Product stock, the seller's registry lock, Order, Cart, Notifications (all in `session`).
 */
export async function placeSellerOrder(input: SellerOrderInput, session: ClientSession) {
  const { seller } = input;
  if (!input.lines.length) throw new HttpError(409, `There's nothing from ${seller.name} in your basket`, { code: 'empty' });
  const asPreorder = input.expectedTerms !== undefined;
  const quote = await quoteSeller(seller, input.lines, input.toRegion, session, asPreorder ? input.user._id : null);
  const { preorderItems } = quote;
  if (quote.problems.length || !quote.items.length) {
    const problems = shownProblems(quote.problems);
    throw new HttpError(409, problems[0] ? problemMessage(problems[0]) : 'Your cart is empty', { problems });
  }
  if (quote.delivery && !quote.delivery.available)
    throw new HttpError(409, `GreenFarm can't deliver ${seller.name}'s orders to ${quote.delivery.toRegion} yet. Choose another delivery address.`, { code: 'delivery_unavailable' });
  if (input.expectedTotal !== undefined && cents(input.expectedTotal) !== cents(quote.total))
    throw new HttpError(409, `The total for this order is now ${cedis(quote.total)}. Please check it and place your order again.`,
      { code: 'total_changed', quote: publicSellerQuote(quote) });
  if (preorderItems) {
    if (termsKey(preorderItems) !== input.expectedTerms) throw new HttpError(409, 'The expected date or terms changed while you were checking out. Please read them and place your pre-order again.',
      { code: 'terms_changed', quote: publicSellerQuote(quote) });
    await checkOpenPreorders(input.user._id, session);
    await takePlaces(seller._id, preorderItems, session);
  } else await reserveStock(seller._id, input.lines, session);
  const preorder = preorderItems && preorderTerms(preorderItems);
  const status = preorder ? 'Pre-ordered' : 'Order Placed';
  // GreenFarm's percentage and the rider's part are decided here, once, from the prices just checked.
  const finance = await financeSettings(session);
  const charged = await chargeCommission(seller._id, quote.items.map(({ stock: _stock, originalPrice: _originalPrice, ...item }) => item), commissionOn(finance), session);
  const order = new Order({
    vendorId: seller._id,
    user: input.user._id,
    customer: { name: input.user.fullName, email: input.user.email, phone: input.user.phone ?? '' },
    // Everything about the option is copied, so later edits to the listing never change a placed order.
    items: charged.items,
    shippingAddress: input.shippingAddress,
    paymentMethod: 'cash',
    deliveryInstructions: input.deliveryInstructions,
    subtotal: quote.subtotal, deliveryFee: quote.deliveryFee, tax: quote.tax, total: quote.total,
    taxRate: taxPercent(finance), commission: charged.commission, riderShare: roundMoney(quote.deliveryFee * finance.riderShare / 100),
    deliveryOtp: newDeliveryOtp(),
    status,
    ...(preorder && { preorder }),
    statusHistory: [{ status, note: preorder ? `Pre-order placed. ${expectedSentence(preorder)}` : input.byStaff ? 'Order placed by GreenFarm for the customer' : 'Order placed', timestamp: new Date() }],
    ...(input.checkoutKey && { checkoutKey: input.checkoutKey }),
    ...(input.fingerprint && { checkoutFingerprint: input.fingerprint }),
  });
  await order.save({ session });
  // Only the bought lines leave the cart: other sellers' items stay. With the cart's version, a cart changed by
  // another tab since it was read stops the checkout instead of losing that change (the transaction rolls back).
  const bought = input.lines.map((line) => {
    const variant = new mongoose.Types.ObjectId(line.variantId);
    // A line saved before options existed has no option: it is the product's first one, which has the product's ID.
    return { product: new mongoose.Types.ObjectId(line.productId), variant: line.variantId === line.productId ? { $in: [variant, null] } : variant };
  });
  const pull = { $pull: { items: { $or: bought } }, $inc: { __v: 1 } };
  if (input.cart) {
    const { matchedCount } = await Cart.updateOne({ _id: input.cart._id, __v: input.cart.version }, pull, { session });
    if (!matchedCount) throw new HttpError(409, 'Your basket changed while you were checking out. Check your order and try again.', { code: 'cart_changed' });
  } else if (!input.byStaff) await Cart.updateOne({ user: input.user._id }, pull, { session });
  await notifyOrder(order, status, session, true);
  // A unit a cancelled order gave back may be waiting for exactly this customer.
  for (const item of preorderItems ?? []) afterCommit(session, `Pre-orders waiting for ${String(item.variant)}`, () => catchUp(seller._id, item.product, item.variant));
  return order;
}

/** The short reference customers see for a receipt from the earlier combined checkout. */
export const checkoutNumber = (id: Types.ObjectId) => String(id).slice(-8).toUpperCase();

type Receipt = Pick<InstanceType<typeof CustomerOrder>, '_id' | 'currency' | 'paymentMethod' | 'subtotal' | 'deliveryFee' | 'tax' | 'total' | 'kind' | 'linked'>
  // The schema's timestamps write createdAt, which its inferred type leaves out.
  & { createdAt?: Date };

/** A receipt from the earlier combined checkout as its customer sees it: its totals, number, and each seller's order. */
/**
 * A Phase 11 receipt as its customer sees it: the amounts as placed, every seller order, and (Phase 12) the overall
 * status, payment status and progress worked out from those orders (services/orders.ts receiptStatus).
 */
export function presentCheckout(parent: Receipt, orders: OrderDocument[]) {
  return {
    _id: parent._id, number: checkoutNumber(parent._id), currency: parent.currency, paymentMethod: parent.paymentMethod,
    subtotal: parent.subtotal, deliveryFee: parent.deliveryFee, tax: parent.tax, total: parent.total, createdAt: parent.createdAt,
    // One checkout (services/oneCheckout.ts): goods in stock or pre-orders, and the other receipt of the same checkout.
    kind: parent.kind ?? 'now', linked: parent.linked ?? null,
    ...receiptStatus(orders),
    deliveries: deliveriesOf(orders),
    orders: orders.map((order) => present(order, 'customer')),
  };
}

/**
 * How a receipt's orders reach the customer: the parts of one trip together (one rider, one code, one payment;
 * services/trips.ts), every other order on its own. `due` is what is still to pay for it: the parts not cancelled and
 * not paid yet.
 */
export function deliveriesOf(orders: Pick<OrderDocument, '_id' | 'trip' | 'status' | 'isPaid' | 'total' | 'vendorSnapshot'>[]) {
  const groups = new Map<string, typeof orders>();
  for (const order of orders) {
    const key = String(order.trip ?? order._id);
    groups.set(key, [...(groups.get(key) ?? []), order]);
  }
  return [...groups.values()].map((parts) => {
    const live = parts.filter((order) => order.status !== 'Cancelled');
    return {
      together: parts.length > 1,
      orders: parts.map((order) => order._id),
      sellers: parts.map((order) => order.vendorSnapshot?.name ?? 'GreenFarm'),
      total: sum(live.map((order) => order.total)),
      due: sum(live.filter((order) => !order.isPaid).map((order) => order.total)),
    };
  });
}

/**
 * For the older POST /api/orders: what an earlier send with the same Idempotency-Key placed, if anything. A receipt
 * from the combined checkout with its orders, or an order (its key is on the order). Only the customer's own.
 * Reads: CustomerOrder, Order (with the rider and the delivery code, for the customer).
 */
export async function placedWith(userId: Types.ObjectId, checkoutKey: string | null) {
  if (!checkoutKey) return null;
  const parent = await CustomerOrder.findOne({ user: userId, checkoutKey });
  if (parent) {
    const orders = await withPartner(Order.find({ parentOrderId: parent._id, user: userId }).sort({ _id: 1 }).select('+deliveryOtp'));
    return { parent, orders };
  }
  const earlier = await withPartner(Order.findOne({ user: userId, checkoutKey }).select('+deliveryOtp'));
  return earlier ? { parent: null, orders: [earlier] } : null;
}
