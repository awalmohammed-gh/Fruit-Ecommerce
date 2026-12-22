/**
 * Seller dashboard overview (Phase 9).
 *
 * Module: vendor workspace, GET /api/vendors/:vendorSlug/overview (also /badges, /attention and /changes, the live
 * change marks of services/liveChanges.ts).
 * Depends on: middleware/vendorAuth (the route runs vendorAuth(null) first), models Product, Order,
 * VendorActivity, and config/vendorOwnership for the scoped filters.
 * Used by: frontend/src/pages/seller/SellerOverview.tsx through sellerApi.overview.
 *
 * Security and vendor isolation:
 * - The vendor comes only from req.vendorAccess, which vendorAuth resolved from the signed-in user's
 *   active membership. Nothing in the body, query or headers can widen the scope.
 * - Every query is built with data.where(...), so the vendor predicate is the first $match stage and
 *   cannot be overridden by a filter key.
 * - Each section is included only when the member holds its permission (catalog:read, orders:read,
 *   analytics:read, activity:read). A missing permission returns null for that section, never a 403
 *   for the whole page, so a fulfilment-only member still gets a working overview.
 * - Orders are projected to number, status, subtotal, item count and date. No customer data leaves here.
 * - "grossSales" is the product value of orders that were not cancelled. It is not what the
 *   seller receives: that is on their Earnings page (sellerEarningsController.ts).
 */
import type { Request, Response } from 'express';
import type { Types } from 'mongoose';
import Product from '../models/Product.js';
import Order, { NOT_SALES, type OrderStatus } from '../models/Order.js';
import VendorActivity from '../models/VendorActivity.js';
import { GREENFARM_VENDOR_ID, type vendorData } from '../config/vendorOwnership.js';
import { authorizedVendor } from '../middleware/vendorAuth.js';
import { roundMoney } from '../config/pricing.js';
import { someOptionLow, someOptionOut } from '../services/variants.js';
import { sellerBadges } from '../services/navBadges.js';
import { listQuery, sellerActions } from '../services/actionCenter.js';
import { sellerChanges } from '../services/liveChanges.js';
import { unreadForMember } from './vendorNotificationsController.js';
import { catalogueStats } from '../services/publicVendors.js';
import { standingOf } from '../services/vendorStanding.js';

/** Statuses of an order that is still moving: neither delivered nor cancelled. A pre-order isn't moving until its goods come. */
export const OPEN_ORDER_STATUSES: readonly OrderStatus[] = ['Order Placed', 'Confirmed', 'Packed', 'Assigned', 'Out for Delivery'];
const RECENT_ORDERS = 5;
const RECENT_ACTIVITY = 6;

type Scope = ReturnType<typeof vendorData>;

export interface ProductSummary { total: number; active: number; awaitingReview: number; drafts: number; lowStock: number; outOfStock: number; lowStockBelow: number }
export interface OrderSummary { total: number; open: number; needsAction: number; preorders: number; completed: number; cancelled: number }

// An aggregation expression for "the field is one of these values", treating a missing field as null
// (older GreenFarm records have no publication or moderation status).
const oneOf = (field: string, values: readonly (string | null)[]) => ({ $in: [{ $ifNull: [`$${field}`, null] }, values] });

/**
 * Counts the vendor's listings, leaving archived ones out (archiving is how a seller deletes a listing).
 * @param vendorId the authorized vendor; GreenFarm also matches its unowned legacy records.
 * @param data the scope bound to that vendor.
 * @param threshold the vendor's low-stock threshold: low stock is 1 to threshold - 1 units.
 * @returns totals; "active" uses the same rule as the public catalogue (listingAvailability).
 * Reads: products. Writes: none.
 */
