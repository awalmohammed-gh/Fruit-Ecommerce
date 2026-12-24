/**
 * Offering and placing pre-orders: the product form's rules, the pre-order quote, and taking places at checkout.
 *
 * Module: pre-orders. Used by services/variants.ts (applyOptions), services/checkout.ts and controllers/
 * cartController.ts. What happens once goods arrive, dates change or an order is cancelled is in
 * services/preorderFulfilment.ts. The pure rules are in models/preorderOptions.ts, the numbers in config/preorderPolicy.ts.
 *
 * Integrity: takePlaces is one conditional update per line: it only matches while the option is on the same opening
 * with enough places left, so two customers can't take the last one. The customer's own limits are counted inside
 * the same transaction; two checkouts by one person both change their basket, so MongoDB retries the second, which
 * then counts the first.
 * Security: dates, prices, places and limits come from the database. What the browser sends (`expectedTerms`) is only
 * compared. Every product is looked up inside the seller's scope (vendorData).
 */
import { createHash } from 'node:crypto';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { orderTotals, productCount, type DeliveryCharges } from '../config/pricing.js';
import { preorderPolicy } from '../config/preorderPolicy.js';
import { GREENFARM_VENDOR_ID, vendorData } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import Order from '../models/Order.js';
import Product, { listingAvailability } from '../models/Product.js';
import Vendor, { availableVendorStatus, lockSellingVendor } from '../models/Vendor.js';
import { activeOption, optionName, type ProductOption } from '../models/productOptions.js';
import { dayEnd, dayStart, expectedText, placesLeft, preorderOf, preorderState, priceNow, stillWaiting, type Availability, type Preorder } from '../models/preorderOptions.js';
import { quotedItem, type CartLine, type LineProblem } from './orders.js';

const DAY = 86_400_000;

// ---------- The product form ----------

/** The pre-order fields a form may send. Left out means unchanged; null clears an optional one. */
export interface PreorderInput {
  expectedFrom?: Date; expectedTo?: Date | null; opensAt?: Date | null; closesAt?: Date;
  limit?: number; perCustomer?: number; price?: number | null; note?: string | null; paused?: boolean;
}

const keys = ['round', 'expectedFrom', 'expectedTo', 'opensAt', 'closesAt', 'limit', 'perCustomer', 'price', 'note', 'paused',
  'reserved', 'allocated', 'held', 'revision', 'overdueRevision', 'dateReason', 'releaseSurplus'] as const;
/** A plain copy without empty fields, whether it was read as a document or a lean record. */
export const plainPreorder = (preorder: Preorder): Preorder =>
  Object.fromEntries(keys.flatMap((key) => (preorder[key] === null || preorder[key] === undefined || preorder[key] === '' ? [] : [[key, preorder[key]]]))) as unknown as Preorder;

const sameDay = (a?: Date | null, b?: Date | null) => (a ? dayStart(a).getTime() : 0) === (b ? dayStart(b).getTime() : 0);

/**
 * Checks new dates. @throws 400 naming what to fix.
 * @param today the start of the current day.
 */
export function checkDates({ expectedFrom, expectedTo, opensAt, closesAt }: Pick<Preorder, 'expectedFrom' | 'expectedTo' | 'opensAt' | 'closesAt'>, today = dayStart(new Date())) {
  const latest = new Date(today.getTime() + preorderPolicy.maxDaysAhead * DAY);
  if (expectedFrom <= today) throw new HttpError(400, 'Choose an expected date in the future');
  if (expectedTo && expectedTo < expectedFrom) throw new HttpError(400, 'The end of the expected period must be after its start');
  if ((expectedTo ?? expectedFrom) > latest) throw new HttpError(400, `Goods can be expected at most ${preorderPolicy.maxDaysAhead} days from now`);
  if (closesAt < today) throw new HttpError(400, 'Choose a closing date that is not in the past');
  if (closesAt > dayEnd(expectedFrom)) throw new HttpError(400, "Pre-orders can't close after the goods are expected");
  if (opensAt && opensAt > closesAt) throw new HttpError(400, 'Pre-orders must open before they close');
}

const people = (waiting: number) => `Customers are waiting for ${waiting} of these on pre-order`;

