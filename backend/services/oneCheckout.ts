/**
 * One checkout: every seller's items in the customer's basket, placed with one "Place order" (since 2026-12-22).
 *
 * Purpose: the customer checks out once, and each seller still receives its own order with only its own items. Module:
 * orders. Used by controllers/checkoutController.ts (GET /api/checkout/quote, POST /api/checkout/orders).
 * Dependencies: services/checkout.ts (bySeller, the address, the waiting limit, problem wording, the receipt view),
 * services/orders.ts (quoteCart, reserveStock), services/preorders.ts, services/deliveryFees.ts, services/commission.ts,
 * services/finance.ts, services/notifications.ts, services/orderEmails.ts; models CustomerOrder, Order, Cart, Vendor.
 *
 * How the basket becomes orders:
 * - Who sells each line comes from Product.vendorId in the database (bySeller), and prices, stock and fees from the
 *   database too. The browser sends only the address, the instructions, the total it showed (compared, never charged),
 *   the key of the pre-order dates it showed, and an Idempotency-Key.
 * - Each seller's goods in stock become one order (a "part") under one receipt (CustomerOrder, kind "now"). Its
 *   pre-orders become another order under a second receipt (kind "preorder"), because they arrive and are paid later.
 * - Parts collected in the same region travel together (a trip; services/trips.ts): one rider collects from every
 *   seller, the customer gives one code and pays once. The trip's fee is that route's fee plus the extra-pickup charge
 *   (DeliverySettings.extraPickupFee) for each seller after the first. The first part carries the route fee and each
 *   other part one extra-pickup charge, so the parts add up to exactly the trip's fee and a part cancelled later takes
 *   only its own share off. A seller in another region, or with no region on file, is a delivery of its own.
 * - Free delivery and its threshold apply to the goods in stock as a whole; the tax is the tax rate on each part's
 *   subtotal. Pre-order parts are priced as before, each on its own (they come on their own).
 * - All or nothing: a problem (stock, a closed seller, a route GreenFarm doesn't deliver, a changed total or changed
 *   pre-order dates) stops the checkout before any stock moves. Nothing is written and the basket stays as it was.
 * Writes, in the caller's transaction: stock or pre-order places, the receipts, one Order per part, the basket (only the
 * bought lines, and only if it hasn't changed since it was read), each seller's and the office's notices, and one
 * notice and one email for the customer per receipt.
 */
import { createHash } from 'node:crypto';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { preorderPolicy } from '../config/preorderPolicy.js';
import { pricing, roundMoney } from '../config/pricing.js';
import { HttpError } from '../middleware/errors.js';
import Cart from '../models/Cart.js';
import CustomerOrder from '../models/CustomerOrder.js';
import Order, { type OrderDocument } from '../models/Order.js';
import Vendor, { availableVendorStatus } from '../models/Vendor.js';
import { afterCommit } from './afterCommit.js';
import {
  bySeller, checkoutNumber, checkWaitingLimit, customerAddress, presentCheckout, problemMessage, shownProblems, shownStock,
  type CheckoutSeller,
} from './checkout.js';
import { chargeCommission } from './commission.js';
import { deliveryCharges, deliveryFeesFrom, regionOf, type DeliveryFee } from './deliveryFees.js';
import { commissionOn, financeSettings, taxPercent } from './finance.js';
import { createNotification, noticesTogether, notifyOrder } from './notifications.js';
import { queueCheckoutEmail } from './orderEmails.js';
import { newDeliveryOtp, quoteCart, reserveStock, withPartner, type CartLine, type LineProblem } from './orders.js';
import { catchUp } from './preorderFulfilment.js';
import { latestExpected, linesFor, preorderTerms, quotePreorder, takePlaces, termsKey, type PreorderItem } from './preorders.js';

type Priced = Awaited<ReturnType<typeof quoteCart>>;
interface Totals { subtotal: number; deliveryFee: number; tax: number; total: number }

