/**
 * What happens to pre-orders after they are placed: goods arriving, a new expected date, and late dates.
 *
 * Module: pre-orders. Used by controllers/preorderController.ts (the seller's and GreenFarm's Pre-orders pages),
 * services/orders.ts (restoreStock, after a cancel) and the background sweep in server.ts and serverless.ts.
 *
 * How goods are shared out:
 * - recordArrival writes the delivery and raises the option's `held` in one short transaction. The request key makes a
 *   repeated send return the first record instead of counting the goods twice.
 * - catchUp then serves waiting orders one at a time, in the order they were placed, each in its own transaction:
 *   `held` goes down, `allocated` goes up, the order's line is marked ready, and the order is Confirmed once all of its
 *   lines are. An order is served in full or not at all; the first that can't be filled waits, and so do those behind it.
 * - What is left goes on sale only when an arrival was recorded and nobody is waiting.
 * One order per transaction, because every notice updates one shared counter (services/notifications.ts): telling eighty
 * customers in a single transaction would hold up everyone else's checkout.
 *
 * Everything in catchUp reads what is left to do from the database, so it can stop at any point, run twice, or run in
 * two places at once: MongoDB refuses the second write to the same option, and the retry sees the new figures.
 * Vendor isolation: callers pass a seller resolved from a verified membership or a platform route, and every product,
 * order and arrival is found inside that seller's scope.
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { GREENFARM_VENDOR_ID, vendorData } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import StockArrival from '../models/StockArrival.js';
import { lockApprovedVendor } from '../models/Vendor.js';
import { optionName, optionsOf, type ProductOption, type SoldProduct } from '../models/productOptions.js';
import { dayEnd, expectedText, isOverdue, preorderOf, stillWaiting, type Preorder } from '../models/preorderOptions.js';
import { inBackground } from './background.js';
import { notifyAdmin, notifyOrder, notifyVendor } from './notifications.js';
import { saveSummary, setStatus, transaction } from './orders.js';
import { safeMessage } from './securityLog.js';
import { checkDates, latestExpected } from './preorders.js';

const productFields = 'name unit price originalPrice discount stock variants vendorId';
/** How long a request waits for orders to be served before the rest goes on in the background. */
const REQUEST_BUDGET_MS = 8_000;

type Found = { product: SoldProduct & { name: string }; option: ProductOption; preorder: Preorder };
/** The option on pre-order inside this seller's products. @throws 404 not this seller's, 409 not on pre-order. */
async function findPreorder(vendorId: Types.ObjectId, productId: Types.ObjectId, variantId: Types.ObjectId, session: ClientSession | null): Promise<Found> {
  const product = await Product.findOne(vendorData(vendorId).where({ _id: productId }, true)).select(productFields).session(session).lean();
  const option = product && optionsOf(product).find((entry) => variantId.equals(entry._id));
  if (!product || !option) throw new HttpError(404, 'Product not found');
  const preorder = preorderOf(option);
  if (!preorder) throw new HttpError(409, `"${option.label}" isn't on pre-order. Change its stock on the product's page instead.`);
  return { product, option, preorder };
}
const thisOption = (variantId: Types.ObjectId, extra: object = {}) => ({ variants: { $elemMatch: { _id: variantId, availability: 'pre-order', ...extra } } });

/** Fulfilment goes on while a seller is paused, but not once GreenFarm suspended the business. */
async function lockSeller(vendorId: Types.ObjectId, session: ClientSession) {
  if (!vendorId.equals(GREENFARM_VENDOR_ID) && !await lockApprovedVendor(vendorId, session)) throw new HttpError(403, 'This business cannot update pre-orders right now');
}

/** The orders waiting for this option's goods, oldest first. */
const waitingFor = (vendorId: Types.ObjectId, variantId: Types.ObjectId, round: Types.ObjectId, line: object = {}) => Order.findOne(vendorData(vendorId).where({
  status: 'Pre-ordered', 'preorder.lines': { $elemMatch: { variant: variantId, round, readyAt: null, ...line } },
}, true)).sort({ createdAt: 1, _id: 1 });