/**
 * Applies a form's availability and pre-order fields to one option (a plain copy, not saved), after its stock and
 * on/off switch. Starting a pre-order, or giving one nobody waits for a new date, begins a new opening with its own
 * counts.
 * @throws 400 for missing or impossible fields; 409 when customers are waiting and the change would let them down.
 */
export function applyAvailability(option: ProductOption, input: { availability?: Availability; preorder?: PreorderInput }) {
  const current = preorderOf(option);
  const waiting = current ? stillWaiting(current) : 0;
  const next = input.availability ?? option.availability ?? 'in-stock';
  if (waiting && option.isActive === false) throw new HttpError(409, `${people(waiting)}. "${option.label}" can be switched off once they have been supplied or cancelled.`);
  if (next !== 'pre-order') {
    if (waiting) throw new HttpError(409, `${people(waiting)}. Record what arrived, or cancel those orders, on the Pre-orders page first.`);
    // Goods a cancelled order gave back while nobody was waiting.
    if (current?.held) { option.stock += current.held; option.preorder = { ...current, held: 0 }; }
    option.availability = next === 'in-stock' ? null : next;
    return;
  }
  if (option.stock > 0) throw new HttpError(409, `"${option.label}" still has ${option.stock} in stock. Pre-orders can start once its stock is 0.`);
  const sent = input.preorder;
  if (!current && !sent?.expectedFrom) throw new HttpError(400, `Enter when "${option.label}" is expected`);
  const merged = { ...current, ...sent } as Preorder;
  if (!merged.closesAt) throw new HttpError(400, `Enter when pre-orders for "${option.label}" close`);
  if (!merged.limit) throw new HttpError(400, `Enter how many of "${option.label}" can be pre-ordered`);
  if (!merged.perCustomer) throw new HttpError(400, `Enter how many of "${option.label}" one customer can pre-order`);
  const dateMoved = !current || !sameDay(current.expectedFrom, merged.expectedFrom) || !sameDay(current.expectedTo, merged.expectedTo);
  if (waiting && dateMoved) throw new HttpError(409, `${people(waiting)}. Change the expected date on the Pre-orders page, so they are told.`);
  // Unchanged dates are left alone: a late pre-order must not stop the seller saving something else.
  if (dateMoved || !sameDay(current!.closesAt, merged.closesAt) || !sameDay(current!.opensAt, merged.opensAt)) checkDates(merged);
  const fresh = !current || dateMoved;
  const counts = fresh ? { round: new mongoose.Types.ObjectId(), reserved: 0, allocated: 0, held: current?.held ?? 0, revision: 1, overdueRevision: null, dateReason: null, releaseSurplus: false, ...(!current && { paused: sent?.paused ?? false }) } : {};
  const preorder = plainPreorder({ ...merged, ...counts });
  if (preorder.limit < preorder.reserved) throw new HttpError(409, `${preorder.reserved} of "${option.label}" are already pre-ordered, so the limit can't be lower than that`);
  if (preorder.perCustomer > preorder.limit) throw new HttpError(400, "One customer can't pre-order more than the total");
  option.availability = 'pre-order';
  option.preorder = preorder;
}

/** @throws 409 when customers are waiting for any option, so the product can't be deleted or archived under them. */
export function refuseWhileWaiting(options: readonly ProductOption[], action: 'delete' | 'archive') {
  const waiting = options.reduce((sum, option) => sum + (preorderOf(option) ? stillWaiting(option.preorder!) : 0), 0);
  if (waiting) throw new HttpError(409, `${people(waiting)}. Supply or cancel those orders before you ${action} this product.`);
}

// ---------- The basket and checkout ----------

/** Whether a line is bought from stock now or pre-ordered. Decided by the product, never by the request. */
export type SaleMode = 'now' | 'preorder';

/** Keeps the lines bought this way. Lines whose product is gone count as "now", where checkout explains it. */
export async function linesFor(mode: SaleMode, lines: CartLine[], session: ClientSession | null) {
  if (!lines.length) return [];
  const products = await Product.find({ _id: { $in: lines.map((line) => line.productId) }, 'variants.availability': 'pre-order' })
    .select('unit price stock variants').session(session).lean();
  const byId = new Map(products.map((product) => [String(product._id), product]));
  return lines.filter((line) => {
    const product = byId.get(line.productId);
    const option = product && activeOption(product, line.variantId);
    return !!(option && preorderOf(option)) === (mode === 'preorder');
  });
}

