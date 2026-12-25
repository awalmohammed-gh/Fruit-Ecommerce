/**
 * Seller scores: how a store has served its customers, shown on the product page's "Sold by" card, the store page and
 * the seller's own Home page. Module: following stores and seller scores.
 *
 * Three measures, each from 0 to 100, from the store's orders placed in the last 90 days:
 * - Quality: of the orders that finished, the share delivered without a refund the seller paid for. Orders the
 *   seller cancelled, or that were cancelled for not being confirmed in time, count against it. Orders the customer
 *   or GreenFarm cancelled don't count either way: they weren't the seller's doing.
 * - Shipping speed: the middle time (median) from an order being placed to the seller having it packed, for delivered
 *   orders. Only the seller's part: the rider's trip is GreenFarm's. Pre-orders are left out, since they wait for
 *   goods on purpose. Scored by speedScore below; shown as "Ready in about 2 hours".
 * - Customer rating: the average stars of the store's product reviews (the figure the card already showed), times 20.
 * Shown beside them: the cancellation rate, the share of finished orders the seller cancelled or didn't confirm in
 * time. It isn't part of the seller score, because quality already counts those orders.
 * The seller score is the average of the measures there are. Under MIN_ORDERS finished orders there is no score: the
 * store shows as a new seller, so one cancelled order can't brand it.
 *
 * Cost: the figures are worked out with one aggregate on Order's { vendorId, createdAt } index (and one refund
 * lookup), saved in VendorStanding, and only read on page views. They are worked out again after an order of the
 * store is delivered or cancelled (queueStandingRefresh, from services/orders.ts setStatus, after the save), and, in
 * the background, when someone views figures older than a day (orders finished by other paths are caught that way).
 */
import type { ClientSession, Types } from 'mongoose';
import Order from '../models/Order.js';
import Refund from '../models/Refund.js';
import VendorStanding from '../models/VendorStanding.js';
import VendorMembership from '../models/VendorMembership.js';
import { afterCommit } from './afterCommit.js';
import { inBackground } from './background.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The window the scores look at. */
export const STANDING_DAYS = 90;
/** Fewer finished orders than this: no score yet, the store shows as a new seller. */
export const MIN_ORDERS = 5;
/** Figures older than this are worked out again, in the background, when someone looks. */
const STALE_MS = DAY;
/** At most this many of the newest finished orders are read: plenty for a fair middle time, and a bounded read. */
const MAX_ORDERS = 2000;
const PACKED_OR_LATER = ['Packed', 'Assigned', 'Out for Delivery', 'Delivered'];

export interface Performance { finished: number; good: number; cancelled: number; timed: number; readyHours: number | null; measuredAt: Date }
/** Performance as read back from the database, where an unset readyHours, or cancelled on older figures, may be missing. */
type SavedPerformance = Omit<Performance, 'readyHours' | 'cancelled'> & { readyHours?: number | null | undefined; cancelled?: number | null | undefined };

/** What shoppers see; worked out from the saved performance and the live review figures. */
export interface PublicStanding {
  followers: number;
  /** True while the store has fewer than MIN_ORDERS finished orders: no scores are shown. */
  newSeller: boolean;
  sellerScore: number | null;
  quality: number | null;
  speedScore: number | null;
  readyHours: number | null;
  /** Per cent of finished orders the seller cancelled or didn't confirm in time. */
  cancellationRate: number | null;
  rating: number;
  reviewCount: number;
  /** Finished orders the figures are based on. */
  orders: number;
}

/**
 * The speed measure from the middle packing time: within 2 hours is 100, then lower the longer it takes.
 * @param hours the median hours from order placed to packed
 */
export function speedScore(hours: number) {
  if (hours <= 2) return 100;
  if (hours <= 4) return 90;
  if (hours <= 8) return 80;
  if (hours <= 24) return 65;
  if (hours <= 48) return 45;
  return 25;
}

const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

