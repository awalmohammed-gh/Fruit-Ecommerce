/**
 * Payment at the door and the cash riders carry. Module: delivery.
 * Used by controllers/deliveryController.ts (a rider completing a delivery), controllers/riderPaymentController.ts (the
 * office: cash, hand-ins, mobile money, completing without the code), orderController.ts and orderEmails.ts.
 * Dependencies: models/Order.ts (`payment`), models/RiderHandIn.ts, models/RiderPaymentSettings.ts.
 *
 * Rules:
 * - The customer pays cash, or mobile money to GreenFarm's own number, after checking the items and before giving the
 *   code. Mobile money is only offered once an administrator has saved that number.
 * - GreenFarm has no payment provider, so a mobile money payment is what the rider typed until the office finds it on
 *   GreenFarm's statement (`check`). One transaction ID can pay for one order only (unique index and a check here).
 * - A short hand-in leaves a shortage (models/RiderShortage.ts) until the rider repays it or GreenFarm lets it go. The
 *   orders still count as handed in, so a seller never waits for a rider's mistake.
 * - Cash is held by the rider until the office counts it (handIn). What a rider holds is always worked out from the
 *   orders, never kept as a running total, so it can't drift. Orders delivered before this existed have no `payment`
 *   and count for nobody.
 */
import type { ClientSession, Types } from 'mongoose';
import Order, { PAYMENT_WAYS, type OrderDocument, type PaymentWay } from '../models/Order.js';
import RiderHandIn from '../models/RiderHandIn.js';
import RiderShortage from '../models/RiderShortage.js';
import RiderPaymentSettings, { DEFAULT_CASH_LIMIT, MOMO_NETWORKS, type MomoNetwork } from '../models/RiderPaymentSettings.js';
import { roundMoney } from '../config/pricing.js';
import * as validate from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import { createNotification } from './notifications.js';
// orderEmails.ts and this module use each other, but only inside functions, so the order they load in doesn't matter.
import { queueOrderEmail } from './orderEmails.js';
import { receiptOf } from './receipts.js';
import { sameText } from '../config/filledIndex.js';

/** GreenFarm's mobile money account as riders and customers see it. */
export interface MobileMoney { network: string; number: string; name: string }
export interface DoorPayment { method: PaymentWay; reference?: string }

/** The cash limit and GreenFarm's mobile money account; null when mobile money isn't offered. */
export async function riderPayments(): Promise<{ cashLimit: number; mobileMoney: MobileMoney | null }> {
  const saved = await RiderPaymentSettings.findById('rider-payments').select('cashLimit momoNetwork momoNumber momoName').lean();
  return {
    cashLimit: saved?.cashLimit ?? DEFAULT_CASH_LIMIT,
    mobileMoney: saved?.momoNumber && saved.momoNetwork
      ? { network: MOMO_NETWORKS[saved.momoNetwork as MomoNetwork], number: saved.momoNumber, name: saved.momoName } : null,
  };
}

/**
 * Reads how the customer paid from a request body: { itemsChecked: true, payment: { method, reference } }.
 * @throws 400 when the items weren't checked, no payment was chosen, or the transaction ID is missing or malformed.
 */
export async function readDoorPayment(body: unknown): Promise<DoorPayment> {
  validate.bodyObject(body);
  // A page opened before payments were recorded sends neither.
  if (body.payment === undefined) throw new HttpError(400, 'Refresh this page, then record how the customer paid');
  if (body.itemsChecked !== true) throw new HttpError(400, 'Let the customer check the items first, then tick the box');
  validate.bodyObject(body.payment);
  const method = body.payment.method as PaymentWay;
  if (!PAYMENT_WAYS.includes(method)) throw new HttpError(400, 'Choose how the customer paid: cash or mobile money');
  if (method === 'cash') return { method };
  if (!(await riderPayments()).mobileMoney) throw new HttpError(400, 'GreenFarm has no mobile money number yet, so only cash can be taken');
  const reference = validate.text(body.payment, 'reference', { max: 60 }).replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z0-9.-]{6,40}$/.test(reference) || !/\d/.test(reference)) throw new HttpError(400, 'Enter the transaction ID from the mobile money message');
  return { method, reference };
}

