/**
 * Platform overview (Phase 14): the marketplace figures at the top of the admin dashboard. Module: platform
 * administration. Read-only: it counts existing records and writes nothing.
 *
 * Blocks, each sent only to an operator whose permissions cover it (the super admin gets all of them):
 * - sellers (vendors:read or vendors:manage): independent sellers registered, live, paused and suspended, and
 *   applications waiting for a decision. GreenFarm's own store is not counted as a seller.
 * - catalogue (catalog:read or catalog:write): live listings (GreenFarm's and live sellers'), listings waiting for
 *   review and listings with open shopper reports.
 * - customers (customers:read or customers:write): shopper accounts, active accounts and new this month.
 * - sales (reports:read): orders, gross marketplace sales (every seller's order totals; cancelled orders and pre-orders still waiting left out),
 *   GreenFarm's own store sales and the commission earned from other sellers. Platform revenue is the two
 *   together. Commission is what orders carry (services/commission.ts); it is 0 until the Super Admin starts it.
 * - orders (orders:read or orders:write): how many orders are at each stage.
 * - delivery (delivery:read or delivery:write): orders waiting for a rider now (and how many of them because an attempt
 *   failed), and orders placed in the period that were delivered or cancelled, the delivered and cancellation rates, the
 *   average time from order to delivery, failed delivery attempts and deliveries under way now.
 * - recent (activity:read): the newest entries of the audit log (services/auditLog.ts).
 * The dashboard's period (the last 7, 30, 90 or 365 days) sets the delivery figures and each block's "trend"
 * (services/overviewTrends.ts); every other figure is as things stand now, or since the start.
 * Months use UTC, which is Ghana's time all year.
 *
 * Phase 16 (query performance): sales are one pass over the { status, createdAt, vendorId, total } index (no order
 * document is read) and customers one pass over the users, instead of several full passes each. See
 * backend/DATABASE_INDEXES.md.
 */
import Vendor, { availableVendorStatus } from '../models/Vendor.js';
import SellerApplication from '../models/SellerApplication.js';
import Product from '../models/Product.js';
import ListingReport from '../models/ListingReport.js';
import Order, { NOT_SALES, ORDER_STATUSES, READY_FOR_DELIVERY, STAGES, type OrderStatus } from '../models/Order.js';
import { customerCounts } from './customerCounts.js';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import { GREENFARM_VENDOR_ID, greenFarmOwnership } from '../config/vendorOwnership.js';
import type { PlatformPermission } from '../config/platformPermissions.js';
import type { AdminProfile } from '../middleware/auth.js';
import { adminLock } from '../middleware/platformAuth.js';
import { auditLog } from './auditLog.js';
import { ruleAt } from './commission.js';
import { commissionOn, financeSettings } from './finance.js';
import CommissionRate, { rateKey } from '../models/CommissionRate.js';
import User from '../models/User.js';
import { growthTrend, salesTrend } from './overviewTrends.js';

const DAY = 86_400_000;
const independent = { $nin: [GREENFARM_VENDOR_ID, null] };
const roundMoney = (value: number) => Math.round(value * 100) / 100;
const monthStart = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

/**
 * True when the operator holds any of the permissions (the super admin holds all). False for everyone while a temporary
 * password or the second sign-in step is still to be done (middleware/platformAuth.ts adminLock).
 */
export function operatorCan(admin: AdminProfile, ...permissions: PlatformPermission[]) {
  if (adminLock(admin)) return false;
  return admin.platformRole === 'super-admin' || permissions.some((permission) => admin.permissions.includes(permission));
}

