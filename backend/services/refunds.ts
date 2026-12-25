/**
 * Giving a customer money back after delivery. Module: finance. Used by controllers/financeController.ts.
 * Staff say which items and how many, whether the delivery fee goes back too, and who carries the cost. Every sum is
 * worked out here from the order as it was placed:
 * - goods: the price paid for those items; tax: the same part of the order's tax; the delivery fee at most once;
 * - GreenFarm's percentage on those goods goes back to the seller when the seller carries the cost.
 * Parts are taken from running totals, so refunding an order bit by bit gives back exactly what refunding it at once would.
 * Stock isn't put back: what comes back from a kitchen isn't sold again.
 * A staff member's refund that the seller pays waits for a second person before the seller is charged (security audit
 * GF-05): approveSellerCharge charges it then; declineSellerCharge lets GreenFarm carry it instead.
 */
import type { ClientSession, Types } from 'mongoose';
import Order, { type OrderDocument } from '../models/Order.js';
import Refund, { type RefundFields } from '../models/Refund.js';
import SellerAdjustment from '../models/SellerAdjustment.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import { lockSellerMoney } from './sellerEarnings.js';

const pesewas = (value: number) => Math.round(value * 100);
export interface RefundPick { line: number; quantity: number }
export type RefundBearer = 'seller' | 'greenfarm';
type Past = { goods: number; items: Pick<RefundFields['items'][number], 'line' | 'quantity'>[] };
interface Priced {
  items: { name: string; unit: string; price: number; quantity: number; commission?: number | null | undefined }[];
  subtotal: number; tax: number; deliveryFee: number; refundedDelivery?: boolean | null | undefined;
}

/** What can still be given back for each line of an order. */
export function refundable(order: Priced, past: Past[]) {
  const returned = new Map<number, number>();
  for (const refund of past) for (const item of refund.items) returned.set(item.line, (returned.get(item.line) ?? 0) + item.quantity);
  return order.items.map((item, line) => ({ line, name: item.name, unit: item.unit, price: item.price, quantity: item.quantity, left: item.quantity - (returned.get(line) ?? 0) }));
}

/** The sums for one refund, in cedis. @throws 400 for items that aren't there or more than is left. */
export function refundSums(order: Priced, past: Past[], picks: RefundPick[], withDelivery: boolean, paidBy: RefundBearer) {
  const lines = refundable(order, past);
  let goods = 0, commission = 0;
  const items = picks.map(({ line, quantity }) => {
    const found = lines[line], item = order.items[line];
    if (!found || !item || !Number.isInteger(quantity) || quantity < 1) throw new HttpError(400, 'Choose the items to refund');
    if (quantity > found.left) throw new HttpError(400, found.left ? `Only ${found.left} of ${found.name} can still be refunded` : `${found.name} was already refunded`);
    const amount = pesewas(item.price) * quantity;
    const before = item.quantity - found.left;
    const part = (count: number) => Math.round(pesewas(item.commission ?? 0) * count / item.quantity);
    const back = paidBy === 'seller' ? part(before + quantity) - part(before) : 0;
    goods += amount; commission += back;
    return { line, name: item.name, unit: item.unit, quantity, amount: amount / 100, commission: back / 100 };
  });
  if (withDelivery && (order.refundedDelivery || !order.deliveryFee)) throw new HttpError(400, order.deliveryFee ? 'The delivery fee was already refunded' : 'This order had no delivery fee');
  const earlier = past.reduce((sum, refund) => sum + pesewas(refund.goods), 0), subtotal = pesewas(order.subtotal);
  const taxOn = (amount: number) => (subtotal ? Math.round(pesewas(order.tax) * amount / subtotal) : 0);
  const tax = taxOn(earlier + goods) - taxOn(earlier);
  const deliveryFee = withDelivery ? pesewas(order.deliveryFee) : 0;
  const total = goods + tax + deliveryFee;
  if (!total) throw new HttpError(400, 'Choose what to refund');
  return { items, goods: goods / 100, tax: tax / 100, deliveryFee: deliveryFee / 100, total: total / 100, commission: commission / 100 };
}

/** Why an order can't be refunded, or null. Only money GreenFarm really has can go back. */
export function refundProblem(order: { status?: string | null; isPaid?: boolean | null; payment?: { method: string; check?: { state: string } | null | undefined } | null | undefined }) {
  if (order.status !== 'Delivered' || !order.isPaid) return 'Only a delivered and paid order can be refunded. An order that is not delivered yet can be cancelled instead.';
  if (order.payment?.method === 'mobile-money' && order.payment.check?.state !== 'confirmed') return "Check this order's mobile money payment first, under Rider Payments.";
  return null;
}

/** GreenFarm's own order (its refunds are always its own cost). */
export const isOwnOrder = (order: Pick<OrderDocument, 'vendorId'>) => !order.vendorId || order.vendorId.equals(GREENFARM_VENDOR_ID);

export interface RefundInput {
  picks: RefundPick[]; withDelivery: boolean; paidBy: RefundBearer; method: 'cash' | 'mobile-money'; reference: string; reason: string;
  /** The total staff saw; a different one stops the refund. */
  expected: number;
  /** What the order had already given back when staff opened it. The same refund sent again no longer matches it. */
  refunded: number;
}
/**
 * Records one refund in the caller's transaction, and takes the seller's part from their next payment. With
 * `needsApproval` (a staff member's refund) the seller's part waits for approveSellerCharge instead: `fromSeller` is
 * then 0 and `waiting` says how much waits.
 * Saving the order each time makes two refunds of one order at the same moment wait for each other.
 */
