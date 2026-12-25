/**
 * What GreenFarm owes each seller, and paying it. Module: finance.
 * Used by controllers/financeController.ts (staff) and sellerEarningsController.ts (the seller's own page).
 *
 * A seller earns the price of their goods less GreenFarm's percentage, as saved on the order. Delivery and tax are never
 * theirs. Nothing is kept as a running balance: it is worked out from the orders each time, so it can't drift.
 *
 * A delivered order's money goes through these states:
 * - waiting: GreenFarm doesn't have it yet (the rider holds the cash, or mobile money isn't confirmed);
 * - holding: GreenFarm has it, and the waiting days after payment aren't over (FinanceSettings.holdDays);
 * - ready: it can be paid to the seller, and the seller agreement promises it within PAYMENT_DAYS;
 * - then it belongs to a payout (Order.payout).
 * Corrections (refunds and mistakes put right, models/SellerAdjustment.ts) are added to what is ready. When they are
 * more than that, nothing is paid until new orders cover them.
 *
 * Counted: an independent seller's delivered, paid orders that have a percentage saved (0 included) or a recorded
 * payment. Orders from before both existed were settled outside this system.
 */
import type { ClientSession, PipelineStage, Types } from 'mongoose';
import Order from '../models/Order.js';
import SellerAdjustment from '../models/SellerAdjustment.js';
import SellerPayout, { type PayoutWay, type SellerPayoutDocument } from '../models/SellerPayout.js';
import SellerPayoutDetails from '../models/SellerPayoutDetails.js';
import Vendor from '../models/Vendor.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { roundMoney } from '../config/pricing.js';
import { PAYMENT_DAYS } from '../config/sellerAgreements.js';
import { HttpError } from '../middleware/errors.js';
import { financeSettings } from './finance.js';

const DAY = 86_400_000;
/** The most one payout covers; the rest is ready for the next one. */
export const MAX_PAYOUT_ORDERS = 300;
const MAX_PAYOUT_CORRECTIONS = 200;
export const MONEY_STATES = ['waiting', 'holding', 'ready'] as const;
export type MoneyState = typeof MONEY_STATES[number];

/** Delivered orders that earn a seller something; for one seller, or for all of them. */
export const earningOrders = (vendorId?: Types.ObjectId) => ({
  status: 'Delivered' as const, isPaid: true, vendorId: vendorId ?? { $nin: [GREENFARM_VENDOR_ID, null] },
  $or: [{ commission: { $type: 'number' as const } }, { payment: { $exists: true } }],
});

/**
 * Adds `state`, `net`, `part` (GreenFarm's) and `readyAt` to orders not paid to their seller yet. The one place that decides them.
 * readyAt, for a ready order: when the waiting days ended, or when the money reached GreenFarm if that was later. A cash
 * hand-in's ID carries the moment it was made.
 */
export const withState = (holdDays: number, now: Date): PipelineStage.AddFields => ({ $addFields: {
  readyAt: { $max: [{ $add: ['$paidAt', holdDays * DAY] }, { $toDate: '$payment.handIn' }, '$payment.check.at'] },
  part: { $ifNull: ['$commission', 0] },
  net: { $round: [{ $subtract: ['$subtotal', { $ifNull: ['$commission', 0] }] }, 2] },
  state: { $switch: { branches: [
    // No payment record: collected at the GreenFarm counter, so the money is already there.
    { case: { $and: [{ $eq: ['$payment.method', 'cash'] }, { $eq: [{ $ifNull: ['$payment.handIn', null] }, null] }] }, then: 'waiting' },
    { case: { $and: [{ $eq: ['$payment.method', 'mobile-money'] }, { $ne: ['$payment.check.state', 'confirmed'] }] }, then: 'waiting' },
    { case: { $gt: ['$paidAt', new Date(now.getTime() - holdDays * DAY)] }, then: 'holding' },
  ], default: 'ready' } },
} });

interface Part { orders: number; amount: number }
export interface SellerBalance {
  waiting: Part; holding: Part; ready: Part; corrections: number; available: number;
  /** The last moment the oldest ready money should be sent; null when there is nothing to send. */
  payBy: Date | null;
  late: boolean;
}
export const emptyBalance = (): SellerBalance => ({ waiting: { orders: 0, amount: 0 }, holding: { orders: 0, amount: 0 }, ready: { orders: 0, amount: 0 }, corrections: 0, available: 0, payBy: null, late: false });

