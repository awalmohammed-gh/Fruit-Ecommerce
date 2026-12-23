/**
 * The moving figures of the admin dashboard: a period (the last 7, 30, 90 or 365 days) beside the same length of time
 * before it, and the points of each card's small trend line. Module: platform administration. Reads only.
 * Used by services/platformOverview.ts, which also decides who may see which figure.
 *
 * How it counts: the period is cut into SLICES equal pieces, numbered 0 to 11. The period before it gets the numbers
 * -12 to -1, so one pass over the orders gives both totals and every point of the line.
 */
import type User from '../models/User.js';
import Order, { NOT_SALES, ORDER_STATUSES } from '../models/Order.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';

const DAY = 86_400_000;
export const PERIOD_DAYS = [7, 30, 90, 365];
export const SLICES = 12;
const roundMoney = (value: number) => Math.round(value * 100) / 100;

/** Reads ?days. Errors: 400 for any length the dashboard doesn't offer. */
export function periodDays(value: unknown = '30') {
  const days = Number(value);
  if (typeof value !== 'string' || !PERIOD_DAYS.includes(days)) throw new HttpError(400, `Choose ${PERIOD_DAYS.join(', ')} days`);
  return days;
}

/** Which slice a record's createdAt falls in; a record made this very moment belongs to the last one. */
const sliceFrom = (from: Date, days: number) =>
  ({ $min: [SLICES - 1, { $floor: { $divide: [{ $subtract: ['$createdAt', from] }, (days * DAY) / SLICES] } }] });

/** Sales, GreenFarm's revenue and orders placed: this period, the one before, and the line of each. */
export async function salesTrend(now: Date, days: number) {
  const from = new Date(now.getTime() - days * DAY), since = new Date(from.getTime() - days * DAY), slice = sliceFrom(from, days);
  const createdAt = { $gte: since, $lte: now };
  const [orders, commission] = await Promise.all([
    // Answered by the revenue index alone ({ status, createdAt, vendorId, total }), like the all-time figures.
    Order.aggregate<{ _id: { slice: number; sale: boolean; greenFarm: boolean }; total: number; orders: number }>([
      { $match: { status: { $in: [...ORDER_STATUSES] }, createdAt } },
      { $group: {
        _id: { slice, sale: { $not: [{ $in: ['$status', NOT_SALES] }] }, greenFarm: { $eq: [{ $ifNull: ['$vendorId', GREENFARM_VENDOR_ID] }, GREENFARM_VENDOR_ID] } },
        total: { $sum: '$total' }, orders: { $sum: 1 },
      } },
    ]),
    Order.aggregate<{ _id: number; total: number }>([
      { $match: { commission: { $gt: 0 }, status: { $nin: NOT_SALES }, createdAt } },
      { $group: { _id: slice, total: { $sum: '$commission' } } },
    ]),
  ]);
  /** One figure, from the rows it counts: [slice, amount] pairs. */
  const figure = (rows: [number, number][]) => {
    const total = (keep: (slice: number) => boolean) => roundMoney(rows.reduce((sum, [slice, amount]) => sum + (keep(slice) ? amount : 0), 0));
    return { current: total((slice) => slice >= 0), previous: total((slice) => slice < 0), line: Array.from({ length: SLICES }, (_, index) => total((slice) => slice === index)) };
  };
  const sold = orders.filter((row) => row._id.sale);
  return {
    days,
    grossSales: figure(sold.map((row) => [row._id.slice, row.total])),
    platformRevenue: figure([
      ...sold.filter((row) => row._id.greenFarm).map((row): [number, number] => [row._id.slice, row.total]),
      ...commission.map((row): [number, number] => [row._id, row.total]),
    ]),
    // Every order placed, cancelled ones too, like the all-time count beside it.
    orders: figure(orders.map((row) => [row._id.slice, row.orders])),
  };
}

/**
 * How a total grew: how many of the counted records joined in the period, and the total at the end of each slice.
 * @param total how many there are now, counted with the same `filter`.
 */
export async function growthTrend(model: Pick<typeof User, 'aggregate'>, filter: Record<string, unknown>, total: number, now: Date, days: number) {
  const from = new Date(now.getTime() - days * DAY);
  const rows = await model.aggregate<{ _id: number; joined: number }>([
    { $match: { ...filter, createdAt: { $gte: from, $lte: now } } },
    { $group: { _id: sliceFrom(from, days), joined: { $sum: 1 } } },
  ]);
  const joined = rows.reduce((sum, row) => sum + row.joined, 0);
  const line = Array.from({ length: SLICES }, (_, index) => total - joined + rows.reduce((sum, row) => sum + (row._id <= index ? row.joined : 0), 0));
  return { days, joined, line };
}
