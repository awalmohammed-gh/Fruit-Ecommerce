/**
 * Enforces a seller's listing quota before a new listing is created (Phase 18; the limits: config/vendorQuotas.ts).
 * Goes after vendorAuth, which resolves the business.
 *
 * Cost: the common case is one count of the seller's listings read from the { vendorId, createdAt, _id } index
 * without opening a document (COUNT_SCAN). Only a seller whose listings, archived ones included, reach the default
 * quota pays for the exact count of live listings and the lookup of its own Vendor.listingLimit.
 *
 * It is a soft limit: two listings created at the same moment can both pass the check, so a seller can end up a
 * few listings over (the per-vendor write budget bounds how many). That is enough to stop runaway growth, which is
 * what the quota is for; exact accounting would need a counter kept in step with every create and archive.
 */
import type { RequestHandler } from 'express';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import type { VendorQuotas } from '../config/vendorQuotas.js';
import { HttpError } from './errors.js';

export function listingQuota(quotas: VendorQuotas): RequestHandler {
  return async (req, _res, next) => {
    const vendorId = req.vendorAccess?.id;
    if (!vendorId) throw new Error('listingQuota must run after vendorAuth');
    if (vendorId.equals(GREENFARM_VENDOR_ID)) return next();
    // Every listing ever created, archived ones included: an upper bound on the live ones, read from the index.
    if (await Product.countDocuments({ vendorId }) < quotas.listings) return next();
    const [vendor, live] = await Promise.all([
      Vendor.findById(vendorId).select('+listingLimit').lean(),
      Product.countDocuments({ vendorId, publicationStatus: { $ne: 'archived' } }),
    ]);
    const limit = vendor?.listingLimit ?? quotas.listings;
    if (live >= limit) throw new HttpError(409,
      `Your business has reached its limit of ${limit.toLocaleString('en-GB')} listings. Archive listings you no longer sell, or contact GreenFarm if you need more.`);
    next();
  };
}