/** One seller's goods in stock, or one seller's pre-orders: one order once placed. */
export interface Part extends Totals {
  seller: CheckoutSeller;
  kind: 'now' | 'preorder';
  lines: CartLine[];
  items: Priced['items'];
  /** The pre-order lines with their dates (the same entries as `items`); null for goods in stock. */
  preorderItems: PreorderItem[] | null;
  /** Goods in stock: the products read without saved options (a hint for reserveStock; private to the server). */
  plain?: string[];
  /** The route from the seller to the chosen address; null before an address is chosen. */
  route: DeliveryFee | null;
  /** Where the goods are collected (private to the server); null when the seller has no region on file. */
  fromRegion: string | null;
  /** Which delivery (index into OneQuote.deliveries) the part goes in. */
  delivery: number;
}
/** How parts reach the customer: several in stock from one region together (a trip), every other part on its own. */
export interface Delivery { kind: 'now' | 'preorder'; parts: Part[]; together: boolean; fee: number }
export interface OneQuote {
  parts: Part[];
  deliveries: Delivery[];
  problems: LineProblem[];
  /** The goods in stock, and the pre-orders, added up; null when there are none. */
  now: Totals | null;
  preorder: Totals | null;
  /** Everything the customer agrees to pay: the goods in stock now, the pre-orders when they come. */
  total: number;
  region: string | null;
  /** Sellers whose route to the chosen address GreenFarm doesn't deliver: the checkout can't be placed. */
  unavailable: string[];
  /** Stands for every pre-order date shown (one key for all the pre-order parts); null without pre-orders. */
  terms: string | null;
  cart: { _id: Types.ObjectId; version: number } | null;
}

const cents = (value: number) => Math.round(value * 100);
/** Adds money amounts in pesewas, so a sum of rounded amounts never drifts. */
const sum = (values: number[]) => roundMoney(values.reduce((total, value) => total + cents(value), 0) / 100);
const cedis = (value: number) => `GH₵${value.toFixed(2)}`;
const totalsOf = (list: Totals[]): Totals | null => list.length ? {
  subtotal: sum(list.map((part) => part.subtotal)), deliveryFee: sum(list.map((part) => part.deliveryFee)),
  tax: sum(list.map((part) => part.tax)), total: sum(list.map((part) => part.total)),
} : null;
/** A part's tax and total once its share of the delivery fee is known. The tax is on the goods only, as orderTotals. */
function withFee(subtotal: number, fee: number, taxRate: number): Totals {
  const tax = roundMoney(subtotal * taxRate);
  return { subtotal: roundMoney(subtotal), deliveryFee: fee, tax, total: roundMoney((cents(subtotal) + cents(fee) + cents(tax)) / 100) };
}
const unavailableLines = (lines: CartLine[]): LineProblem[] =>
  lines.map((line) => ({ productId: line.productId, variantId: line.variantId, reason: 'unavailable', available: 0 }));

/**
 * Everything in the customer's basket, priced from the database, split into parts and deliveries, with the fees to
 * `region` (the chosen address's region; null before one is chosen: the default fee is shown and nothing is checked
 * against routes). Informational on its own; placeAll runs it again inside its transaction.
 * Reads: Cart, Product (owners; which lines are pre-orders; then each seller's listings), Vendor, DeliverySettings,
 * FinanceSettings, DeliveryRate (one read for every seller's route).
 */