/** What each seller is owed now, by seller ID: one seller, or everyone with something to settle. */
export async function sellerBalances(vendorId?: Types.ObjectId, now = new Date()) {
  const { holdDays } = await financeSettings();
  const [orders, corrections] = await Promise.all([
    Order.aggregate<{ _id: { vendor: Types.ObjectId; state: MoneyState }; orders: number; amount: number; since: Date | null }>([
      { $match: { ...earningOrders(vendorId), payout: null } }, withState(holdDays, now),
      { $group: { _id: { vendor: '$vendorId', state: '$state' }, orders: { $sum: 1 }, amount: { $sum: '$net' }, since: { $min: '$readyAt' } } },
    ]),
    SellerAdjustment.aggregate<{ _id: Types.ObjectId; amount: number }>([
      { $match: { payout: null, ...(vendorId && { vendorId }) } }, { $group: { _id: '$vendorId', amount: { $sum: '$amount' } } },
    ]),
  ]);
  const balances = new Map<string, SellerBalance>();
  const of = (id: Types.ObjectId) => {
    const key = String(id);
    if (!balances.has(key)) balances.set(key, emptyBalance());
    return balances.get(key)!;
  };
  for (const row of orders) of(row._id.vendor)[row._id.state] = { orders: row.orders, amount: roundMoney(row.amount) };
  for (const row of corrections) of(row._id).corrections = roundMoney(row.amount);
  for (const balance of balances.values()) balance.available = roundMoney(balance.ready.amount + balance.corrections);
  for (const { _id, since } of orders) {
    const balance = of(_id.vendor);
    if (_id.state !== 'ready' || !since || balance.available <= 0) continue;
    balance.payBy = new Date(since.getTime() + PAYMENT_DAYS * DAY);
    balance.late = balance.payBy < now;
  }
  return balances;
}
/** All GreenFarm owes sellers now, payments on their way included (the Money overview's total). */
export async function owedToSellers() {
  const [balances, [sending]] = await Promise.all([
    sellerBalances(), SellerPayout.aggregate<{ amount: number }>([{ $match: { open: true } }, { $group: { _id: null, amount: { $sum: '$amount' } } }]),
  ]);
  return roundMoney([...balances.values()].reduce((sum, { waiting, holding, ready, corrections }) => sum + waiting.amount + holding.amount + ready.amount + corrections, sending?.amount ?? 0));
}
export const sellerBalance = async (vendorId: Types.ObjectId) => (await sellerBalances(vendorId)).get(String(vendorId)) ?? emptyBalance();

export interface EarnedOrder { _id: Types.ObjectId; number: string; paidAt: Date; subtotal: number; part: number; net: number; state: MoneyState }
/** One seller's orders not paid to them yet, oldest payment first; `state` narrows them. */
export async function unpaidOrders(vendorId: Types.ObjectId, { state, limit, session = null }: { state?: MoneyState; limit: number; session?: ClientSession | null }) {
  const { holdDays } = await financeSettings(session);
  return Order.aggregate<EarnedOrder>([
    { $match: { ...earningOrders(vendorId), payout: null } }, withState(holdDays, new Date()),
    ...(state ? [{ $match: { state } }] : []), { $sort: { paidAt: 1, _id: 1 } }, { $limit: limit },
    { $project: { number: 1, paidAt: 1, subtotal: 1, part: 1, net: 1, state: 1 } },
  ]).session(session);
}

/** Exactly what a payout started now would cover. The page shows this, and starting one works it out again. */
export async function nextPayout(vendorId: Types.ObjectId, session: ClientSession | null = null) {
  const found = await unpaidOrders(vendorId, { state: 'ready', limit: MAX_PAYOUT_ORDERS + 1, session });
  const orders = found.slice(0, MAX_PAYOUT_ORDERS);
  const corrections = await SellerAdjustment.find({ payout: null, vendorId }).sort({ createdAt: 1 }).limit(MAX_PAYOUT_CORRECTIONS).session(session).lean();
  const amount = roundMoney(orders.reduce((sum, order) => sum + order.net, 0) + corrections.reduce((sum, entry) => sum + entry.amount, 0));
  return { orders, corrections, amount, more: found.length > orders.length };
}