/** How many one customer may put in the basket now: 0 while the pre-order isn't open. */
export const preorderMaximum = (preorder: Preorder) =>
  preorderState(preorder) === 'open' ? Math.min(preorder.perCustomer, placesLeft(preorder)) : 0;

/** What this customer already pre-ordered in each opening, by round. Cancelled orders give their places back. */
async function alreadyPreordered(userId: Types.ObjectId, rounds: Types.ObjectId[], session: ClientSession | null) {
  const rows = await Order.aggregate<{ _id: Types.ObjectId; quantity: number }>([
    { $match: { user: userId, status: { $ne: 'Cancelled' }, 'preorder.lines.round': { $in: rounds } } },
    { $unwind: '$preorder.lines' }, { $match: { 'preorder.lines.round': { $in: rounds } } },
    { $group: { _id: '$preorder.lines.round', quantity: { $sum: '$preorder.lines.quantity' } } },
  ]).session(session);
  return new Map(rows.map((row) => [String(row._id), row.quantity]));
}

/** The latest of several expected dates: the order is delivered together, when the last goods come. */
export function latestExpected(lines: readonly { expectedFrom: Date; expectedTo?: Date | null | undefined }[]) {
  const last = lines.reduce((best, line) => ((line.expectedTo ?? line.expectedFrom) > (best.expectedTo ?? best.expectedFrom) ? line : best));
  return { expectedFrom: last.expectedFrom, ...(last.expectedTo && { expectedTo: last.expectedTo }) };
}

/**
 * Prices one seller's pre-order lines from the database, like quoteCart does for goods in stock. `problems` explains
 * lines that can't be pre-ordered (closed, full, over the customer's limit) instead of failing.
 * Reads: Vendor, Product, and the customer's own orders.
 */
export async function quotePreorder(vendorId: Types.ObjectId, userId: Types.ObjectId, lines: CartLine[], session: ClientSession | null, delivery: { charges: DeliveryCharges; fee?: number | undefined }) {
  const vendor = await Vendor.findOne({ _id: vendorId, ...availableVendorStatus }).select('preordersSuspended').session(session).lean();
  const products = vendor ? await Product.find(vendorData(vendorId).where({
    _id: { $in: lines.map((line) => line.productId) }, ...listingAvailability(vendorId),
  }, true)).session(session).lean() : [];
  const byId = new Map(products.map((product) => [String(product._id), product]));
  const found = lines.map((line) => {
    const product = byId.get(line.productId);
    const option = product && activeOption(product, line.variantId);
    return { line, product, option, preorder: option && preorderOf(option) };
  });
  const taken = await alreadyPreordered(userId, found.flatMap(({ preorder }) => (preorder ? [preorder.round] : [])), session);
  const items = [];
  const problems: LineProblem[] = [];
  for (const { line, product, option, preorder } of found) {
    const { productId, variantId, quantity } = line;
    if (!product || !option || !preorder) { problems.push({ productId, variantId, ...(product && { name: product.name }), reason: 'unavailable', available: 0 }); continue; }
    const name = optionName(product, option);
    const state = vendor!.preordersSuspended ? 'paused' : preorderState(preorder);
    const own = Math.max(0, preorder.perCustomer - (taken.get(String(preorder.round)) ?? 0));
    if (state !== 'open' && state !== 'full') problems.push({ productId, variantId, name, reason: 'preorder_closed', available: 0 });
    else if (placesLeft(preorder) < quantity) problems.push({ productId, variantId, name, reason: 'preorder_full', available: placesLeft(preorder) });
    else if (own < quantity) problems.push({ productId, variantId, name, reason: 'customer_limit', available: own });
    items.push({
      ...quotedItem(product, option, quantity, priceNow(option)), originalPrice: priceNow(option), stock: placesLeft(preorder),
      preorder: {
        round: preorder.round, revision: preorder.revision, expectedFrom: preorder.expectedFrom, ...(preorder.expectedTo && { expectedTo: preorder.expectedTo }),
        ...(preorder.note && { note: preorder.note }),
      },
    });
  }
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  return { items, problems, ...orderTotals(subtotal, productCount(items.map((item) => item.product)), delivery.charges, delivery.fee) };
}
export type PreorderItem = Awaited<ReturnType<typeof quotePreorder>>['items'][number];

