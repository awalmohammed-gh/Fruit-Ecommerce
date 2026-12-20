/**
 * The platform moderation log (Phase 10 step 6). Module: marketplace moderation.
 * One read-only, newest-first feed of every decision GreenFarm's team made about independent sellers, their
 * listings and marketplace promotions, built from the records each decision already writes:
 * - VendorActivity: seller status decisions ("status-changed": approve, reject, suspend, reinstate, pause),
 *   trusted-seller changes, listing review decisions ("product-moderated"), and promotion inclusions and removals;
 * - ListingReport: shopper reports the team dismissed (one entry per dismissal, with how many reports it closed;
 *   reports closed by a takedown already appear as that listing decision);
 * - PromotionCampaign.history: campaigns created, edited, published and ended.
 * Nothing is copied or written here, so the log can't disagree with the records it reads.
 * Called by controllers/moderationLogController.ts for GET /api/admin/marketplace/moderation-log (activity:read).
 *
 * Paging: `before` is the time of the oldest entry already shown. Each source returns its newest `limit` entries
 * older than that; the merged page then keeps every entry that shares the last entry's time, so the next page
 * (strictly older) never skips one.
 *
 * Security and vendor isolation: platform-only (the route checks activity:read). Entries carry the admin's email,
 * the seller's public name and address, the listing's name and the stated reason, never a shopper's identity
 * (reporter IDs and report notes are left out), credentials or a seller's private documents. The seller filter is a
 * public slug resolved here; an unknown one is a 404.
 */
import mongoose, { type PipelineStage, type Types } from 'mongoose';
import Product from '../models/Product.js';
import Vendor, { vendorSlug } from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import ListingReport from '../models/ListingReport.js';
import PromotionCampaign from '../models/PromotionCampaign.js';
import { HttpError } from '../middleware/errors.js';

export const moderationKinds = ['seller', 'listing', 'promotion', 'report'] as const;
export type ModerationKind = typeof moderationKinds[number];
const ACTIONS = {
  seller: ['status-changed', 'trust-changed', 'preorders-suspended', 'preorders-allowed'],
  listing: ['product-moderated'],
  promotion: ['promotion-included', 'promotion-removed'],
} as const;
const KIND_OF: Record<string, ModerationKind> = Object.fromEntries(
  Object.entries(ACTIONS).flatMap(([kind, actions]) => actions.map((action) => [action, kind as ModerationKind])),
);
export const LOG_PAGE = 50;
const TIE_CAP = 200;

export interface ModerationEntry {
  key: string;
  at: Date;
  kind: ModerationKind;
  action: string;
  actor: string;
  seller?: { name: string; slug: string } | null;
  product?: { _id: string; name: string; slug: string } | null;
  campaign?: { _id: string; name: string; slug: string };
  status?: string | null;
  operationalStatus?: string | null;
  moderationStatus?: string | null;
  trusted?: boolean | null;
  reason?: string | null;
  /** Report dismissals: how many open reports the dismissal closed. */
  count?: number;
}

type Range = { $lt: Date } | { $eq: Date };
interface Row { key: string; at: Date; kind: ModerationKind; action: string; actor: string; vendorId?: Types.ObjectId; productId?: Types.ObjectId; extra: Partial<ModerationEntry> }

/** Decisions from the vendor activity log. */
async function activityRows(kinds: ModerationKind[], range: Range, vendorId: Types.ObjectId | null, limit: number): Promise<Row[]> {
  const actions = kinds.flatMap((kind) => (kind === 'report' ? [] : ACTIONS[kind]));
  if (!actions.length) return [];
  const rows = await VendorActivity.find({ action: { $in: actions }, createdAt: range, ...(vendorId && { vendorId }) })
    .sort({ createdAt: -1, _id: -1 }).limit(limit)
    .select('vendorId actor action targetProductId status operationalStatus moderationStatus trusted reason createdAt')
    .lean<{ _id: Types.ObjectId; vendorId: Types.ObjectId; actor: string; action: string; targetProductId?: Types.ObjectId; status?: string;
      operationalStatus?: string; moderationStatus?: string; trusted?: boolean; reason?: string; createdAt: Date }[]>();
  return rows.map((row) => ({
    key: `activity:${row._id}`, at: row.createdAt, kind: KIND_OF[row.action]!, action: row.action, actor: row.actor,
    vendorId: row.vendorId, ...(row.targetProductId && { productId: row.targetProductId }),
    extra: {
      ...(row.status && { status: row.status }), ...(row.operationalStatus && { operationalStatus: row.operationalStatus }),
      ...(row.moderationStatus && { moderationStatus: row.moderationStatus }), ...(row.trusted !== undefined && { trusted: row.trusted }),
      ...(row.reason && { reason: row.reason }),
    },
  }));
}

/** Report dismissals: the reports one admin closed on one listing at one moment form one entry. */
async function dismissalRows(range: Range, vendorId: Types.ObjectId | null, limit: number): Promise<Row[]> {
  const rows = await ListingReport.aggregate<{ _id: { productId: Types.ObjectId; at: Date; actor: string }; vendorId: Types.ObjectId; reason?: string; count: number }>([
    { $match: { status: 'dismissed', resolvedAt: range, ...(vendorId && { vendorId }) } },
    { $group: { _id: { productId: '$productId', at: '$resolvedAt', actor: '$resolvedBy' }, vendorId: { $first: '$vendorId' }, reason: { $first: '$resolution' }, count: { $sum: 1 } } },
    { $sort: { '_id.at': -1, '_id.productId': -1 } },
    { $limit: limit },
  ]);
  return rows.map((row) => ({
    key: `reports:${row._id.productId}:${row._id.at.getTime()}`, at: row._id.at, kind: 'report' as const, action: 'reports-dismissed',
    actor: row._id.actor ?? 'An admin', vendorId: row.vendorId, productId: row._id.productId,
    extra: { count: row.count, ...(row.reason && { reason: row.reason }) },
  }));
}

