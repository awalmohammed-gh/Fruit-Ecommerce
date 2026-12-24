/**
 * What a seller's Earnings page shows about the past: money over time, every order with where its money is, and the
 * payments made. Module: finance. Used by controllers/sellerEarningsController.ts. Reads only.
 *
 * The rules are not here: which orders earn something, and whether their money is waiting, held or ready, come from
 * services/sellerEarnings.ts, so this page can never disagree with what GreenFarm pays. Every query starts with the
 * seller's own ID and uses the indexes the orders already have.
 */
import type { Types } from 'mongoose';
import Order from '../models/Order.js';
import SellerPayout from '../models/SellerPayout.js';
import { roundMoney } from '../config/pricing.js';
import { financeSettings } from './finance.js';
import type { splitPeriod } from './income.js';
import { earningOrders, MONEY_STATES, withState, type MoneyState } from './sellerEarnings.js';

/** Where an order's money is: not in a payment yet (MONEY_STATES), in the payment being sent now, or paid. */
export const ORDER_STATES = [...MONEY_STATES, 'sending', 'paid'] as const;
export type OrderState = typeof ORDER_STATES[number];

interface Sums { orders: number; sales: number; commission: number }
const shares = ({ orders, sales, commission }: Sums) => ({ orders, sales: roundMoney(sales), commission: roundMoney(commission), earned: roundMoney(sales - commission) });
const sums = { orders: { $sum: 1 }, sales: { $sum: '$subtotal' }, commission: { $sum: { $ifNull: ['$commission', 0] } } };

/** What the seller sold and earned, column by column, on the day the customer paid. The columns add up to `totals`. */
export async function earningsOver(vendorId: Types.ObjectId, { since, until, unit, boundaries }: ReturnType<typeof splitPeriod>) {
  const rows = await Order.aggregate<Sums & { _id: Date }>([
    { $match: { ...earningOrders(vendorId), paidAt: { $gte: since, $lt: until } } },
    { $bucket: { groupBy: '$paidAt', boundaries: [...boundaries], output: sums } },
  ]);
  const found = new Map(rows.map((row) => [row._id.getTime(), row]));
  const none = { orders: 0, sales: 0, commission: 0 };
  return {
    unit,
    totals: shares(rows.reduce<Sums>((sum, row) => ({ orders: sum.orders + row.orders, sales: sum.sales + row.sales, commission: sum.commission + row.commission }), none)),
    columns: boundaries.slice(0, -1).map((start, index) => ({ start, end: boundaries[index + 1]!, ...shares(found.get(start.getTime()) ?? none) })),
  };
}

interface EarningsOrder { _id: Types.ObjectId; number: string; at: Date; sales: number; commission: number; receive: number; method: 'cash' | 'mobile-money' | null; state: OrderState }
/** One page of the seller's orders, the newest payment first, and how many there are. `since` and `state` narrow them. */
export async function ordersOf(vendorId: Types.ObjectId, { since, state, page, size }: { since: Date | null; state: OrderState | null; page: number; size: number }) {
  const [{ holdDays }, open] = await Promise.all([financeSettings(), SellerPayout.findOne({ vendorId, open: true }).select('_id').lean()]);
  const inPayment = !state ? {} : state === 'sending' ? { payout: open?._id ?? { $in: [] } } : state === 'paid' ? { payout: { $nin: [null, open?._id ?? null] } } : { payout: null };
  const [found] = await Order.aggregate<{ rows: EarningsOrder[]; count: { total: number }[] }>([
    { $match: { ...earningOrders(vendorId), ...(since && { paidAt: { $gte: since } }), ...inPayment } },
    withState(holdDays, new Date()),
    // withState knows orders not in a payment; one that is in a payment is being sent or paid.
    { $set: { state: { $cond: [{ $eq: [{ $ifNull: ['$payout', null] }, null] }, '$state', { $cond: [{ $eq: ['$payout', open?._id ?? null] }, 'sending', 'paid'] }] } } },
    ...(state && (MONEY_STATES as readonly string[]).includes(state) ? [{ $match: { state: state as MoneyState } }] : []),
    { $facet: {
      rows: [{ $sort: { paidAt: -1, _id: -1 } }, { $skip: (page - 1) * size }, { $limit: size },
        { $project: { number: 1, at: '$paidAt', sales: '$subtotal', commission: '$part', receive: '$net', method: { $ifNull: ['$payment.method', null] }, state: 1 } }],
      count: [{ $count: 'total' }],
    } },
  ]);
  return { orders: found?.rows ?? [], total: found?.count[0]?.total ?? 0 };
}

/** The payments so far: how much was sent and is being sent, and how many were sent and how many failed. */
export async function payoutTotals(vendorId: Types.ObjectId) {
  const rows = await SellerPayout.aggregate<{ _id: 'sending' | 'paid' | 'cancelled'; count: number; amount: number }>([
    { $match: { vendorId } }, { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amount' } } },
  ]);
  const of = (status: string) => rows.find((row) => row._id === status);
  return { paid: roundMoney(of('paid')?.amount ?? 0), sending: roundMoney(of('sending')?.amount ?? 0), paidCount: of('paid')?.count ?? 0, failedCount: of('cancelled')?.count ?? 0 };
}