async function sellers(now: Date, days: number) {
  const isLive = { _id: { $ne: GREENFARM_VENDOR_ID }, ...availableVendorStatus };
  const [counts, live, applications, legacyPending] = await Promise.all([
    Vendor.aggregate<{ _id: { status: string; operational: string | null } ; count: number }>([
      { $match: { _id: { $ne: GREENFARM_VENDOR_ID } } },
      { $group: { _id: { status: '$status', operational: '$operationalStatus' }, count: { $sum: 1 } } },
    ]),
    Vendor.countDocuments(isLive),
    SellerApplication.aggregate<{ _id: string; count: number }>([
      { $match: { status: { $in: ['pending', 'under_review', 'changes_requested'] } } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    // Applications made before the new onboarding wait as pending vendor records.
    Vendor.countDocuments({ _id: { $ne: GREENFARM_VENDOR_ID }, status: 'pending' }),
  ]);
  const total = (match: (row: { status: string; operational: string | null }) => boolean) =>
    counts.filter((row) => match(row._id)).reduce((sum, row) => sum + row.count, 0);
  const applicationCount = (status: string) => applications.find((row) => row._id === status)?.count ?? 0;
  return {
    registered: total(({ status }) => status === 'approved' || status === 'suspended'),
    active: live,
    paused: total(({ status, operational }) => status === 'approved' && operational === 'paused'),
    suspended: total(({ status }) => status === 'suspended'),
    pendingApplications: applicationCount('pending') + applicationCount('under_review') + legacyPending,
    changesRequested: applicationCount('changes_requested'),
    trend: await growthTrend(Vendor, isLive, live, now, days),
  };
}

async function catalogue() {
  const liveSellers = await Vendor.find({ _id: { $ne: GREENFARM_VENDOR_ID }, ...availableVendorStatus }).select('_id').lean();
  const [greenFarm, sellerListings, awaitingReview, reported] = await Promise.all([
    Product.countDocuments({ ...greenFarmOwnership, publicationStatus: { $in: ['published', null] }, moderationStatus: { $in: ['approved', null] } }),
    Product.countDocuments({ vendorId: { $in: liveSellers.map((vendor) => vendor._id) }, publicationStatus: 'published', moderationStatus: 'approved' }),
    Product.countDocuments({ vendorId: independent, publicationStatus: 'published', moderationStatus: 'pending' }),
    ListingReport.distinct('productId', { status: 'open' }).then((ids) => ids.length),
  ]);
  return { live: greenFarm + sellerListings, greenFarm, sellers: sellerListings, awaitingReview, reported };
}

async function customers(now: Date, days: number) {
  const { total, active, joined } = await customerCounts(monthStart(now));
  return { total, active, newThisMonth: joined, trend: await growthTrend(User, {}, total, now, days) };
}

async function sales(now: Date, days: number) {
  // One pass over every order, read from the revenue index alone: each row is one combination of sale or no sale (NOT_SALES),
  // GreenFarm or another seller, and this month or earlier. Every order has a status from ORDER_STATUSES.
  const rows = await Order.aggregate<{ _id: { noSale: boolean; seller: string; thisMonth: boolean }; total: number; orders: number }>([
    { $match: { status: { $in: [...ORDER_STATUSES] } } },
    { $group: {
      _id: {
        noSale: { $in: ['$status', NOT_SALES] },
        seller: { $cond: [{ $eq: [{ $ifNull: ['$vendorId', GREENFARM_VENDOR_ID] }, GREENFARM_VENDOR_ID] }, 'greenFarm', 'sellers'] },
        thisMonth: { $gte: ['$createdAt', monthStart(now)] },
      },
      total: { $sum: '$total' }, orders: { $sum: 1 },
    } },
  ]);
  // Only orders that carry some, from an index of their own, so the pass above stays inside the revenue index.
  const [taken, settings, normal, trend] = await Promise.all([
    Order.aggregate<{ _id: boolean; total: number }>([
      { $match: { commission: { $gt: 0 }, status: { $nin: NOT_SALES } } },
      { $group: { _id: { $gte: ['$createdAt', monthStart(now)] }, total: { $sum: '$commission' } } },
    ]),
    financeSettings(), CommissionRate.findById(rateKey.normal).select('rate sizes next').lean(), salesTrend(now, days),
  ]);
  const commissionIn = (thisMonth: boolean) => taken.filter((row) => row._id || !thisMonth).reduce((sum, row) => sum + row.total, 0);
  const totalOrders = rows.reduce((sum, row) => sum + row.orders, 0);
  const sum = (keep: (row: (typeof rows)[number]) => boolean) => ['greenFarm', 'sellers'].map((seller) => {
    const matching = rows.filter((row) => row._id.seller === seller && !row._id.noSale && keep(row));
    return { _id: seller, total: matching.reduce((total, row) => total + row.total, 0), orders: matching.reduce((total, row) => total + row.orders, 0) };
  });
  const result = { allTime: sum(() => true), thisMonth: sum((row) => row._id.thisMonth) };
  const period = (rows: { _id: string; total: number; orders: number }[], commission: number) => {
    const part = (key: string) => rows.find((row) => row._id === key) ?? { total: 0, orders: 0 };
    const greenFarm = part('greenFarm'), others = part('sellers');
    return {
      grossSales: roundMoney(greenFarm.total + others.total), orders: greenFarm.orders + others.orders,
      greenFarmSales: roundMoney(greenFarm.total), sellerSales: roundMoney(others.total),
      commission: roundMoney(commission), platformRevenue: roundMoney(greenFarm.total + commission),
    };
  };
  return { totalOrders, trend, commissionRate: commissionOn(settings, now) && normal ? ruleAt(normal, now).rate ?? 0 : 0,
    allTime: period(result?.allTime ?? [], commissionIn(false)), thisMonth: period(result?.thisMonth ?? [], commissionIn(true)) };
}

async function orderStages() {
  // Every status is named, so the count reads the revenue index and no order.
  const counts = await Order.aggregate<{ _id: OrderStatus; count: number }>([
    { $match: { status: { $in: [...ORDER_STATUSES] } } }, { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  return { stages: Object.fromEntries(Object.entries(STAGES).map(([stage, statuses]) =>
    [stage, counts.filter((row) => statuses.includes(row._id)).reduce((sum, row) => sum + row.count, 0)])) };
}

async function delivery(now: Date, days: number) {
  const since = new Date(now.getTime() - days * DAY);
  const [[closed], failedAttempts, underWay, waitingOrders] = await Promise.all([
    Order.aggregate<{ delivered: number; cancelled: number; deliveryMs: number; timed: number }>([
      { $match: { status: { $in: ['Delivered', 'Cancelled'] }, createdAt: { $gte: since } } },
      { $addFields: { deliveredAt: { $first: { $filter: { input: '$statusHistory', as: 'entry', cond: { $eq: ['$$entry.status', 'Delivered'] } } } } } },
      { $group: {
        _id: null,
        delivered: { $sum: { $cond: [{ $eq: ['$status', 'Delivered'] }, 1, 0] } },
        cancelled: { $sum: { $cond: [{ $eq: ['$status', 'Cancelled'] }, 1, 0] } },
        // Pre-orders wait for goods for weeks, so they say nothing about how quickly orders are delivered.
        deliveryMs: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'Delivered'] }, '$deliveredAt.timestamp', { $not: ['$preorder'] }] }, { $subtract: ['$deliveredAt.timestamp', '$createdAt'] }, 0] } },
        timed: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'Delivered'] }, '$deliveredAt.timestamp', { $not: ['$preorder'] }] }, 1, 0] } },
      } },
    ]),
    DeliveryAssignment.countDocuments({ status: 'Failed Delivery', updatedAt: { $gte: since } }),
    DeliveryAssignment.countDocuments({ status: { $in: ['Accepted', 'Picked Up', 'On The Way'] } }),
    // The same orders as NEEDS_RIDER in services/staffOrders.ts, which uses operatorCan from here.
    Order.find({ status: { $in: READY_FOR_DELIVERY }, deliveryPartner: null }).select('_id').lean(),
  ]);
  const failedOrders = waitingOrders.length ? await DeliveryAssignment.distinct('order', { order: { $in: waitingOrders.map((order) => order._id) }, status: 'Failed Delivery' }) : [];
  const delivered = closed?.delivered ?? 0, cancelled = closed?.cancelled ?? 0, finished = delivered + cancelled;
  const rate = (count: number) => (finished ? Math.round((count / finished) * 1000) / 10 : null);
  return {
    windowDays: days, finished, delivered, cancelled, deliveredRate: rate(delivered), cancellationRate: rate(cancelled),
    averageDeliveryHours: closed?.timed ? Math.round((closed.deliveryMs / closed.timed / 3_600_000) * 10) / 10 : null,
    failedAttempts, underWay, waiting: waitingOrders.length, failedWaiting: failedOrders.length,
  };
}

