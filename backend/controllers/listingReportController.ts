/**
 * Shopper reports about seller listings (Phase 10, step 3). Module: marketplace moderation.
 *
 * - report: POST /api/products/:id/reports, signed-in customers only, rate-limited per account (routes/productRoutes.ts).
 * - forListing: GET /api/admin/marketplace/products/:id/reports (catalog:read or catalog:write).
 * - dismiss: POST /api/admin/marketplace/products/:id/reports/dismiss (catalog:write).
 * Acting on a report means rejecting or removing the listing through the existing moderation endpoint, which closes
 * its open reports as "actioned" (productController.ts moderateVendorProduct).
 *
 * Dependencies: ListingReport and Product models, publicProduct (the shopper can only report what the store
 * shows them), notifyAdmin (one notice when a listing gets its first open report).
 *
 * Security and privacy:
 * - The listing's owner comes from the database, never the request. GreenFarm's own products can't be reported here
 *   (they aren't moderated through the seller queue).
 * - Reporters are never revealed: sellers never read reports, and the admin views return reasons and notes only.
 * - One open report per shopper per listing (409 for a second), on top of the per-account rate limit.
 * - Dismissals record the admin and an optional note on the reports; nothing is sent to the seller, since nothing
 *   about their listing changed.
 */
import mongoose from 'mongoose';
import type { Request, Response } from 'express';
import ListingReport, { reportReasons, type ReportReason } from '../models/ListingReport.js';
import Product from '../models/Product.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import * as validate from '../middleware/validate.js';
import { publicProduct } from '../services/publicCatalogue.js';
import { notifyAdmin } from '../services/notifications.js';

/** Plain words for each reason, used in the admin's notice. The storefront and admin page keep their own labels. */
export const reasonLabels: Record<ReportReason, string> = {
  'wrong-information': 'wrong or misleading description',
  'wrong-photo': "photo doesn't match the product",
  'misleading-price': 'misleading price',
  'unsafe-food': 'unsafe, spoiled or expired food',
  'prohibited-item': 'prohibited or illegal item',
  counterfeit: 'fake or counterfeit',
  'pre-order': 'Problem with a pre-order',
  offensive: 'offensive content',
  other: 'something else',
};

// Independent sellers only: GreenFarm's own listings and older records without an owner are left out.
const independentListing = (id: string) => ({ _id: id, vendorId: { $nin: [GREENFARM_VENDOR_ID, null] } });

const alreadyReported = "You've already reported this listing. GreenFarm is looking into it.";
const isDuplicate = (error: unknown) => (error as { code?: number })?.code === 11000;