async function productSummary(vendorId: Types.ObjectId, data: Scope, threshold: number): Promise<ProductSummary> {
  const legacy = vendorId.equals(GREENFARM_VENDOR_ID);
  const [totals] = await Product.aggregate<Omit<ProductSummary, 'lowStockBelow'>>([
    { $match: data.where({ publicationStatus: { $ne: 'archived' } }, true) },
    { $group: {
      _id: null,
      total: { $sum: 1 },
      active: { $sum: { $cond: [{ $and: [
        oneOf('publicationStatus', legacy ? ['published', null] : ['published']),
        oneOf('moderationStatus', legacy ? ['approved', null] : ['approved']),
      ] }, 1, 0] } },
      // Published and waiting for GreenFarm; a draft isn't submitted yet (same rule as ?listing=review).
      awaitingReview: { $sum: { $cond: [{ $and: [{ $eq: ['$publicationStatus', 'published'] }, { $eq: ['$moderationStatus', 'pending'] }] }, 1, 0] } },
      drafts: { $sum: { $cond: [{ $eq: ['$publicationStatus', 'draft'] }, 1, 0] } },
      // A listing counts when any of its selling options on sale is low or out, like the inventory lists.
      lowStock: { $sum: { $cond: [someOptionLow(threshold), 1, 0] } },
      outOfStock: { $sum: { $cond: [someOptionOut, 1, 0] } },
    } },
    { $project: { _id: 0 } },
  ]);
  return { total: 0, active: 0, awaitingReview: 0, drafts: 0, lowStock: 0, outOfStock: 0, ...totals, lowStockBelow: threshold };
}

/**
 * Counts the vendor's orders by stage and adds up the product value of those not cancelled.
 * @returns the order summary and grossSales (product subtotal, before fees; not a payout).
 * Reads: orders (this vendor's child orders only). Writes: none.
 */
async function orderSummary(data: Scope): Promise<OrderSummary & { grossSales: number }> {
  const [totals] = await Order.aggregate<OrderSummary & { grossSales: number }>([
    { $match: data.where({}) },
    { $group: {
      _id: null,
      total: { $sum: 1 },
      open: { $sum: { $cond: [{ $in: ['$status', OPEN_ORDER_STATUSES] }, 1, 0] } },
      // Waiting on the seller: placed (confirm it) or confirmed (pack it).
      needsAction: { $sum: { $cond: [{ $in: ['$status', ['Order Placed', 'Confirmed']] }, 1, 0] } },
      // Waiting for goods; not part of gross sales yet.
      preorders: { $sum: { $cond: [{ $eq: ['$status', 'Pre-ordered'] }, 1, 0] } },
      completed: { $sum: { $cond: [{ $eq: ['$status', 'Delivered'] }, 1, 0] } },
      cancelled: { $sum: { $cond: [{ $eq: ['$status', 'Cancelled'] }, 1, 0] } },
      grossSales: { $sum: { $cond: [{ $in: ['$status', NOT_SALES] }, 0, '$subtotal'] } },
    } },
    { $project: { _id: 0 } },
  ]);
  const summary = { total: 0, open: 0, needsAction: 0, preorders: 0, completed: 0, cancelled: 0, grossSales: 0, ...totals };
  return { ...summary, grossSales: roundMoney(summary.grossSales) };
}

/**
 * The latest orders, reduced to what the overview table shows.
 * Reads: orders. Returns no customer, address, rider or OTP fields.
 */
async function recentOrders(data: Scope) {
  const orders = await Order.find(data.where({}))
    .sort({ _id: -1 })
    .limit(RECENT_ORDERS)
    .select('number status subtotal items.quantity createdAt')
    .lean();
  return orders.map(order => ({
    _id: order._id, number: order.number, status: order.status, subtotal: order.subtotal, createdAt: order.createdAt,
    itemCount: order.items.reduce((count, item) => count + item.quantity, 0),
  }));
}

/**
 * The latest audit events with the listing name attached where an event names a listing.
 * The name lookup is scoped to the same vendor, so an event can never reveal another seller's product.
 * Reads: vendoractivities, products.
 */