/**
 * The overview for one operator: only the blocks their permissions cover; a missing block is left out entirely.
 * @param admin - The signed-in operator (from adminAuth, never from the request body).
 * @param days - The dashboard's period, checked by periodDays.
 */
export async function platformOverview(admin: AdminProfile, days: number) {
  const now = new Date();
  const [sellerBlock, catalogueBlock, customerBlock, salesBlock, orderBlock, deliveryBlock, recent] = await Promise.all([
    operatorCan(admin, 'vendors:read', 'vendors:manage') ? sellers(now, days) : null,
    operatorCan(admin, 'catalog:read', 'catalog:write') ? catalogue() : null,
    operatorCan(admin, 'customers:read', 'customers:write') ? customers(now, days) : null,
    operatorCan(admin, 'reports:read') ? sales(now, days) : null,
    operatorCan(admin, 'orders:read', 'orders:write') ? orderStages() : null,
    operatorCan(admin, 'delivery:read', 'delivery:write') ? delivery(now, days) : null,
    operatorCan(admin, 'activity:read') ? auditLog({}, admin.platformRole === 'super-admin', 8).then((page) => page.entries) : null,
  ]);
  return {
    generatedAt: now,
    ...(sellerBlock && { sellers: sellerBlock }),
    ...(catalogueBlock && { catalogue: catalogueBlock }),
    ...(customerBlock && { customers: customerBlock }),
    ...(salesBlock && { sales: salesBlock }),
    ...(orderBlock && { orders: orderBlock }),
    ...(deliveryBlock && { delivery: deliveryBlock }),
    ...(recent && { recent }),
  };
}