export const listingReportController = {
  /**
   * A signed-in shopper reports a listing the store shows them.
   * @param req.params.id the listing's ID or readable slug.
   * @param req.body.reason one of reportReasons; req.body.note optional (up to 500 characters; required for "other").
   * @returns 201 { message }.
   * Writes one ListingReport, and an admin notice when it's the listing's first open report, in one transaction.
   * Errors: 400 bad reason or missing note, 404 not in the store or one of GreenFarm's own products, 409 this
   * shopper already has an open report on it. 401 when signed out and 429 over the limit come from the route.
   */
  report: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const reason = reportReasons.find(value => value === req.body.reason);
    if (!reason) throw new HttpError(400, 'Choose what is wrong with this listing');
    const note = validate.text(req.body, 'note', { max: 500 });
    if (reason === 'other' && !note) throw new HttpError(400, 'Tell us what is wrong with this listing');
    const shown = await publicProduct(String(req.params.id));
    if (!shown) throw new HttpError(404, 'Product not found');
    const listing = await Product.findOne(independentListing(String(shown._id))).select('name vendorId').lean();
    if (!listing?.vendorId) throw new HttpError(404, "This product can't be reported here. Contact GreenFarm support instead.");
    const vendorId = listing.vendorId;
    try {
      await mongoose.connection.transaction(async session => {
        const reporterId = req.user._id;
        if (await ListingReport.exists({ productId: listing._id, reporterId, status: 'open' }).session(session)) throw new HttpError(409, alreadyReported);
        const first = !await ListingReport.exists({ productId: listing._id, status: 'open' }).session(session);
        await ListingReport.create([{ productId: listing._id, vendorId, reporterId, reason, note }], { session });
        if (first) await notifyAdmin('systemAlerts', {
          title: 'Listing reported',
          message: `A shopper reported ${listing.name} (${shown.seller.name}): ${reasonLabels[reason]}.`,
          link: `/admin/marketplace/products?state=reported&review=${listing._id}`,
        }, session);
      });
    } catch (error) {
      if (isDuplicate(error)) throw new HttpError(409, alreadyReported);
      throw error;
    }
    res.status(201).json({ message: "Thanks for telling us. GreenFarm will look into this listing." });
  },

  /**
   * The reports on one seller listing, newest first (up to 100), for the admin review panel.
   * @returns { reports: [{ _id, reason, note, status, resolution, resolvedBy, resolvedAt, createdAt }] }, never the
   *   reporter. Reads ListingReport. Errors: 400 malformed ID, 404 not a seller listing.
   */
  forListing: async (req: Request, res: Response) => {
    const id = validate.id(req.params.id, 'Product ID');
    if (!await Product.exists(independentListing(id))) throw new HttpError(404, 'Seller listing not found');
    const reports = await ListingReport.find({ productId: id }).sort({ createdAt: -1, _id: -1 }).limit(100)
      .select('reason note status resolution resolvedBy resolvedAt createdAt').lean();
    res.json({ reports });
  },

  /**
   * Closes every open report on a listing as "dismissed" (nothing wrong found). The listing itself is unchanged.
   * @param req.body.note optional (up to 500 characters), kept with the reports for other admins.
   * @returns { dismissed: number of reports closed }.
   * Writes: ListingReport status, resolvedBy, resolvedById, resolvedAt and resolution. Errors: 400 malformed ID or
   *   note, 404 not a seller listing, 409 no open reports (already handled by someone else).
   */
  dismiss: async (req: Request, res: Response) => {
    const id = validate.id(req.params.id, 'Product ID');
    validate.bodyObject(req.body ?? {});
    const note = validate.text(req.body ?? {}, 'note', { max: 500 });
    if (!await Product.exists(independentListing(id))) throw new HttpError(404, 'Seller listing not found');
    const { modifiedCount } = await ListingReport.updateMany({ productId: id, status: 'open' }, { $set: {
      status: 'dismissed', resolvedBy: req.admin.email, resolvedById: String(req.admin._id), resolvedAt: new Date(),
      ...(note && { resolution: note }),
    } });
    if (!modifiedCount) throw new HttpError(409, 'This listing has no open reports. Someone may have handled them already.');
    res.json({ dismissed: modifiedCount });
  },
};

/** Open report counts for listings, by product ID (string). Reads ListingReport. */
export async function openReportCounts(productIds: mongoose.Types.ObjectId[]) {
  if (!productIds.length) return new Map<string, number>();
  const groups = await ListingReport.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
    { $match: { status: 'open', productId: { $in: productIds } } },
    { $group: { _id: '$productId', count: { $sum: 1 } } },
  ]);
  return new Map(groups.map(group => [String(group._id), group.count]));
}

/**
 * Every listing with open reports, most-reported first (then the most recently reported), capped at 1000.
 * Reads ListingReport. Used for the Vendors Products "Reported" tab and its count.
 */
export async function reportedListings() {
  return ListingReport.aggregate<{ _id: mongoose.Types.ObjectId; count: number; last: Date }>([
    { $match: { status: 'open' } },
    { $group: { _id: '$productId', count: { $sum: 1 }, last: { $max: '$createdAt' } } },
    { $sort: { count: -1, last: -1, _id: 1 } },
    { $limit: 1000 },
  ]);
}

/** Closes a listing's open reports as "actioned" when an admin rejects or removes it. Shares the decision's session. */
export function closeReportsAsActioned(productId: mongoose.Types.ObjectId, admin: { email: string; _id: unknown }, reason: string, session: mongoose.ClientSession) {
  return ListingReport.updateMany({ productId, status: 'open' }, { $set: {
    status: 'actioned', resolvedBy: admin.email, resolvedById: String(admin._id), resolvedAt: new Date(), resolution: reason,
  } }, { session });
}
