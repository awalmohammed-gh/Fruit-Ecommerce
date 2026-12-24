/**
 * A rider's finished deliveries: which ones a filter means, and what a period adds up to. Module: delivery.
 * Used by controllers/deliveryController.ts for the Delivery History page. Reads only.
 *
 * Every order counts once for each time this rider had it: delivered, failed, or closed without a visit (declined,
 * given to another rider or cancelled). Days are Ghana days (UTC) and go by when the delivery ended.
 * Money counts for delivered orders only: what the customer paid at the door, and the rider's own part of the fee
 * (Order.riderShare, fixed when the order was placed).
 * Security: only this rider's own deliveries, and only sums; never a customer.
 * Index: { deliveryPartner, status, completedAt }.
 */
import type { Types } from 'mongoose';
import DeliveryAssignment, { DELIVERY_STATUSES, OPEN_DELIVERY_STATUSES, type DeliveryStatus } from '../models/DeliveryAssignment.js';
import Order from '../models/Order.js';
import { roundMoney } from '../config/pricing.js';

const FINISHED: DeliveryStatus[] = DELIVERY_STATUSES.filter((status) => !OPEN_DELIVERY_STATUSES.includes(status));
const CLOSED: DeliveryStatus[] = ['Declined', 'Reassigned', 'Cancelled'];

/** The statuses a filter stands for: nothing (all of them), one finished status, or "Closed". Null: not a filter. */
export function finishedStatuses(filter: string): DeliveryStatus[] | null {
  if (!filter) return FINISHED;
  if (filter === 'Closed') return CLOSED;
  return FINISHED.includes(filter as DeliveryStatus) ? [filter as DeliveryStatus] : null;
}

/** When the deliveries ended: from this moment, up to but not including that one. Empty: always. */
export interface Period { $gte?: Date; $lt?: Date }

/** What the database adds up for one day and one status. */
interface DayRow { _id: { day: string; status: DeliveryStatus }; count: number; earned: number; cash: number; mobileMoney: number }

export async function historyTotals(partner: Types.ObjectId, period: Period) {
  const delivered = { $eq: ['$status', 'Delivered'] };
  const byMobileMoney = { $eq: ['$order.payment.method', 'mobile-money'] };
  const paid = { $and: [delivered, '$order.isPaid'] };
  const sumWhen = (when: object, amount: string) => ({ $sum: { $cond: [when, { $ifNull: [amount, 0] }, 0] } });
  const rows = await DeliveryAssignment.aggregate<DayRow>([
    { $match: { deliveryPartner: partner, status: { $in: FINISHED }, completedAt: Object.keys(period).length ? period : { $ne: null } } },
    { $lookup: { from: Order.collection.name, localField: 'order', foreignField: '_id', as: 'order',
      pipeline: [{ $project: { total: 1, isPaid: 1, riderShare: 1, 'payment.method': 1 } }] } },
    { $set: { order: { $first: '$order' } } },
    { $group: {
      _id: { day: { $dateToString: { date: '$completedAt', format: '%Y-%m-%d' } }, status: '$status' },
      count: { $sum: 1 },
      earned: sumWhen(delivered, '$order.riderShare'),
      cash: sumWhen({ $and: [paid, { $not: [byMobileMoney] }] }, '$order.total'),
      mobileMoney: sumWhen({ $and: [paid, byMobileMoney] }, '$order.total'),
    } },
    { $sort: { '_id.day': -1 } },
  ]);

  const count = (statuses: DeliveryStatus[]) => rows.reduce((sum, row) => sum + (statuses.includes(row._id.status) ? row.count : 0), 0);
  const money = (key: 'earned' | 'cash' | 'mobileMoney') => roundMoney(rows.reduce((sum, row) => sum + row[key], 0));
  return {
    delivered: count(['Delivered']), failed: count(['Failed Delivery']), closed: count(CLOSED),
    earned: money('earned'), cash: money('cash'), mobileMoney: money('mobileMoney'),
    /** The days with a delivered order, newest first. */
    days: rows.filter((row) => row._id.status === 'Delivered').map((row) => ({ date: row._id.day, delivered: row.count, earned: roundMoney(row.earned) })),
  };
}