/** Works out a store's performance from its orders (see the file comment). Read-only. */
export async function measureStanding(vendorId: Types.ObjectId): Promise<Performance> {
  const since = new Date(Date.now() - STANDING_DAYS * DAY);
  // What the store's own team bought from it doesn't count (security audit GF-08).
  const team = await VendorMembership.distinct('userId', { vendorId, active: true });
  const orders = await Order.aggregate<{
    _id: Types.ObjectId; status: string; cancelCode?: string; cancelReason?: string; preorder: boolean; createdAt: Date; packedAt: Date | null;
  }>([
    { $match: { vendorId, createdAt: { $gte: since }, status: { $in: ['Delivered', 'Cancelled'] }, user: { $nin: team } } },
    { $sort: { createdAt: -1 } },
    { $limit: MAX_ORDERS },
    { $project: {
      status: 1, cancelCode: 1, cancelReason: 1, createdAt: 1,
      preorder: { $ne: [{ $type: '$preorder' }, 'missing'] },
      // The first time the order reached Packed or a later stage (some orders skip a step).
      packedAt: { $min: { $map: {
        input: { $filter: { input: { $ifNull: ['$statusHistory', []] }, cond: { $in: ['$$this.status', PACKED_OR_LATER] } } },
        in: '$$this.timestamp',
      } } },
    } },
  ]);
  const delivered = orders.filter((order) => order.status === 'Delivered');
  const sellersFault = orders.filter((order) => order.status === 'Cancelled' && (order.cancelCode === 'seller' || order.cancelCode === 'automatic'
    || (!order.cancelCode && order.cancelReason?.startsWith('Cancelled automatically')))).length;
  const refunded = delivered.length
    ? (await Refund.distinct('order', { order: { $in: delivered.map((order) => order._id) }, paidBy: 'seller' })).length : 0;
  const times = delivered.filter((order) => !order.preorder && order.packedAt)
    .map((order) => Math.max(0, (order.packedAt!.getTime() - order.createdAt.getTime()) / HOUR));
  const middle = median(times);
  return {
    finished: delivered.length + sellersFault,
    good: delivered.length - refunded,
    cancelled: sellersFault,
    timed: times.length,
    readyHours: middle === null ? null : Math.round(middle * 10) / 10,
    measuredAt: new Date(),
  };
}

/** Works out a store's performance and saves it. Safe to run twice; never touches the Vendor document. */
export async function refreshStanding(vendorId: Types.ObjectId) {
  const performance = await measureStanding(vendorId);
  await VendorStanding.updateOne({ _id: vendorId }, { $set: { performance } }, { upsert: true });
  return performance;
}

const refreshing = new Set<string>();
/** A background refresh, at most one at a time per store in this server. */
function refreshLater(vendorId: Types.ObjectId) {
  const key = String(vendorId);
  if (refreshing.has(key)) return;
  refreshing.add(key);
  void inBackground('Seller score', () => refreshStanding(vendorId)).finally(() => refreshing.delete(key));
}

/** After the transaction that delivered or cancelled one of the store's orders commits, its scores are worked out again. */
export function queueStandingRefresh(session: ClientSession, vendorId: Types.ObjectId) {
  afterCommit(session, `Seller score ${String(vendorId)}`, () => refreshStanding(vendorId));
}

/**
 * Turns saved figures into what shoppers see.
 * @param saved the store's VendorStanding, if any
 * @param reviews the live review totals (services/publicVendors.ts catalogueStats)
 */
export function publicStanding(saved: { followers?: number | null; performance?: SavedPerformance | null } | null | undefined,
  reviews: { rating: number; reviewCount: number }): PublicStanding {
  const performance = saved?.performance;
  const finished = performance?.finished ?? 0;
  const newSeller = finished < MIN_ORDERS;
  const quality = newSeller ? null : Math.round((Math.max(0, performance!.good) / finished) * 100);
  const readyHours = newSeller ? null : performance!.readyHours ?? null;
  const cancelled = newSeller ? null : performance!.cancelled ?? null;
  const speed = readyHours === null ? null : speedScore(readyHours);
  const ratingScore = reviews.reviewCount ? reviews.rating * 20 : null;
  const parts = [quality, speed, ratingScore].filter((part): part is number => part !== null);
  return {
    followers: Math.max(0, saved?.followers ?? 0),
    newSeller,
    sellerScore: newSeller || !parts.length ? null : Math.round(parts.reduce((sum, part) => sum + part, 0) / parts.length),
    quality,
    speedScore: speed,
    readyHours,
    cancellationRate: cancelled === null ? null : Math.round((cancelled / finished) * 100),
    rating: Math.round(reviews.rating * 10) / 10,
    reviewCount: reviews.reviewCount,
    orders: finished,
  };
}

/**
 * A store's standing for display. A store never measured is measured now (once); figures older than a day, or saved
 * before cancellations were counted, are shown as they are and worked out again in the background, so a page view never waits for that.
 */
export async function standingOf(vendorId: Types.ObjectId, reviews: { rating: number; reviewCount: number }) {
  const saved = await VendorStanding.findById(vendorId).select('followers performance').lean();
  const followers = saved?.followers ?? 0;
  if (!saved?.performance) return publicStanding({ followers, performance: await refreshStanding(vendorId) }, reviews);
  if (saved.performance.cancelled == null || Date.now() - new Date(saved.performance.measuredAt).getTime() > STALE_MS) refreshLater(vendorId);
  return publicStanding({ followers, performance: saved.performance }, reviews);
}