/** Gives the goods that are in to the next waiting order. @returns what happened; "done" when nothing more can be. */
function serveNext(vendorId: Types.ObjectId, productId: Types.ObjectId, variantId: Types.ObjectId) {
  const data = vendorData(vendorId);
  return transaction(async (session): Promise<'confirmed' | 'part' | 'surplus' | 'done'> => {
    const product = await Product.findOne(data.where({ _id: productId, ...thisOption(variantId, { 'preorder.held': { $gt: 0 } }) }, true)).select(productFields).session(session).lean();
    const preorder = product && optionsOf(product).find((entry) => variantId.equals(entry._id))?.preorder;
    if (!preorder) return 'done';
    const order = await waitingFor(vendorId, variantId, preorder.round).session(session);
    if (!order) {
      if (!preorder.releaseSurplus) return 'done';
      const onSale = await Product.findOneAndUpdate(data.where({ _id: productId, ...thisOption(variantId) }, true), {
        $inc: { 'variants.$.stock': preorder.held }, $set: { 'variants.$.availability': 'in-stock', 'variants.$.preorder.held': 0, 'variants.$.preorder.releaseSurplus': false },
      }, { session, returnDocument: 'after' }).select(productFields).lean();
      if (onSale) await saveSummary(onSale, session);
      return 'surplus';
    }
    const line = order.preorder!.lines.find((entry) => entry.variant.equals(variantId))!;
    if (line.quantity > preorder.held) return 'done';
    await Product.updateOne(data.where({ _id: productId, ...thisOption(variantId) }, true), {
      $inc: { 'variants.$.preorder.held': -line.quantity, 'variants.$.preorder.allocated': line.quantity },
      // All shared out: goods a later cancel gives back don't put the option on sale by themselves.
      ...(line.quantity === preorder.held && { $set: { 'variants.$.preorder.releaseSurplus': false } }),
    }, { session });
    const now = new Date();
    line.readyAt = now;
    const ready = order.preorder!.lines.every((entry) => entry.readyAt);
    if (ready) {
      order.preorder!.readyAt = now;
      setStatus(order, 'Confirmed', 'The goods arrived and were set aside for this order', 'system');
    }
    order.$where = data.where({}, true);
    await order.save({ session });
    // The seller recorded the arrival and sees the result on the page, so only the customer is told.
    if (ready) await notifyOrder(order, 'Stock Ready', session, false, {}, { seller: false });
    return ready ? 'confirmed' : 'part';
  });
}

/** Tells the next waiting order about a changed date. @returns false when everyone knows. */
function tellNext(vendorId: Types.ObjectId, productId: Types.ObjectId, variantId: Types.ObjectId) {
  const data = vendorData(vendorId);
  return transaction(async (session) => {
    const product = await Product.findOne(data.where({ _id: productId, ...thisOption(variantId) }, true)).select(productFields).session(session).lean();
    const option = product && optionsOf(product).find((entry) => variantId.equals(entry._id));
    const preorder = option?.preorder;
    if (!preorder) return false;
    const order = await waitingFor(vendorId, variantId, preorder.round, { revision: { $ne: preorder.revision } }).session(session);
    if (!order) return false;
    const line = order.preorder!.lines.find((entry) => entry.variant.equals(variantId))!;
    const was = expectedText(order.preorder!.expectedFrom, order.preorder!.expectedTo);
    Object.assign(line, { expectedFrom: preorder.expectedFrom, expectedTo: preorder.expectedTo ?? undefined, revision: preorder.revision });
    const latest = latestExpected(order.preorder!.lines);
    order.preorder!.expectedFrom = latest.expectedFrom;
    order.set('preorder.expectedTo', latest.expectedTo);
    const reason = preorder.dateReason ?? '';
    order.preorder!.changes.push({ at: new Date(), name: optionName(product!, option!), from: preorder.expectedFrom, to: preorder.expectedTo, reason });
    order.$where = data.where({}, true);
    await order.save({ session });
    const expected = expectedText(latest.expectedFrom, latest.expectedTo);
    // An order that still waits for something later isn't affected; the change is on its page all the same.
    if (expected !== was) await notifyOrder(order, 'New Date', session, false, { expected, ...(reason && { note: reason }) }, { seller: false });
    return true;
  });
}