async function recentActivity(data: Scope) {
  const activity = await VendorActivity.find(data.where({}))
    .sort({ createdAt: -1, _id: -1 })
    .limit(RECENT_ACTIVITY)
    .select('action status operationalStatus moderationStatus reason trusted targetProductId targetOrderId createdAt')
    .lean();
  const productIds = activity.flatMap(event => event.targetProductId ? [event.targetProductId] : []);
  const products = productIds.length
    ? await Product.find(data.where({ _id: { $in: productIds } }, true)).select('name').lean()
    : [];
  const names = new Map(products.map(product => [String(product._id), product.name]));
  return activity.map(event => ({
    ...event,
    ...(event.targetProductId && names.has(String(event.targetProductId)) ? { productName: names.get(String(event.targetProductId)) } : {}),
  }));
}

export const vendorOverview = {
  /**
   * GET /api/vendors/:vendorSlug/overview. Any active member of an approved vendor may call it.
   * @returns { products, orders, sales, recentOrders, activity, standing }; a section is null when the member
   *   lacks its permission. standing (followers and seller scores) is public, so every member sees it.
   * Errors: 401 when signed out, 404 when the user is not an active member or the vendor is not
   *   approved (from vendorAuth). Reads only; writes nothing.
   */
  overview: async (req: Request, res: Response) => {
    const { id, data, permissions, lowStockThreshold } = authorizedVendor(req);
    const can = (permission: (typeof permissions)[number]) => permissions.includes(permission);
    const readsOrders = can('orders:read') || can('analytics:read');
    const [products, orders, latestOrders, activity, standing] = await Promise.all([
      can('catalog:read') ? productSummary(id, data, lowStockThreshold) : null,
      readsOrders ? orderSummary(data) : null,
      can('orders:read') ? recentOrders(data) : null,
      can('activity:read') ? recentActivity(data) : null,
      // Followers and seller scores: the same public figures shoppers see on the store's pages.
      catalogueStats(id).then((reviews) => standingOf(id, reviews)),
    ]);
    const { grossSales, ...counts } = orders ?? { grossSales: 0 };
    res.json({
      products,
      orders: orders && can('orders:read') ? counts : null,
      sales: orders && can('analytics:read') ? { grossSales } : null,
      recentOrders: latestOrders,
      activity,
      standing,
    });
  },
  /**
   * GET /api/vendors/:vendorSlug/badges. Any active member of an approved vendor.
   * @returns { badges }: the workspace sidebar's waiting-work counts (services/navBadges.ts), only those the member's
   *   permissions cover. Counts only. Errors: as overview (401, 404 from vendorAuth). Reads only.
   */
  badges: async (req: Request, res: Response) => {
    const { data, permissions, lowStockThreshold } = authorizedVendor(req);
    res.set('Cache-Control', 'private, no-store');
    res.json({ badges: await sellerBadges(data, permissions, lowStockThreshold) });
  },
  /**
   * GET /api/vendors/:vendorSlug/attention?status=pending|in-progress|resolved&limit=1-50. Any active member of an
   * approved vendor.
   * @returns the Home page's "Needs Your Attention" list (services/actionCenter.ts) for this business, only what the
   *   member's permissions cover, with the member's unread notices counted apart. No customer details.
   * Errors: 400 for an unknown status or limit; as overview (401, 404 from vendorAuth). Reads only.
   */
  attention: async (req: Request, res: Response) => {
    const { status, limit } = listQuery(req.query);
    const { data, permissions, lowStockThreshold } = authorizedVendor(req);
    res.set('Cache-Control', 'private, no-store');
    res.json(await sellerActions(data, permissions, lowStockThreshold, status, limit, unreadForMember(req)));
  },
  /**
   * GET /api/vendors/:vendorSlug/changes. Any active member of an approved vendor.
   * @returns { changes }: when this business's areas the member may see last changed (services/liveChanges.ts), so
   *   open screens load again by themselves. Times only, no data. Errors: as overview (401, 404 from vendorAuth).
   */
  changes: async (req: Request, res: Response) => {
    const { data, permissions } = authorizedVendor(req);
    res.set('Cache-Control', 'private, no-store');
    res.json({ changes: await sellerChanges(data, permissions) });
  },
};