export async function refundOrder(orderId: string, input: RefundInput, by: string, session: ClientSession, needsApproval = false) {
  const order = await Order.findById(orderId).session(session);
  if (!order) throw new HttpError(404, 'Order not found');
  const problem = refundProblem(order);
  if (problem) throw new HttpError(409, problem);
  const before = order.refunded ?? 0;
  if (before !== input.refunded) throw new HttpError(409, `GH₵${before.toFixed(2)} was already given back on this order. Close this and open it again before you record more.`);
  const past = await Refund.find({ order: order._id }).select('items goods').session(session).lean();
  const paidBy = isOwnOrder(order) ? 'greenfarm' : input.paidBy;
  const sums = refundSums(order, past, input.picks, input.withDelivery, paidBy);
  const vendorId = order.vendorId ?? GREENFARM_VENDOR_ID;
  if (sums.total !== input.expected) throw new HttpError(409, 'The refund changed while you were looking. Close it and open it again.');
  const charge = paidBy === 'seller' ? (pesewas(sums.goods) - pesewas(sums.commission)) / 100 : 0;
  const waits = needsApproval && charge > 0;
  const [refund] = await Refund.create([{
    order: order._id, number: String(order.number), vendorId, ...sums, paidBy, method: input.method, ...(input.reference && { reference: input.reference }),
    reason: input.reason, by, ...(waits && { sellerCharge: { amount: charge, state: 'waiting' } }),
  }], { session });
  order.refunded = (pesewas(order.refunded ?? 0) + pesewas(sums.total)) / 100;
  if (input.withDelivery) order.refundedDelivery = true;
  await order.save({ session });
  if (charge && !waits) await chargeSeller(refund!, charge, by, session);
  return { order, refund: refund!, fromSeller: waits ? 0 : charge, waiting: waits ? charge : 0 };
}

type RefundRecord = Pick<RefundFields, 'vendorId' | 'order' | 'number' | 'items'> & { _id: Types.ObjectId };
/** Takes a refund's cost from the seller's next payment. */
const chargeSeller = (refund: RefundRecord, amount: number, by: string, session: ClientSession) => {
  const items = refund.items.map((item) => `${item.quantity} x ${item.name}`).join(', ');
  return SellerAdjustment.create([{
    vendorId: refund.vendorId, kind: 'refund', amount: -amount, order: refund.order, refund: refund._id, by,
    note: `Refund on order #${refund.number}: ${items}`.slice(0, 300),
  }], { session });
};

const sameEmail = (one: string, two: string) => one.trim().toLowerCase() === two.trim().toLowerCase();
/** The refund whose seller charge waits, for someone other than the one who recorded it. */
async function waitingCharge(refundId: string, by: string, session: ClientSession) {
  const refund = await Refund.findById(refundId).session(session);
  if (!refund) throw new HttpError(404, 'Refund not found');
  if (refund.sellerCharge?.state !== 'waiting') throw new HttpError(409, refund.sellerCharge ? 'This was already decided. Reload the page.' : "This refund doesn't wait for approval");
  if (sameEmail(refund.by, by)) throw new HttpError(403, 'Another administrator has to approve a refund you recorded', {}, 'Approving own refund');
  return refund;
}

/**
 * A second person approves charging the seller for a staff member's refund, in the caller's transaction: it is taken
 * from their next payment, as it would have been at once. Who approved it and when stays on the refund.
 */
export async function approveSellerCharge(refundId: string, by: string, session: ClientSession) {
  const refund = await waitingCharge(refundId, by, session);
  // Waits for a payout of this seller being started at the same moment, as every change to their money does.
  await lockSellerMoney(refund.vendorId, session);
  const amount = refund.sellerCharge!.amount;
  const decided = await Refund.findOneAndUpdate({ _id: refund._id, 'sellerCharge.state': 'waiting' },
    { $set: { 'sellerCharge.state': 'approved', 'sellerCharge.by': by, 'sellerCharge.at': new Date() } }, { session, returnDocument: 'after' });
  if (!decided) throw new HttpError(409, 'This was already decided. Reload the page.');
  await chargeSeller(decided, amount, by, session);
  return decided;
}

/**
 * A second person decides GreenFarm carries a staff member's refund instead of the seller. Nothing is taken from the
 * seller, and GreenFarm keeps no percentage back for them: the refund then reads exactly as if GreenFarm paid from the start.
 */
export async function declineSellerCharge(refundId: string, by: string, session: ClientSession) {
  const refund = await waitingCharge(refundId, by, session);
  const decided = await Refund.findOneAndUpdate({ _id: refund._id, 'sellerCharge.state': 'waiting' }, {
    $set: { 'sellerCharge.state': 'declined', 'sellerCharge.by': by, 'sellerCharge.at': new Date(), paidBy: 'greenfarm', commission: 0, 'items.$[].commission': 0 },
  }, { session, returnDocument: 'after', overwriteImmutable: true });
  if (!decided) throw new HttpError(409, 'This was already decided. Reload the page.');
  return decided;
}

/** The unique index's refusal in plain words: one mobile money transaction pays back one refund. */
export function rethrowRefundReference(error: unknown): never {
  throw (error as { code?: number }).code === 11000 ? new HttpError(409, 'This transaction ID is already on another refund. Check it and type it again.') : error;
}