/**
 * Does whatever is left for one option: tells customers a new date, then shares out goods that are in. Safe to call at
 * any time. With `budget`, stops after that many milliseconds and finishes in the background.
 * @returns how many orders were confirmed and whether goods went on sale, as far as it got.
 */
export async function catchUp(vendorId: Types.ObjectId, productId: Types.ObjectId, variantId: Types.ObjectId, budget = Infinity) {
  const until = Date.now() + budget;
  const result = { confirmed: 0, surplus: false, unfinished: false };
  const later = () => {
    result.unfinished = true;
    void inBackground('Pre-order update', () => catchUp(vendorId, productId, variantId));
    return result;
  };
  while (await tellNext(vendorId, productId, variantId)) if (Date.now() > until) return later();
  for (;;) {
    const step = await serveNext(vendorId, productId, variantId);
    if (step === 'confirmed') result.confirmed += 1;
    if (step === 'surplus') result.surplus = true;
    if (step === 'done' || step === 'surplus') return result;
    if (Date.now() > until) return later();
  }
}

export interface PreorderTarget { vendorId: Types.ObjectId; productId: Types.ObjectId; variantId: Types.ObjectId }
/** Who made the change, and the log entry to write with it, in the same transaction. */
export interface PreorderChange { actor: string; log: (reason: string, product: { _id: Types.ObjectId; name: string }, session: ClientSession) => Promise<unknown> }

/**
 * Records goods that came and serves the customers waiting for them.
 * @param requestKey the page's ID for this delivery: sent again, nothing is counted twice.
 * @throws 404/409 from findPreorder; 422 when the key was used for another delivery.
 * Writes: StockArrival, the option's counters, the log, then one order at a time.
 */
export async function recordArrival({ vendorId, productId, variantId }: PreorderTarget, quantity: number, requestKey: string, change: PreorderChange) {
  const repeated = async () => {
    const earlier = await StockArrival.findOne({ vendorId, requestKey }).lean();
    if (earlier && !(earlier.productId.equals(productId) && earlier.variantId.equals(variantId) && earlier.quantity === quantity))
      throw new HttpError(422, 'This delivery was already recorded with different details. Reload the page and try again.');
    return !!earlier;
  };
  if (!await repeated()) {
    await transaction(async (session) => {
      await lockSeller(vendorId, session);
      const { product, option, preorder } = await findPreorder(vendorId, productId, variantId, session);
      await StockArrival.create([{ vendorId, productId, variantId, round: preorder.round, quantity, actor: change.actor, requestKey }], { session });
      await Product.updateOne(vendorData(vendorId).where({ _id: productId, ...thisOption(variantId) }, true),
        { $inc: { 'variants.$.preorder.held': quantity }, $set: { 'variants.$.preorder.releaseSurplus': true } }, { session });
      await change.log(`${option.label}: ${quantity} arrived`, product, session);
    }).catch(async (error: unknown) => {
      // Two sends at once: the other one wrote the record.
      if ((error as { code?: number }).code !== 11000 || !await repeated()) throw error;
    });
  }
  return catchUp(vendorId, productId, variantId, REQUEST_BUDGET_MS);
}

/**
 * Changes when the goods are expected and tells every waiting customer, with the reason and a way to cancel. Their
 * price doesn't change. A closing date after the new date is brought forward to it.
 * @throws 400 for an impossible date or none changed; 404/409 from findPreorder.
 */
