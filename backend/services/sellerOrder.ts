/**
 * What a seller's order page shows besides the order itself: the GreenFarm rider, where the order's money is, and what is
 * left of each item. Module: orders (seller side). Reads only. Used by controllers/vendorOrdersController.ts (detail).
 *
 * Privacy (agreed with the owner, 2026-12-24): a seller sees the rider's first name, so they know who to hand the goods
 * to, and the rider's phone number only while that rider has the order. The customer's phone and address stay hidden.
 */
import type { Types } from 'mongoose';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import SellerPayout from '../models/SellerPayout.js';
import type { vendorData } from '../config/vendorOwnership.js';
import { optionsOf } from '../models/productOptions.js';
import { financeSettings } from './finance.js';
import { earningOrders, withState, type MoneyState } from './sellerEarnings.js';
import type { OrderState } from './sellerEarningsReport.js';

export const firstName = (name?: string | null) => (name ?? '').trim().split(/\s+/)[0] ?? '';

/**
 * The rider who has the order, or who delivered it, and when they collected and delivered it. Null when no rider has it:
 * attempts that were declined, failed or given to someone else are not shown.
 * `mayCall`: the member may change orders, so they are the ones who hand the goods over.
 */
export async function riderOf(orderId: Types.ObjectId, mayCall: boolean) {
  const attempt = await DeliveryAssignment.findOne({ order: orderId, $or: [{ active: true }, { status: 'Delivered' }] })
    .select('deliveryPartner active history.status history.at').lean();
  if (!attempt) return null;
  const rider = await DeliveryPartner.findById(attempt.deliveryPartner).select('fullName phone transportType').lean();
  const at = (status: string) => attempt.history.find((step) => step.status === status)?.at ?? null;
  return {
    active: attempt.active, firstName: firstName(rider?.fullName), transport: rider?.transportType ?? null,
    ...(attempt.active && mayCall && rider?.phone && { phone: rider.phone }),
    pickedUpAt: at('Picked Up'), deliveredAt: at('Delivered'),
  };
}

/**
 * Where this order's money is, by the rules GreenFarm pays by (services/sellerEarnings.ts withState).
 * - state: null before the order is delivered and paid for, and while GreenFarm doesn't pay sellers through the app yet
 *   (`open`), as on the Earnings page. An order already paid to the seller always says so.
 * - at: when the waiting days end (holding), or when the money was sent (paid).
 */
export async function payoutOf(vendorId: Types.ObjectId, orderId: Types.ObjectId) {
  const { holdDays, payoutsOpen: open } = await financeSettings();
  const [found] = await Order.aggregate<{ state: MoneyState; readyAt: Date; payout: Types.ObjectId | null }>([
    { $match: { ...earningOrders(vendorId), _id: orderId } }, withState(holdDays, new Date()), { $project: { state: 1, readyAt: 1, payout: 1 } },
  ]);
  let state: OrderState | null = open && found ? found.state : null, at = state === 'holding' ? found!.readyAt : null;
  if (found?.payout) {
    const payment = await SellerPayout.findById(found.payout).select('status finishedAt').lean();
    const paid = payment?.status === 'paid';
    state = paid ? 'paid' : open ? 'sending' : null;
    at = paid ? payment.finishedAt ?? null : null;
  }
  return { open, holdDays, state, at };
}

/** What is left now of each item the seller still sells, by option ID; an item taken off sale is not in it. `lowBelow`: the seller's low-stock limit. */
export async function stockOf(data: ReturnType<typeof vendorData>, items: readonly { product: Types.ObjectId }[], lowBelow: number) {
  const products = await Product.find(data.where({ _id: { $in: items.map((item) => item.product) }, publicationStatus: { $ne: 'archived' } }, true))
    .select('unit price stock variants').lean();
  return new Map(products.flatMap((product) => optionsOf(product).filter((option) => option.isActive !== false)
    .map((option) => [String(option._id), { left: option.stock, lowBelow, ...(option.availability && { availability: option.availability }) }] as const)));
}
