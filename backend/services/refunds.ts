/**
 * Giving a customer money back after delivery. Module: finance. Used by controllers/financeController.ts.
 * Staff say which items and how many, whether the delivery fee goes back too, and who carries the cost. Every sum is
 * worked out here from the order as it was placed:
 * - goods: the price paid for those items; tax: the same part of the order's tax; the delivery fee at most once;
 * - GreenFarm's percentage on those goods goes back to the seller when the seller carries the cost.
 * Parts are taken from running totals, so refunding an order bit by bit gives back exactly what refunding it at once would.
 * Stock isn't put back: what comes back from a kitchen isn't sold again.
 */
import type { ClientSession } from 'mongoose';
import Order, { type OrderDocument } from '../models/Order.js';
import Refund, { type RefundFields } from '../models/Refund.js';
import SellerAdjustment from '../models/SellerAdjustment.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';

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
 * Records one refund in the caller's transaction, and takes the seller's part from their next payment.
 * Saving the order each time makes two refunds of one order at the same moment wait for each other.
 */
export async function refundOrder(orderId: string, input: RefundInput, by: string, session: ClientSession) {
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
  const [refund] = await Refund.create([{
    order: order._id, number: String(order.number), vendorId, ...sums, paidBy, method: input.method, ...(input.reference && { reference: input.reference }),
    reason: input.reason, by,
  }], { session });
  order.refunded = (pesewas(order.refunded ?? 0) + pesewas(sums.total)) / 100;
  if (input.withDelivery) order.refundedDelivery = true;
  await order.save({ session });
  const fromSeller = paidBy === 'seller' ? (pesewas(sums.goods) - pesewas(sums.commission)) / 100 : 0;
  if (fromSeller) await SellerAdjustment.create([{
    vendorId, kind: 'refund', amount: -fromSeller, order: order._id, refund: refund!._id, by,
    note: `Refund on order #${order.number}: ${sums.items.map((item) => `${item.quantity} x ${item.name}`).join(', ')}`.slice(0, 300),
  }], { session });
  return { order, refund: refund!, fromSeller };
}

/** The unique index's refusal in plain words: one mobile money transaction pays back one refund. */
export function rethrowRefundReference(error: unknown): never {
  throw (error as { code?: number }).code === 11000 ? new HttpError(409, 'This transaction ID is already on another refund. Check it and type it again.') : error;
}