export async function quoteAll(userId: Types.ObjectId, region: string | null, session: ClientSession | null = null): Promise<OneQuote> {
  const cart = await Cart.findOne({ user: userId }).select('items __v').session(session).lean();
  const all = cart?.items.map((line) => ({ productId: String(line.product), variantId: String(line.variant ?? line.product), quantity: line.quantity })) ?? [];
  const { groups, missing } = await bySeller(all, session);
  const problems = unavailableLines(missing);
  // Only approved, open sellers: a closed seller's lines are reported as unavailable.
  const open = await Vendor.find({ _id: { $in: groups.map((group) => group.vendorId) }, ...availableVendorStatus }).select('name slug logo administration.region').session(session).lean();
  const sellerOf = new Map(open.map((seller): [string, CheckoutSeller] => [String(seller._id), { _id: seller._id, name: seller.name, slug: seller.slug, logo: seller.logo ?? '' }]));
  const pickupOf = new Map(open.map((seller) => [String(seller._id), regionOf(seller._id, seller)]));
  const charges = await deliveryCharges(session);
  // Read once for the whole basket, not seller by seller: every seller's route, and which lines are pre-orders
  // (a line that isn't one is bought from stock now, as linesFor decides).
  const selling = groups.filter((group) => sellerOf.has(String(group.vendorId)));
  const routes = region ? await deliveryFeesFrom(selling.map((group) => pickupOf.get(String(group.vendorId)) ?? null), region, charges, session) : [];
  const routeOf = new Map(selling.map((group, index) => [String(group.vendorId), routes[index] ?? null]));
  const preordered = new Set(await linesFor('preorder', selling.flatMap((group) => group.lines), session));
  const parts: Part[] = [];
  // One seller at a time: a transaction's session can't run operations in parallel.
  for (const group of groups) {
    const seller = sellerOf.get(String(group.vendorId));
    if (!seller) { problems.push(...unavailableLines(group.lines)); continue; }
    const route = routeOf.get(String(seller._id)) ?? null;
    const fromRegion = route ? route.fromRegion ?? null : pickupOf.get(String(seller._id)) ?? null;
    const now = group.lines.filter((line) => !preordered.has(line));
    if (now.length) {
      // The seller was just read as approved and open, above.
      const priced = await quoteCart(seller._id, now, session, { charges, fee: route?.fee, sellerChecked: true });
      problems.push(...priced.problems);
      if (priced.items.length) parts.push({ seller, kind: 'now', lines: now, items: priced.items, preorderItems: null, plain: priced.plain, route, fromRegion, delivery: -1, ...withFee(priced.subtotal, 0, charges.taxRate) });
    }
    const later = group.lines.filter((line) => preordered.has(line));
    if (later.length) {
      const priced = await quotePreorder(seller._id, userId, later, session, { charges, fee: route?.fee });
      problems.push(...priced.problems);
      const { subtotal, deliveryFee, tax, total } = priced;
      if (priced.items.length) parts.push({ seller, kind: 'preorder', lines: later, items: priced.items, preorderItems: priced.items, route, fromRegion, delivery: -1, subtotal, deliveryFee, tax, total });
    }
  }

  // Goods in stock: one trip per pickup region. Free delivery is decided on all of them together.
  const inStock = parts.filter((part) => part.kind === 'now');
  const free = !charges.feeEnabled || (charges.freeDeliveryEnabled && sum(inStock.map((part) => part.subtotal)) > charges.freeDeliveryOver);
  const extra = charges.extraPickupFee ?? 0;
  const byRegion = new Map<string, Part[]>();
  for (const part of inStock) {
    const key = part.fromRegion ?? `alone:${String(part.seller._id)}`;
    byRegion.set(key, [...(byRegion.get(key) ?? []), part]);
  }
  const deliveries: Delivery[] = [];
  for (const together of byRegion.values()) {
    together.forEach((part, index) => {
      // Every part of a trip has the same route (same pickup region, same address), so the first one's fee is the trip's.
      const fee = free ? 0 : index === 0 ? part.route?.fee ?? charges.deliveryFee : extra;
      Object.assign(part, withFee(part.subtotal, fee, charges.taxRate), { delivery: deliveries.length });
    });
    deliveries.push({ kind: 'now', parts: together, together: together.length > 1, fee: sum(together.map((part) => part.deliveryFee)) });
  }
  for (const part of parts.filter((item) => item.kind === 'preorder')) {
    part.delivery = deliveries.length;
    deliveries.push({ kind: 'preorder', parts: [part], together: false, fee: part.deliveryFee });
  }

  const later = parts.filter((part) => part.kind === 'preorder');
  const [now, preorder] = [totalsOf(inStock), totalsOf(later)];
  return {
    parts, deliveries, problems, now, preorder,
    total: sum([now?.total ?? 0, preorder?.total ?? 0]),
    region,
    unavailable: [...new Set(parts.filter((part) => part.route && !part.route.available).map((part) => part.seller.name))],
    terms: later.length ? createHash('sha256').update(later.map((part) => `${String(part.seller._id)}:${termsKey(part.preorderItems!)}`).join('|')).digest('base64url').slice(0, 32) : null,
    cart: cart ? { _id: cart._id, version: cart.__v ?? 0 } : null,
  };
}