/** Identifies the dates a customer was shown. Checkout compares it, so terms that changed meanwhile are never accepted unseen. */
export const termsKey = (items: readonly PreorderItem[]) => createHash('sha256')
  .update(JSON.stringify(items.map(({ variant, preorder }) => [String(variant), String(preorder.round), preorder.revision, preorder.expectedFrom, preorder.expectedTo ?? null, preorder.note ?? '']).sort()))
  .digest('base64url').slice(0, 24);

/** Stops when the customer already has preorderPolicy.maxOpenPerCustomer pre-orders waiting. Reads their own orders. */
export async function checkOpenPreorders(userId: Types.ObjectId, session: ClientSession) {
  const open = await Order.countDocuments({ user: userId, status: 'Pre-ordered' }).session(session);
  if (open >= preorderPolicy.maxOpenPerCustomer)
    throw new HttpError(409, `You have ${open} pre-orders waiting, which is the most you can have at once. You can place another once one of them arrives or is cancelled.`, { code: 'preorder_limit' });
}

/**
 * Takes the places, or throws (409), which rolls the checkout back. Each update matches only the same opening, still
 * open, with room for the whole quantity.
 */
export async function takePlaces(vendorId: Types.ObjectId, items: readonly PreorderItem[], session: ClientSession) {
  // Independent sellers are locked, as in reserveStock, so GreenFarm stopping a seller and a checkout can't cross.
  if (!vendorId.equals(GREENFARM_VENDOR_ID)) {
    const vendor = await lockSellingVendor(vendorId, session);
    if (!vendor || vendor.preordersSuspended) throw new HttpError(409, "This seller isn't taking pre-orders right now");
  }
  const data = vendorData(vendorId);
  const now = new Date();
  for (const item of items) {
    const product = await Product.findOne(data.where({ _id: item.product, ...listingAvailability(vendorId) }, true)).select('variants name unit price stock').session(session).lean();
    const option = product && activeOption(product, item.variant);
    const limit = (option && preorderOf(option)?.limit) ?? 0;
    const { matchedCount } = await Product.updateOne(data.where({
      _id: item.product, ...listingAvailability(vendorId),
      variants: { $elemMatch: {
        _id: item.variant, isActive: true, availability: 'pre-order', 'preorder.round': item.preorder.round, 'preorder.revision': item.preorder.revision,
        'preorder.paused': { $ne: true }, 'preorder.closesAt': { $gte: now }, 'preorder.limit': limit, 'preorder.reserved': { $lte: limit - item.quantity },
      } },
    }, true), { $inc: { 'variants.$.preorder.reserved': item.quantity } }, { session });
    if (!matchedCount) throw new HttpError(409, `The last ${item.name} on pre-order have just been taken. Check your basket and try again.`, { code: 'preorder_full' });
  }
}

/** What goes on the order: the agreed dates, and a line per option with the opening its place belongs to. */
export function preorderTerms(items: readonly PreorderItem[], now = new Date()) {
  const latest = latestExpected(items.map((item) => item.preorder));
  return {
    agreedFrom: latest.expectedFrom, ...(latest.expectedTo && { agreedTo: latest.expectedTo }), ...latest,
    acceptedAt: now, termsVersion: preorderPolicy.termsVersion,
    lines: items.map(({ product, variant, quantity, preorder: { round, revision, expectedFrom, expectedTo } }) => ({ product, variant, round, quantity, revision, expectedFrom, ...(expectedTo && { expectedTo }) })),
  };
}

/** "Expected around 12 January 2027", for the status history and notices. */
export const expectedSentence = (dates: { expectedFrom: Date; expectedTo?: Date | null | undefined }) => `Expected ${expectedText(dates.expectedFrom, dates.expectedTo)}`;
