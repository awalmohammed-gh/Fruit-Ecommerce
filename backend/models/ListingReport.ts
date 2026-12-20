/**
 * A shopper's report about an independent seller's listing (Phase 10, step 3). Module: marketplace moderation.
 *
 * Written by POST /api/products/:id/reports (signed-in customers) and closed by the platform: "dismissed" when an
 * admin finds nothing wrong, "actioned" when an admin rejects or removes the listing (productController.ts
 * moderateVendorProduct). Read by the admin Vendors Products page (marketplaceListingsController.ts and
 * listingReportController.ts).
 *
 * Security and privacy:
 * - reporterId is stored only to stop duplicates (one open report per person per listing, enforced by a unique
 *   partial index and checked again in code) and is never sent to sellers or shown to admins.
 * - vendorId is copied from the listing on the server at report time, never taken from the request.
 * - Sellers never read this collection; they learn about a report only through GreenFarm's own decision.
 * - New collection and indexes only; no existing data changes.
 */
import mongoose from 'mongoose';

export const reportReasons = ['wrong-information', 'wrong-photo', 'misleading-price', 'unsafe-food', 'prohibited-item', 'counterfeit', 'offensive', 'pre-order', 'other'] as const;
export const reportStatuses = ['open', 'dismissed', 'actioned'] as const;
export type ReportReason = typeof reportReasons[number];

const schema = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, immutable: true },
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true, immutable: true },
  reporterId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  reason: { type: String, enum: reportReasons, required: true, immutable: true },
  note: { type: String, trim: true, maxlength: 500, default: '' },
  status: { type: String, enum: reportStatuses, default: 'open', required: true },
  // Who closed it and why (the admin's email and account ID, like VendorActivity), set by the platform only.
  resolvedBy: { type: String },
  resolvedById: { type: String, maxlength: 40 },
  resolvedAt: { type: Date },
  resolution: { type: String, trim: true, maxlength: 500 },
}, { timestamps: true, versionKey: false });

// One open report per shopper per listing; closed reports don't count, so they can report a later problem.
schema.index({ productId: 1, reporterId: 1 }, { unique: true, partialFilterExpression: { status: 'open' } });
// The admin queue: open reports grouped by listing.
schema.index({ status: 1, productId: 1, createdAt: -1 });
// Phase 10 step 6: dismissals in the platform moderation log, newest first.
schema.index({ status: 1, resolvedAt: -1 });

const ListingReport = mongoose.model('ListingReport', schema);
export default ListingReport;