/**
 * The quote as the storefront receives it: each part with its seller's public details, items and amounts, how the
 * parts are delivered, the problems, and the totals. No vendor IDs, pickup regions or exact stock of independent sellers.
 */
export function publicOneQuote(quote: OneQuote) {
  const part = ({ seller, kind, delivery, items, preorderItems, subtotal, deliveryFee, tax, total }: Part) => {
    const shown = preorderItems?.map(({ preorder: { round: _round, revision: _revision, ...dates }, ...item }) => ({ ...item, preorder: dates })) ?? items;
    return {
      seller: { name: seller.name, slug: seller.slug, logo: seller.logo }, kind, delivery,
      items: shown.map((item) => ({ ...shownStock(seller._id, item), lineTotal: roundMoney(cents(item.price) * item.quantity / 100) })),
      subtotal, deliveryFee, tax, total,
      ...(preorderItems?.length && { expected: latestExpected(preorderItems.map((item) => item.preorder)) }),
    };
  };
  return {
    parts: quote.parts.map(part),
    deliveries: quote.deliveries.map(({ kind, together, parts, fee }) => ({ kind, together, sellers: parts.map((item) => item.seller.name), fee })),
    problems: shownProblems(quote.problems),
    now: quote.now, preorder: quote.preorder, total: quote.total,
    currency: pricing.currency, paymentMethod: 'cash' as const,
    delivery: quote.region ? { region: quote.region, available: !quote.unavailable.length, unavailable: quote.unavailable } : null,
    terms: quote.terms,
  };
}

/** What one checkout request asked for, hashed: the same Idempotency-Key must always mean the same request. */
export function oneCheckoutFingerprint(addressId: string, deliveryInstructions: string, expectedTotal: number, expectedTerms: string | null) {
  return createHash('sha256').update(JSON.stringify(['one', addressId, deliveryInstructions, cents(expectedTotal), expectedTerms ?? ''])).digest('base64url');
}

const reusedKey = () => new HttpError(422, 'This checkout was already used for a different order. Refresh the page and try again.', { code: 'checkout_key_reused' });

/**
 * The receipt an earlier send of this checkout wrote (a double click, a retry after a lost answer); null for a new
 * key. A key used for a different request, by one seller's checkout or by Phase 11's checkout is refused (422).
 * Reads: CustomerOrder, Order (the customer's own).
 */
export async function replayedCheckout(userId: Types.ObjectId, checkoutKey: string, fingerprint: string) {
  const earlier = await CustomerOrder.findOne({ user: userId, checkoutKey }).select('+fingerprint');
  if (!earlier) {
    if (await Order.exists({ user: userId, checkoutKey })) throw reusedKey();
    return null;
  }
  if (earlier.fingerprint !== fingerprint) throw reusedKey();
  return earlier;
}

/** A checkout as its customer sees it: the receipt (with every part and how each is delivered) and the linked one. */
export async function presentOneCheckout(userId: Types.ObjectId, receiptId: Types.ObjectId | string) {
  const receipt = await CustomerOrder.findOne({ _id: receiptId, user: userId });
  if (!receipt) return null;
  const linked = receipt.linked ? await CustomerOrder.findOne({ _id: receipt.linked, user: userId }) : null;
  const ordersOf = (id: Types.ObjectId) => withPartner(Order.find({ parentOrderId: id, user: userId }).sort({ _id: 1 }).select('+deliveryOtp'));
  const [orders, linkedOrders] = await Promise.all([ordersOf(receipt._id), linked ? ordersOf(linked._id) : null]);
  const [now, preorder] = receipt.kind === 'preorder' ? [linked, receipt] : [receipt, linked];
  const view = (doc: typeof receipt | null, list: OrderDocument[] | null) => doc && list ? presentCheckout(doc, list) : null;
  return {
    checkout: view(receipt, orders)!,
    now: view(now, now === receipt ? orders : linkedOrders),
    preorder: view(preorder, preorder === receipt ? orders : linkedOrders),
  };
}