const usedReference = () => new HttpError(409, 'This transaction ID was already used for another order. Check the message and type it again.');
/** Turns the unique index's refusal (two orders saved at the same moment) into the same message as the check. */
export function rethrowUsedReference(error: unknown): never {
  const { code, keyPattern } = error as { code?: number; keyPattern?: object };
  throw code === 11000 && keyPattern && 'payment.reference' in keyPattern ? usedReference() : error;
}

/**
 * Writes the payment on the order being delivered and marks it paid. Call inside the transaction, before the order
 * becomes Delivered; `partner` is the rider who carried it, also when staff complete the delivery.
 */
export async function recordPayment(order: OrderDocument, paid: DoorPayment, partner: Types.ObjectId, session: ClientSession,
  withoutCode?: { reason: string; by: string }) {
  if (paid.reference && await Order.exists({ 'payment.reference': sameText(paid.reference), _id: { $ne: order._id } }).session(session)) throw usedReference();
  const at = new Date();
  order.set('payment', {
    method: paid.method, amount: roundMoney(order.total), at, partner, itemsChecked: true,
    ...(paid.reference && { reference: paid.reference, check: { state: 'pending' } }), ...(withoutCode && { withoutCode }),
  });
  order.isPaid = true;
  order.paidAt = at;
}

/**
 * Tells the customer what happened to their money, so a wrong record doesn't go unnoticed. `event`:
 * recorded: the order was just delivered and paid (the email goes with the delivery, notifyOrder);
 * confirmed: the office found the mobile money; cash: it was cash after all; reopened: a confirmed payment is checked again.
 * Once there is a receipt the notice opens it, and confirmed and cash also email it.
 * `trip`: one payment for several sellers' parts of one checkout (services/trips.ts): the notice gives the whole amount
 * and the checkout's number, once, instead of one notice per part.
 */
export async function notifyPayment(order: OrderDocument, session: ClientSession, event: 'recorded' | 'confirmed' | 'cash' | 'reopened' = 'recorded',
  trip?: { amount: number; number: string }) {
  const { payment } = order;
  if (!payment) return;
  const number = trip?.number ?? order.number;
  const amount = `GH₵${(trip?.amount ?? payment.amount).toFixed(2)}`;
  const checking = 'You get your receipt when it is confirmed.';
  const [title, message] = event === 'confirmed' ? ['Payment confirmed', `We received your mobile money payment of ${amount} for order #${number}. Open your receipt.`]
    : event === 'cash' ? ['Payment recorded as cash', `Your payment of ${amount} for order #${number} is now recorded as cash. Open your receipt, and contact GreenFarm if this is wrong.`]
    : event === 'reopened' ? ['Checking your payment again', `We are checking your mobile money payment of ${amount} for order #${number} again. ${checking}`]
    : payment.method === 'cash' ? ['Payment received', `We received your cash payment of ${amount} for order #${number}. Open your receipt.`]
    : ['Payment recorded', `We are checking your mobile money payment of ${amount} for order #${number} (transaction ID ${payment.reference}). ${checking}`];
  await createNotification({
    audience: 'individual', recipient: String(order.user), recipientAccount: 'customer', type: 'payment', title, message,
    link: `/my-orders/${order._id}${receiptOf(order) ? '/receipt' : ''}`,
  }, session);
  if (event === 'confirmed') queueOrderEmail(order, 'Payment Confirmed', session);
  if (event === 'cash') queueOrderEmail(order, 'Payment Corrected', session);
}

/** Delivered cash orders whose money the office hasn't counted yet. Named this way so the partial index serves it. */
const HELD = { 'payment.method': 'cash', 'payment.handIn': null } as const;
export interface HeldCash { amount: number; orders: number; since: Date }

/** At the Super Admin's cash limit: holding some cash, and at least as much as the limit. */
export const atCashLimit = (held: number, limit: number) => held > 0 && held >= limit;

/** Whether this rider holds as much cash as a rider may (security audit GF-07): a new order then needs a written reason. */
export async function riderAtCashLimit(partnerId: Types.ObjectId) {
  const [held, { cashLimit }] = await Promise.all([cashHeld([partnerId]), riderPayments()]);
  return atCashLimit(held.get(String(partnerId))?.amount ?? 0, cashLimit);
}

