/**
 * Seller performance for the admin's seller page (Phase 14). Module: platform administration.
 * Figures for one independent seller, from its own orders, listings, reviews and shopper reports:
 * - orders: all time, last 30 days, open now, and the count at each status;
 * - sales: gross sales (order totals; cancelled orders and pre-orders still waiting left out) all time and in the last 30 days, and the average
 *   order value;
 * - fulfilment: of the orders that finished (delivered or cancelled), the delivered and cancellation rates, how many
 *   the seller cancelled itself, and the average time from order to the seller's confirmation;
 * - catalogue: live listings, reviews and the average rating (the public figures from services/publicVendors.ts),
 *   and listings with open shopper reports;
 * - customers: distinct shoppers who ordered.
 * Read-only. The caller (controllers/platformDashboardController.ts) checks vendors:read and records the viewing in
 * the seller's activity log. Months and windows use UTC, which is Ghana's time all year.
 */
import type { Types } from 'mongoose';
import Order, { NOT_SALES, ORDER_STATUSES, type OrderStatus } from '../models/Order.js';
import ListingReport from '../models/ListingReport.js';
import { catalogueStats } from './publicVendors.js';

const DAY = 86_400_000;
const roundMoney = (value: number) => Math.round(value * 100) / 100;
const OPEN: OrderStatus[] = ['Order Placed', 'Confirmed', 'Packed', 'Assigned', 'Out for Delivery'];

/**
 * Performance figures for one seller.
 * @param vendorId - A validated independent seller ID (never GreenFarm's reserved ID).
 */
export async function vendorPerformance(vendorId: Types.ObjectId) {
  const since = new Date(Date.now() - 30 * DAY);
  const [[result], catalogue, reported] = await Promise.all([
    Order.aggregate<{
      byStatus: { _id: OrderStatus; count: number }[];
      sales: { total: number; orders: number }[];
      recent: { total: number; orders: number; all: number }[];
      confirm: { ms: number; count: number }[];
      sellerCancelled: { count: number }[];
      customers: { count: number }[];
    }>([
      { $match: { vendorId } },
      { $facet: {
        byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
        sales: [{ $match: { status: { $nin: NOT_SALES } } }, { $group: { _id: null, total: { $sum: '$total' }, orders: { $sum: 1 } } }],
        recent: [{ $match: { createdAt: { $gte: since } } }, { $group: {
          _id: null, all: { $sum: 1 },
          orders: { $sum: { $cond: [{ $in: ['$status', NOT_SALES] }, 0, 1] } },
          total: { $sum: { $cond: [{ $in: ['$status', NOT_SALES] }, 0, '$total'] } },
        } }],
        confirm: [
          // A pre-order is confirmed when its goods come, weeks later: that isn't how quickly the seller answers.
          { $match: { preorder: { $exists: false } } },
          { $addFields: { confirmedAt: { $first: { $filter: { input: '$statusHistory', as: 'entry', cond: { $eq: ['$$entry.status', 'Confirmed'] } } } } } },
          { $match: { 'confirmedAt.timestamp': { $type: 'date' } } },
          { $group: { _id: null, ms: { $sum: { $subtract: ['$confirmedAt.timestamp', '$createdAt'] } }, count: { $sum: 1 } } },
        ],
        sellerCancelled: [{ $match: { status: 'Cancelled', $or: [{ cancelCode: 'seller' }, { cancelReason: 'Cancelled by vendor' }] } }, { $count: 'count' }],
        customers: [{ $group: { _id: '$user' } }, { $count: 'count' }],
      } },
    ]),
    catalogueStats(vendorId),
    ListingReport.distinct('productId', { vendorId, status: 'open' }).then((ids) => ids.length),
  ]);

  const byStatus = Object.fromEntries(ORDER_STATUSES.map((status) => [status, 0])) as Record<OrderStatus, number>;
  for (const row of result?.byStatus ?? []) byStatus[row._id] = row.count;
  const total = Object.values(byStatus).reduce((sum, count) => sum + count, 0);
  const finished = byStatus.Delivered + byStatus.Cancelled;
  const rate = (count: number) => (finished ? Math.round((count / finished) * 1000) / 10 : null);
  const sales = result?.sales[0] ?? { total: 0, orders: 0 };
  const recent = result?.recent[0] ?? { total: 0, orders: 0, all: 0 };
  const confirm = result?.confirm[0];
  return {
    orders: { total, last30Days: recent.all, open: OPEN.reduce((sum, status) => sum + byStatus[status], 0), byStatus },
    sales: {
      grossSales: roundMoney(sales.total), last30Days: roundMoney(recent.total),
      averageOrderValue: sales.orders ? roundMoney(sales.total / sales.orders) : 0,
    },
    fulfilment: {
      finished, deliveredRate: rate(byStatus.Delivered), cancellationRate: rate(byStatus.Cancelled),
      cancelledBySeller: result?.sellerCancelled[0]?.count ?? 0,
      averageConfirmHours: confirm?.count ? Math.round((confirm.ms / confirm.count / 3_600_000) * 10) / 10 : null,
    },
    catalogue: { liveListings: catalogue.productCount, reviewCount: catalogue.reviewCount, rating: Math.round(catalogue.rating * 10) / 10, reportedListings: reported },
    customers: result?.customers[0]?.count ?? 0,
  };
}