/**
 * Makes paying a seller, correcting their money and buying a boost from earnings wait for each other, by writing the
 * seller's row (lockSellingVendor in models/Vendor.ts writes the same one). The second starts again and sees what the
 * first one did.
 */
export const lockSellerMoney = (vendorId: Types.ObjectId, session: ClientSession) =>
  Vendor.updateOne({ _id: vendorId }, { $inc: { commerceRevision: 1 } }, { session, timestamps: false });

/**
 * Puts a mistake right, in the caller's transaction. `seen` is what the seller's open corrections came to on the staff
 * member's screen, so the same correction sent again is refused instead of counted twice.
 */
export async function addCorrection(vendorId: Types.ObjectId, amount: number, seen: number, note: string, by: string, session: ClientSession) {
  await lockSellerMoney(vendorId, session);
  const [open] = await SellerAdjustment.aggregate<{ amount: number }>([{ $match: { payout: null, vendorId } }, { $group: { _id: null, amount: { $sum: '$amount' } } }]).session(session);
  if (roundMoney(open?.amount ?? 0) !== seen) throw new HttpError(409, "This seller's corrections changed while you were looking. Reload the page and check them before you save again.");
  await SellerAdjustment.create([{ vendorId, kind: 'correction', amount, note, by }], { session });
}

const alreadyOpen = () => new HttpError(409, 'A payment to this seller is already being sent. Finish or cancel it first.');

/**
 * Starts paying a seller, in the caller's transaction: locks exactly what was on screen to a new "sending" payout.
 * `expected` and `detailsAt` are what the staff member saw; either having changed refuses the payout (409).
 * `needsApproval`: started by a staff member, so it waits for approvePayout before money is sent (GF-05).
 */
export async function startPayout(vendorId: Types.ObjectId, expected: number, detailsAt: string, by: string, session: ClientSession, via: PayoutWay = 'hand', needsApproval = false) {
  // First, so a boost can't be bought with this money while it is being paid out.
  await lockSellerMoney(vendorId, session);
  if (!(await financeSettings(session)).payoutsOpen) throw new HttpError(409, "Paying sellers isn't open yet. The Super Admin opens it in the finance settings.");
  const to = await SellerPayoutDetails.findById(vendorId).session(session).lean();
  if (!to) throw new HttpError(409, "This seller hasn't said where to send their money yet");
  if (to.changedAt.toISOString() !== detailsAt) throw new HttpError(409, 'The seller changed where to send their money. Reload the page and check it.');
  if (await SellerPayout.exists({ vendorId, open: true }).session(session)) throw alreadyOpen();
  const { orders, corrections, amount } = await nextPayout(vendorId, session);
  if (amount <= 0) throw new HttpError(409, 'There is nothing to pay this seller yet');
  if (amount !== expected) throw new HttpError(409, 'The amount changed while you were looking. Reload the page and check it.');
  const { method, provider, number, name, branch } = to;
  const [payout] = await SellerPayout.create([{
    vendorId, amount, to: { method, provider, number, name, branch }, status: 'sending', open: true, startedBy: by, via, ...(needsApproval && { waitsForApproval: true }),
    orders: orders.map((order) => ({ order: order._id, number: order.number, sales: order.subtotal, commission: order.part, amount: order.net })),
    corrections: corrections.map((entry) => ({ adjustment: entry._id, note: entry.note, amount: entry.amount })),
  }], { session });
  const locked = await Order.updateMany({ vendorId, status: 'Delivered', _id: { $in: orders.map((order) => order._id) }, payout: null }, { $set: { payout: payout!._id } }, { session });
  const settled = await SellerAdjustment.updateMany({ _id: { $in: corrections.map((entry) => entry._id) }, payout: null }, { $set: { payout: payout!._id } }, { session });
  if (locked.modifiedCount !== orders.length || settled.modifiedCount !== corrections.length) throw new HttpError(409, "This seller's orders changed just now. Reload the page and try again.");
  return payout!;
}

/** Turns the unique indexes' refusal (two staff at the same moment, or a reference used before) into plain words. */
export function rethrowPayoutClash(error: unknown): never {
  const { code, keyPattern } = error as { code?: number; keyPattern?: Record<string, unknown> };
  if (code === 11000) throw keyPattern && 'reference' in keyPattern ? new HttpError(409, 'This reference is already on another payment. Check it and type it again.') : alreadyOpen();
  throw error;
}

