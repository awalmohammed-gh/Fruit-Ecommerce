/**
 * Platform view of every independent seller's listings (Phase 10, step 2): the admin "Vendors Products" page and
 * its review queue. Module: marketplace moderation (platform side).
 *
 * Dependencies: Product, Vendor and VendorActivity models; listingStates from productController.ts, so a listing is
 * "in review", "live" or "removed" by the same rules the seller workspace uses.
 * Interactions: mounted under /api/admin/marketplace (routes/adminRoutes.ts) behind adminAuth, and read by
 * frontend/src/pages/admin/AdminMarketplaceProducts.tsx. Decisions go through the existing moderation endpoint
 * (moderateVendorProduct in productController.ts), which this file does not duplicate.
 *
 * Security and vendor isolation:
 * - Read-only. Nothing here can change a seller's price, text, photos or business details; admins act on a listing
 *   only through moderation, which records the operator and reason.
 * - The routes need catalog:read or catalog:write, checked on the server (requirePlatformPermission).
 * - GreenFarm's own catalogue is never included (it has its own Products page): every query excludes the reserved
 *   GreenFarm vendor and listings without an owner. The ?vendor filter is validated as an ObjectId and only narrows
 *   that set; it can't widen it.
 * - Seller staff identities are not exposed: history shows "Seller" for the seller's own actions and the operator's
 *   email for platform decisions.
 * - Step 3 adds shopper reports: each row carries its number of open reports and the "reported" state lists listings
 *   with open reports, most-reported first. Reporters are never included (listingReportController.ts).
 */
import mongoose, { type QueryFilter, type Types } from 'mongoose';
import type { Request, Response } from 'express';
import Product, { type ProductDocument } from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import * as validate from '../middleware/validate.js';
import { listingStates } from './productController.js';
import { openReportCounts, reportedListings } from './listingReportController.js';

const PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const states = ['review', 'reported', 'live', 'draft', 'rejected', 'removed', 'archived', 'all'] as const;
type State = typeof states[number];

// Independent sellers only. $nin with null also leaves out older records that have no owner (all GreenFarm's).
const independentSellers = { vendorId: { $nin: [GREENFARM_VENDOR_ID, null] } } as const;

// What the table needs; the detail view adds the shopper-facing text and photos.
const ROW_FIELDS = 'vendorId name slug category price originalPrice discount image unit stock variants isOrganic publicationStatus moderationStatus moderationNote createdAt updatedAt';
const DETAIL_FIELDS = `${ROW_FIELDS} description gallery storage seoTitle seoDescription rating reviewCount`;
const VENDOR_FIELDS = 'name slug status operationalStatus trustedSeller';

function text(req: Request, key: string) {
  const value = req.query[key];
  return typeof value === 'string' ? value.trim() : '';
}

function whole(req: Request, key: string, fallback: number, max: number) {
  const raw = text(req, key);
  const value = raw ? Number(raw) : fallback;
  if (!Number.isInteger(value) || value < 1) throw new HttpError(400, 'Choose a valid page');
  return Math.min(value, max);
}

/**
 * The seller a ?vendor filter names, or undefined for all sellers.
 * @throws 400 for a malformed ID or GreenFarm's own store (its products are on the Products page).
 */
function vendorFilter(req: Request): Types.ObjectId | undefined {
  const raw = text(req, 'vendor');
  if (!raw) return undefined;
  const id = new mongoose.Types.ObjectId(validate.id(raw, 'Seller ID'));
  if (id.equals(GREENFARM_VENDOR_ID)) throw new HttpError(400, "GreenFarm's own products are on the Products page");
  return id;
}

/** Independent sellers' listings, optionally one seller's. The seller narrowing is applied last so it can't widen. */
function sellerScope(req: Request): QueryFilter<ProductDocument> {
  const vendor = vendorFilter(req);
  return vendor ? { vendorId: { $eq: vendor, ...independentSellers.vendorId } } : { ...independentSellers };
}

/** Sellers' names and standing, keyed by id, for the rows on one page. Reads Vendor. */
async function sellersById(ids: Types.ObjectId[]) {
  const vendors = await Vendor.find({ _id: { $in: ids } }).select(VENDOR_FIELDS).lean();
  return new Map(vendors.map(vendor => [String(vendor._id), vendor]));
}

const sellerOf = (vendors: Awaited<ReturnType<typeof sellersById>>, id: unknown) => {
  const vendor = vendors.get(String(id));
  return vendor ? {
    _id: vendor._id, name: vendor.name, slug: vendor.slug, status: vendor.status,
    operationalStatus: vendor.operationalStatus ?? 'active', trustedSeller: vendor.trustedSeller === true,
  } : null;
};