/** The cash each rider still holds, by rider ID. No IDs: every rider holding some. */
export async function cashHeld(partnerIds?: unknown[]) {
  const rows = await Order.aggregate<{ _id: Types.ObjectId; amount: number; orders: number; since: Date }>([
    { $match: { ...HELD, ...(partnerIds && { 'payment.partner': { $in: partnerIds } }) } },
    { $group: { _id: '$payment.partner', amount: { $sum: '$payment.amount' }, orders: { $sum: 1 }, since: { $min: '$payment.at' } } },
  ]);
  return new Map(rows.map(({ _id, amount, orders, since }): [string, HeldCash] => [String(_id), { amount: roundMoney(amount), orders, since }]));
}

/** One rider's delivered cash orders still to hand in, oldest first. */
export const heldOrders = (partner: Types.ObjectId, limit: number) =>
  Order.find({ ...HELD, 'payment.partner': partner }).sort({ 'payment.at': 1 }).limit(limit).select('number payment.amount payment.at').lean();

/**
 * Records cash the office has counted for exactly the orders that were on screen, in the caller's transaction. An order
 * the rider delivered meanwhile stays held, and cash already handed in can't be handed in again.
 * @throws 400 a difference without a reason; 409 when one of the orders is no longer held by this rider.
 */
export async function handIn(partner: Types.ObjectId, orderIds: string[], counted: number, reason: string, by: string, session: ClientSession) {
  const mine = { ...HELD, _id: { $in: orderIds }, 'payment.partner': partner };
  const changed = () => new HttpError(409, "This rider's cash changed while you were counting. Reload the page and check the total.");
  const orders = await Order.find(mine).select('number payment.amount').session(session).lean();
  if (orders.length !== orderIds.length) throw changed();
  const expected = roundMoney(orders.reduce((sum, order) => sum + order.payment!.amount, 0));
  const difference = roundMoney(counted - expected);
  if (difference && !reason) throw new HttpError(400, `Say why the cash is ${difference < 0 ? 'short' : 'over'}`);
  const [record] = await RiderHandIn.create([{
    partner, orders: orders.map((order) => ({ order: order._id, number: order.number, amount: order.payment!.amount })),
    expected, counted, difference, reason: difference ? reason : '', by,
  }], { session });
  if (difference < 0) await RiderShortage.create([{ partner, handIn: record!._id, amount: -difference, left: -difference, reason }], { session });
  const done = await Order.updateMany(mine, { $set: { 'payment.handIn': record!._id } }, { session });
  if (done.modifiedCount !== orders.length) throw changed();
  return record!;
}

/** Cash each rider's short hand-ins still leave missing, by rider ID. No IDs: every rider with some. */
export async function shortagesLeft(partnerIds?: unknown[]) {
  const rows = await RiderShortage.aggregate<{ _id: Types.ObjectId; left: number }>([
    { $match: { left: { $gt: 0 }, ...(partnerIds && { partner: { $in: partnerIds } }) } }, { $group: { _id: '$partner', left: { $sum: '$left' } } },
  ]);
  return new Map(rows.map((row): [string, number] => [String(row._id), roundMoney(row.left)]));
}

/**
 * Brings a shortage down: the rider repaid some of it, or GreenFarm lets some of it go. Two staff saving at once: the
 * second is refused by the record's version and sees what is left. `seen` is what was missing on the staff member's
 * screen, so the same repayment sent again is refused instead of counted twice.
 */
export async function settleShortage(id: string, kind: 'repaid' | 'let-go', amount: number, seen: number, note: string, by: string, session: ClientSession) {
  const shortage = await RiderShortage.findById(id).session(session);
  if (!shortage) throw new HttpError(404, 'Shortage not found');
  if (!shortage.left) throw new HttpError(409, 'This shortage is already settled');
  if (shortage.left !== seen) throw new HttpError(409, `GH₵${shortage.left.toFixed(2)} is missing now. Close this and check the list before you save again.`);
  if (amount <= 0 || amount > shortage.left) throw new HttpError(400, `Enter an amount up to GH₵${shortage.left.toFixed(2)}`);
  shortage.left = roundMoney(shortage.left - amount);
  shortage.entries.push({ kind, amount, note, by, at: new Date() });
  await shortage.save({ session });
  return shortage;
}