/** The payment to finish. Only the one who sends it may: staff can't guess what Paystack did, nor the other way round. */
/** `anyWayWhileWaiting`: a payment still waiting for approval was never sent, so staff may cancel it whoever would send it. */
async function findPayout(id: string, session: ClientSession, via: PayoutWay, anyWayWhileWaiting = false): Promise<SellerPayoutDocument> {
  const payout = await SellerPayout.findById(id).session(session);
  if (!payout) throw new HttpError(404, 'Payment not found');
  if (anyWayWhileWaiting && payout.waitsForApproval) return payout;
  if ((payout.via ?? 'hand') !== via) throw new HttpError(409, via === 'hand' ? 'Paystack is sending this payment. Check it with Paystack instead.' : 'This payment is sent by hand');
  return payout;
}

export const WAITS_FOR_APPROVAL = 'This payment waits for approval by the Super Admin or another finance administrator. Don\'t send the money yet.';
const sameEmail = (one: string, two: string) => one.trim().toLowerCase() === two.trim().toLowerCase();

/**
 * A second person approves a payout a staff member started (GF-05), in the caller's transaction. Never the one who
 * started it. Afterwards it is sent as before: by hand, or the caller asks Paystack. `changed` is false when it was
 * already approved (a second tap).
 */
export async function approvePayout(id: string, by: string, session: ClientSession) {
  const payout = await SellerPayout.findById(id).session(session);
  if (!payout) throw new HttpError(404, 'Payment not found');
  if (!payout.waitsForApproval) {
    if (payout.status === 'sending' && payout.approvedBy) return { payout, changed: false };
    throw new HttpError(409, payout.status === 'sending' ? "This payment doesn't need approval" : payout.status === 'paid' ? 'This payment is already marked as paid' : 'This payment was cancelled');
  }
  if (sameEmail(payout.startedBy, by)) throw new HttpError(403, 'Another administrator has to approve a payment you started', {}, 'Approving own payout');
  payout.set({ waitsForApproval: undefined, approvedBy: by, approvedAt: new Date() });
  await payout.save({ session });
  return { payout, changed: true };
}

/** The money was sent. `changed` is false when it was already marked paid with the same reference (a second tap). */
export async function markPaid(id: string, reference: string, by: string, session: ClientSession, via: PayoutWay = 'hand') {
  const payout = await findPayout(id, session, via);
  if (payout.status === 'paid' && payout.reference === reference) return { payout, changed: false, wasPaid: true };
  if (payout.status !== 'sending') throw new HttpError(409, payout.status === 'paid' ? 'This payment is already marked as paid' : 'This payment was cancelled');
  if (payout.waitsForApproval) throw new HttpError(409, WAITS_FOR_APPROVAL);
  payout.set({ status: 'paid', open: undefined, needsCode: undefined, reference, finishedBy: by, finishedAt: new Date() });
  await payout.save({ session });
  // The seller has their money, so a withdrawal request is answered (services/withdrawals.ts).
  await SellerPayoutDetails.updateOne({ _id: payout.vendorId }, { $unset: { request: 1 } }, { session });
  return { payout, changed: true, wasPaid: false };
}

/**
 * The money wasn't sent: its orders and corrections are ready to be paid again. A withdrawal request stays open.
 * One marked as paid can't be cancelled by staff; only Paystack can say that money it sent came back (`wasPaid`).
 */
export async function cancelPayout(id: string, reason: string, by: string, session: ClientSession, via: PayoutWay = 'hand') {
  const payout = await findPayout(id, session, via, true);
  const wasPaid = payout.status === 'paid';
  if (payout.status === 'cancelled') return { payout, changed: false, wasPaid };
  if (wasPaid && via === 'hand') throw new HttpError(409, "This payment is already marked as paid, so it can't be cancelled. Add a correction instead.");
  payout.set({ status: 'cancelled', open: undefined, needsCode: undefined, waitsForApproval: undefined, cancelReason: reason, finishedBy: by, finishedAt: new Date() });
  await payout.save({ session });
  await Order.updateMany({ vendorId: payout.vendorId, payout: payout._id }, { $set: { payout: null } }, { session });
  await SellerAdjustment.updateMany({ payout: payout._id }, { $set: { payout: null } }, { session });
  return { payout, changed: true, wasPaid };
}