/** Campaign history. Campaigns aren't one seller's, so a seller filter leaves them out. */
async function campaignRows(range: Range, limit: number): Promise<Row[]> {
  const stages: PipelineStage[] = [
    { $unwind: { path: '$history', includeArrayIndex: 'position' } },
    { $match: { 'history.at': range } },
    { $sort: { 'history.at': -1, _id: -1, position: -1 } },
    { $limit: limit },
    { $project: { name: 1, slug: 1, position: 1, history: 1 } },
  ];
  const rows = await PromotionCampaign.aggregate<{ _id: Types.ObjectId; name: string; slug: string; position: number;
    history: { action: string; actor: string; at: Date; note?: string } }>(stages);
  return rows.map((row) => ({
    key: `campaign:${row._id}:${row.position}`, at: row.history.at, kind: 'promotion' as const, action: `campaign-${row.history.action}`,
    actor: row.history.actor, extra: { campaign: { _id: String(row._id), name: row.name, slug: row.slug }, ...(row.history.note && { reason: row.history.note }) },
  }));
}

async function rowsIn(kinds: ModerationKind[], range: Range, vendorId: Types.ObjectId | null, limit: number) {
  const parts = await Promise.all([
    activityRows(kinds, range, vendorId, limit),
    kinds.includes('report') ? dismissalRows(range, vendorId, limit) : [],
    kinds.includes('promotion') && !vendorId ? campaignRows(range, limit) : [],
  ]);
  return parts.flat();
}

const newestFirst = (a: Row, b: Row) => b.at.getTime() - a.at.getTime() || (a.key < b.key ? 1 : a.key > b.key ? -1 : 0);

/** Reads the query: kind (one of moderationKinds, or all), seller (a public slug), before (an ISO time). */
function options(query: Record<string, unknown>) {
  const kind = typeof query.kind === 'string' && query.kind ? query.kind : 'all';
  if (kind !== 'all' && !moderationKinds.includes(kind as ModerationKind)) throw new HttpError(400, 'Choose a valid kind of decision');
  const seller = typeof query.seller === 'string' ? query.seller.trim().toLowerCase() : '';
  if (seller && (seller.length > 60 || !vendorSlug.test(seller))) throw new HttpError(400, "That seller address isn't valid");
  const before = typeof query.before === 'string' && query.before ? new Date(query.before) : new Date(Date.now() + 1000);
  if (Number.isNaN(before.getTime())) throw new HttpError(400, "We couldn't read that page. Please reload the log.");
  return { kinds: kind === 'all' ? [...moderationKinds] : [kind as ModerationKind], seller, before };
}

/**
 * One page of the log, newest first.
 * @returns { entries, seller (the filtered seller's public name and slug, or null), nextBefore (pass as `before` for
 *   the next page, or null at the end) }.
 * @throws 400 bad kind, seller address or cursor; 404 unknown seller.
 */
export async function moderationLog(query: Record<string, unknown>) {
  const { kinds, seller, before } = options(query);
  const filtered = seller ? await Vendor.findOne({ slug: seller }).select('name slug').lean() : null;
  if (seller && !filtered) throw new HttpError(404, 'Seller not found');
  const vendorId = filtered?._id ?? null;

  // One more than a page from each source tells whether anything older is left.
  const candidates = (await rowsIn(kinds, { $lt: before }, vendorId, LOG_PAGE + 1)).sort(newestFirst);
  let page = candidates.slice(0, LOG_PAGE);
  const more = candidates.length > LOG_PAGE;
  if (more) {
    // Keep every entry at the boundary time, so the next page (strictly older) skips none.
    const boundary = page[page.length - 1]!.at;
    const ties = await rowsIn(kinds, { $eq: boundary }, vendorId, TIE_CAP);
    const seen = new Set(page.map((row) => row.key));
    page = [...page, ...ties.filter((row) => !seen.has(row.key))].sort(newestFirst);
  }

  // Names: sellers by ID, listings by ID (archived listings still have a name; deleted ones show as unknown).
  const vendorIds = [...new Set(page.flatMap((row) => (row.vendorId ? [String(row.vendorId)] : [])))];
  const productIds = [...new Set(page.flatMap((row) => (row.productId ? [String(row.productId)] : [])))];
  const [vendors, products] = await Promise.all([
    vendorIds.length ? Vendor.find({ _id: { $in: vendorIds.map((id) => new mongoose.Types.ObjectId(id)) } }).select('name slug').lean() : [],
    productIds.length ? Product.find({ _id: { $in: productIds.map((id) => new mongoose.Types.ObjectId(id)) } }).select('name slug').lean() : [],
  ]);
  const vendorOf = new Map(vendors.map((vendor) => [String(vendor._id), { name: vendor.name, slug: vendor.slug }]));
  const productOf = new Map(products.map((product) => [String(product._id), { _id: String(product._id), name: product.name, slug: product.slug ?? '' }]));

  const entries: ModerationEntry[] = page.map((row) => ({
    key: row.key, at: row.at, kind: row.kind, action: row.action, actor: row.actor,
    ...(row.vendorId && { seller: vendorOf.get(String(row.vendorId)) ?? null }),
    ...(row.productId && { product: productOf.get(String(row.productId)) ?? null }),
    ...row.extra,
  }));
  return {
    entries,
    seller: filtered ? { name: filtered.name, slug: filtered.slug } : null,
    nextBefore: more ? page[page.length - 1]!.at.toISOString() : null,
  };
}