export const marketplaceListingsController = {
  /**
   * GET /api/admin/marketplace/products (catalog:read or catalog:write).
   * @param req.query.state review (default; published and waiting for GreenFarm), reported (open shopper reports, any
   *   state, most-reported first), live, draft, rejected, removed, archived or all.
   * @param req.query.vendor optional seller ID; req.query.category a category slug; req.query.q part of the name.
   * @param req.query.page, req.query.limit (up to 100).
   * @returns { products: listing rows with their seller and openReports, pagination }. The review queue lists the longest-waiting
   *   listing first; every other state lists the most recently changed first.
   * Reads Product and Vendor. Errors: 400 for an unknown state, bad seller ID, GreenFarm's own ID or bad page.
   */
  list: async (req: Request, res: Response) => {
    const state = (text(req, 'state') || 'review') as State;
    if (!states.includes(state)) throw new HttpError(400, 'Choose a valid listing state');
    const filter: QueryFilter<ProductDocument> = { ...(state === 'all' || state === 'reported' ? {} : listingStates[state]) };
    const reported = state === 'reported' ? await reportedListings() : [];
    if (state === 'reported') filter._id = { $in: reported.map(group => group._id) };
    const category = text(req, 'category').toLowerCase();
    if (category) filter.category = category.slice(0, 60);
    const search = text(req, 'q').slice(0, 100);
    if (search) filter.name = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    // Seller scope last, so nothing earlier can replace the vendorId condition.
    Object.assign(filter, sellerScope(req));
    const page = whole(req, 'page', 1, 10_000);
    const limit = whole(req, 'limit', PAGE_SIZE, MAX_PAGE_SIZE);
    const sort = state === 'review' ? { updatedAt: 1 as const, _id: 1 as const } : { updatedAt: -1 as const, _id: -1 as const };
    let rows, total;
    if (state === 'reported') {
      // Reports set the order (most-reported first). Open reports are few, so the matches are paged here.
      const rank = new Map(reported.map((group, index) => [String(group._id), index]));
      const matches = (await Product.find(filter).select(ROW_FIELDS).lean())
        .sort((a, b) => rank.get(String(a._id))! - rank.get(String(b._id))!);
      total = matches.length;
      rows = matches.slice((page - 1) * limit, page * limit);
    } else {
      [rows, total] = await Promise.all([
        Product.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).select(ROW_FIELDS).lean(),
        Product.countDocuments(filter),
      ]);
    }
    const reports = await openReportCounts(rows.map(row => row._id));
    const vendors = await sellersById([...new Set(rows.map(row => String(row.vendorId)))].map(id => new mongoose.Types.ObjectId(id)));
    res.json({
      products: rows.map(row => ({ ...row, seller: sellerOf(vendors, row.vendorId), openReports: reports.get(String(row._id)) ?? 0 })),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  },

  /**
   * GET /api/admin/marketplace/products/summary (catalog:read or catalog:write).
   * @param req.query.vendor optional seller ID, to count one seller's listings.
   * @returns { counts: listings per state, and "reported" (listings with open shopper reports) (the tab badges), sellers: every independent seller with listings, by
   *   name, for the seller filter }. Reads Product and Vendor. Errors: 400 bad seller ID or GreenFarm's own ID.
   */
  summary: async (req: Request, res: Response) => {
    const when = (condition: object) => ({ $sum: { $cond: [condition, 1, 0] } });
    const is = (field: string, value: string) => ({ $eq: [`$${field}`, value] });
    const [[totals], sellerIds, reported] = await Promise.all([
      Product.aggregate([
        { $match: sellerScope(req) },
        { $group: {
          _id: null,
          all: { $sum: 1 },
          review: when({ $and: [is('publicationStatus', 'published'), is('moderationStatus', 'pending')] }),
          live: when({ $and: [is('publicationStatus', 'published'), is('moderationStatus', 'approved')] }),
          draft: when(is('publicationStatus', 'draft')),
          rejected: when({ $and: [{ $ne: ['$publicationStatus', 'archived'] }, is('moderationStatus', 'rejected')] }),
          removed: when(is('moderationStatus', 'removed')),
          archived: when(is('publicationStatus', 'archived')),
        } },
        { $project: { _id: 0 } },
      ]),
      Product.distinct('vendorId', independentSellers),
      reportedListings(),
    ]);
    const reportedCount = reported.length ? await Product.countDocuments({ _id: { $in: reported.map(group => group._id) }, ...sellerScope(req) }) : 0;
    const sellers = await Vendor.find({ _id: { $in: sellerIds } }).select('name slug').sort({ name: 1 }).lean();
    const empty = { all: 0, review: 0, live: 0, draft: 0, rejected: 0, removed: 0, archived: 0 };
    res.json({ counts: { ...empty, ...totals, reported: reportedCount }, sellers: sellers.map(({ _id, name, slug }) => ({ _id, name, slug })) });
  },

  /**
   * GET /api/admin/marketplace/products/:id (catalog:read or catalog:write). One listing as shoppers would see it,
   * with its seller and its review history.
   * @returns { product (including updatedAt, the revision a moderation decision must name), seller, history: up to
   *   20 recent events on this listing, newest first }. Reads Product, Vendor and VendorActivity.
   * Errors: 400 malformed ID, 404 not found or one of GreenFarm's own products.
   */
  get: async (req: Request, res: Response) => {
    const id = validate.id(req.params.id, 'Product ID');
    const product = await Product.findOne({ _id: id, ...independentSellers }).select(DETAIL_FIELDS).lean();
    if (!product) throw new HttpError(404, 'Seller listing not found');
    // The query only matches listings with an independent owner, so vendorId is always set here.
    const vendorId = product.vendorId as Types.ObjectId;
    const [vendors, events] = await Promise.all([
      sellersById([vendorId]),
      VendorActivity.find({ vendorId, targetProductId: product._id })
        .sort({ createdAt: -1, _id: -1 }).limit(20)
        .select('action moderationStatus reason actor platformActorId createdAt')
        .lean<{ _id: Types.ObjectId; action: string; moderationStatus?: string; reason?: string; actor: string; platformActorId?: string; createdAt: Date }[]>(),
    ]);
    res.json({
      product,
      seller: sellerOf(vendors, vendorId),
      // Platform decisions name the operator; the seller's own edits say "Seller" rather than a staff account ID.
      history: events.map(event => ({
        _id: event._id, action: event.action, moderationStatus: event.moderationStatus, reason: event.reason,
        by: event.platformActorId ? event.actor : 'Seller', createdAt: event.createdAt,
      })),
    });
  },
};