export interface OneCheckoutInput {
  user: { _id: Types.ObjectId; fullName: string; email: string; phone?: string | null };
  addressId: string;
  deliveryInstructions: string;
  /** The total the customer reviewed. Only compared: a different server total stops the checkout (409). */
  expectedTotal: number;
  /** The pre-order dates key the customer accepted (OneQuote.terms); null when they saw no pre-orders. */
  expectedTerms: string | null;
  checkoutKey: string;
  fingerprint: string;
}

/**
 * Places the whole basket inside the caller's transaction (services/orders.ts transaction) and returns the main receipt.
 * Steps: the customer's address; the quote again, from the basket as it is now; stop on any problem (409 with
 * `problems`, `delivery_unavailable`, `total_changed` with the new `quote`, `terms_changed`); the waiting limits; take
 * stock (conditional decrements) and pre-order places; the receipts; one Order per part (models/Order.ts re-checks that
 * its seller is open and owns every line); the bought lines leave the basket; the notices and emails are queued.
 */
export async function placeAll(input: OneCheckoutInput, session: ClientSession) {
  const { user } = input;
  const { region, shippingAddress } = await customerAddress(user._id, input.addressId, session);
  const quote = await quoteAll(user._id, region, session);
  if (quote.problems.length) {
    const problems = shownProblems(quote.problems);
    throw new HttpError(409, problemMessage(problems[0]!), { problems });
  }
  if (!quote.parts.length || !quote.cart) throw new HttpError(409, 'Your basket is empty', { code: 'empty' });
  if (quote.unavailable.length)
    throw new HttpError(409, `GreenFarm can't deliver ${quote.unavailable.join(' and ')}'s items to ${region} yet. Remove them from your basket, or choose another address.`, { code: 'delivery_unavailable' });
  if (cents(input.expectedTotal) !== cents(quote.total))
    throw new HttpError(409, `Your order now comes to ${cedis(quote.total)}. Please check it and place your order again.`, { code: 'total_changed', quote: publicOneQuote(quote) });
  if (quote.terms !== input.expectedTerms)
    throw new HttpError(409, 'The expected date of a pre-order changed while you were checking out. Please read it and place your order again.', { code: 'terms_changed', quote: publicOneQuote(quote) });

  const inStock = quote.parts.filter((part) => part.kind === 'now');
  const later = quote.parts.filter((part) => part.kind === 'preorder');
  if (inStock.length) await checkWaitingLimit(user._id, session);
  if (later.length) {
    const open = await Order.countDocuments({ user: user._id, status: 'Pre-ordered' }).session(session);
    if (open + later.length > preorderPolicy.maxOpenPerCustomer)
      throw new HttpError(409, `You can have ${preorderPolicy.maxOpenPerCustomer} pre-orders waiting at once, and you have ${open}. Remove some pre-orders from your basket, or place them once others arrive.`, { code: 'preorder_limit' });
  }
  for (const part of inStock) await reserveStock(part.seller._id, part.lines, session, { plain: new Set(part.plain) });
  for (const part of later) await takePlaces(part.seller._id, part.preorderItems!, session);

  // The receipts first: each order checks that its receipt is this customer's (models/Order.ts).
  const ids = { now: inStock.length ? new mongoose.Types.ObjectId() : null, preorder: later.length ? new mongoose.Types.ObjectId() : null };
  const mainKind = ids.now ? 'now' : 'preorder';
  const receipts: InstanceType<typeof CustomerOrder>[] = [];
  for (const kind of ['now', 'preorder'] as const) {
    const id = ids[kind];
    if (!id) continue;
    const other = ids[kind === 'now' ? 'preorder' : 'now'];
    // The main receipt holds the customer's key; the pre-order one, when there are both, a key derived from it.
    const checkoutKey = kind === mainKind ? input.checkoutKey : `${input.checkoutKey.slice(0, 96)}-pre`;
    const [receipt] = await CustomerOrder.create([{
      _id: id, user: user._id, checkoutKey, paymentMethod: 'cash', ...totalsOf(kind === 'now' ? inStock : later)!, kind,
      ...(other && { linked: other }), fingerprint: input.fingerprint,
    }], { session });
    receipts.push(receipt!);
  }

  // One code for each trip, shared by its parts: the customer gives it once.
  const trips = new Map(quote.deliveries.flatMap((delivery, index) => delivery.together ? [[index, { id: new mongoose.Types.ObjectId(), otp: newDeliveryOtp() }] as const] : []));
  const finance = await financeSettings(session);
  const orders: OrderDocument[] = [];
  for (const part of quote.parts) {
    const charged = await chargeCommission(part.seller._id, part.items.map(({ stock: _stock, originalPrice: _originalPrice, ...item }) => item), commissionOn(finance), session);
    const preorder = part.preorderItems && preorderTerms(part.preorderItems);
    const status = preorder ? 'Pre-ordered' : 'Order Placed';
    const trip = trips.get(part.delivery);
    const order = new Order({
      vendorId: part.seller._id,
      user: user._id,
      customer: { name: user.fullName, email: user.email, phone: user.phone ?? '' },
      items: charged.items,
      shippingAddress,
      paymentMethod: 'cash',
      deliveryInstructions: input.deliveryInstructions,
      subtotal: part.subtotal, deliveryFee: part.deliveryFee, tax: part.tax, total: part.total,
      taxRate: taxPercent(finance), commission: charged.commission, riderShare: roundMoney(part.deliveryFee * finance.riderShare / 100),
      deliveryOtp: trip?.otp ?? newDeliveryOtp(),
      status,
      parentOrderId: ids[part.kind]!,
      ...(trip && { trip: trip.id }),
      ...(preorder && { preorder }),
      statusHistory: [{ status, note: preorder ? 'Pre-order placed' : trip ? 'Order placed. One rider collects it with the customer\'s other sellers\' items' : 'Order placed', timestamp: new Date() }],
    });
    await order.save({ session });
    orders.push(order);
  }

  // Only the bought lines leave the basket, and only from the basket as it was read: a change made in another tab
  // meanwhile stops the checkout (and rolls everything back) instead of being lost.
  const bought = quote.parts.flatMap((part) => part.lines).map((line) => {
    const variant = new mongoose.Types.ObjectId(line.variantId);
    // A line saved before options existed has no option: it is the product's first one, which has the product's ID.
    return { product: new mongoose.Types.ObjectId(line.productId), variant: line.variantId === line.productId ? { $in: [variant, null] } : variant };
  });
  const { matchedCount } = await Cart.updateOne({ _id: quote.cart._id, __v: quote.cart.version }, { $pull: { items: { $or: bought } }, $inc: { __v: 1 } }, { session });
  if (!matchedCount) throw new HttpError(409, 'Your basket changed while you were checking out. Check your order and try again.', { code: 'cart_changed' });

  // Each seller and the office hear about each order; the customer once per receipt. Saved together, in two writes.
  await noticesTogether(session, async () => {
    for (const order of orders) await notifyOrder(order, order.status, session, true, {}, { customer: false });
    for (const receipt of receipts) {
      const mine = orders.filter((order) => order.parentOrderId?.equals(receipt._id));
      const sellers = mine.length === 1 ? '1 seller' : `${mine.length} sellers`;
      const number = checkoutNumber(receipt._id);
      await createNotification({
        audience: 'individual', recipient: String(user._id), recipientAccount: 'customer', type: 'order',
        ...(receipt.kind === 'preorder'
          ? { title: 'Pre-order placed', message: `Pre-order #${number} from ${sellers} is placed. We'll tell you when the goods arrive; you pay when they are delivered.` }
          : { title: 'Order placed', message: `Order #${number} from ${sellers} is placed: ${cedis(receipt.total)}. Each seller is preparing their part; you pay your rider on delivery.` }),
        link: `/my-orders/checkout/${receipt._id}`,
      }, session);
      queueCheckoutEmail(receipt, mine, session);
    }
  });
  // A unit a cancelled order gave back may be waiting for exactly this customer.
  for (const part of later) for (const item of part.preorderItems!)
    afterCommit(session, `Pre-orders waiting for ${String(item.variant)}`, () => catchUp(part.seller._id, item.product, item.variant));
  return receipts.find((receipt) => receipt.kind === mainKind)!;
}