export async function changeExpectedDate({ vendorId, productId, variantId }: PreorderTarget, dates: { expectedFrom: Date; expectedTo: Date | null }, reason: string, change: PreorderChange) {
  const waiting = await transaction(async (session) => {
    await lockSeller(vendorId, session);
    const { product, option, preorder } = await findPreorder(vendorId, productId, variantId, session);
    const next = expectedText(dates.expectedFrom, dates.expectedTo);
    if (next === expectedText(preorder.expectedFrom, preorder.expectedTo)) throw new HttpError(400, 'That is already the expected date');
    const closesAt = preorder.closesAt > dayEnd(dates.expectedFrom) ? dayEnd(dates.expectedFrom) : preorder.closesAt;
    // Pre-orders may have closed long ago; only the new expected date has to be possible.
    checkDates({ ...dates, closesAt: dayEnd(dates.expectedFrom) });
    await Product.updateOne(vendorData(vendorId).where({ _id: productId, ...thisOption(variantId) }, true), {
      $set: { 'variants.$.preorder.expectedFrom': dates.expectedFrom, 'variants.$.preorder.closesAt': closesAt, 'variants.$.preorder.dateReason': reason, ...(dates.expectedTo && { 'variants.$.preorder.expectedTo': dates.expectedTo }) },
      ...(!dates.expectedTo && { $unset: { 'variants.$.preorder.expectedTo': 1 } }),
      $inc: { 'variants.$.preorder.revision': 1 },
    }, { session });
    await change.log(`${option.label}: now expected ${next}. ${reason}`.slice(0, 500), product, session);
    return stillWaiting(preorder);
  });
  await catchUp(vendorId, productId, variantId, REQUEST_BUDGET_MS);
  return waiting;
}

/**
 * The regular check (server.ts every 15 minutes, serverless.ts after a request): finishes anything that was interrupted,
 * and tells the seller and GreenFarm once about each date that passed while customers wait. It cancels nothing.
 * Nothing a customer sees depends on it: whether a pre-order is open is worked out from its dates.
 * An option that fails (a damaged order) is logged and skipped, so the others are still served.
 * @returns how many late dates were reported.
 */
export async function sweepPreorders(now = new Date()) {
  let reported = 0;
  const products = await Product.find({ 'variants.availability': 'pre-order' }).select(productFields).limit(500).lean();
  for (const product of products) {
    const vendorId = product.vendorId ?? GREENFARM_VENDOR_ID;
    for (const option of optionsOf(product)) {
      const preorder = preorderOf(option);
      if (!preorder || !stillWaiting(preorder)) continue;
      const variantId = new mongoose.Types.ObjectId(String(option._id));
      await catchUp(vendorId, product._id, variantId).catch((error: unknown) =>
        console.error(`Unable to update the pre-orders for ${product._id}:`, safeMessage(error)));
      if (!isOverdue(preorder, now) || preorder.overdueRevision === preorder.revision) continue;
      const told = await transaction(async (session) => {
        // Claimed first, so two instances sweeping at once send one notice.
        const { modifiedCount } = await Product.updateOne(vendorData(vendorId).where({ _id: product._id, ...thisOption(variantId, { 'preorder.revision': preorder.revision, 'preorder.overdueRevision': { $ne: preorder.revision } }) }, true),
          { $set: { 'variants.$.preorder.overdueRevision': preorder.revision } }, { session, timestamps: false });
        if (!modifiedCount) return false;
        const name = optionName(product, option);
        const late = `${name} was expected ${expectedText(preorder.expectedFrom, preorder.expectedTo)} and customers are still waiting for ${stillWaiting(preorder)}.`;
        await notifyVendor(vendorId, { type: 'vendor-order', permission: 'orders:read', page: 'preorders', title: 'Pre-order is late', message: `${late} Record what arrived, or give a new date.` }, session);
        await notifyAdmin('systemAlerts', { title: 'Pre-order is late', message: late, link: '/admin/preorders?state=overdue' }, session);
        return true;
      });
      if (told) reported += 1;
    }
  }
  return reported;
}
