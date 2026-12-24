/**
 * Enforces a seller's listing quota (Phase 18; the limits: config/vendorQuotas.ts), after vendorAuth, which resolves
 * the business. listingQuota goes before a new listing is created, restoredListingQuota before one is changed: bringing
 * an archived listing back adds a live listing too.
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
import mongoose, { type Types } from 'mongoose';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import type { VendorQuotas } from '../config/vendorQuotas.js';
import { HttpError } from './errors.js';

/** @throws 409 when the business already has as many live listings as it may. */
async function requireRoom(vendorId: Types.ObjectId, quotas: VendorQuotas) {
  if (vendorId.equals(GREENFARM_VENDOR_ID)) return;
  // Every listing ever created, archived ones included: an upper bound on the live ones, read from the index.
  if (await Product.countDocuments({ vendorId }) < quotas.listings) return;
  const [vendor, live] = await Promise.all([
    Vendor.findById(vendorId).select('+listingLimit').lean(),
    Product.countDocuments({ vendorId, publicationStatus: { $ne: 'archived' } }),
  ]);
  const limit = vendor?.listingLimit ?? quotas.listings;
  if (live >= limit) throw new HttpError(409,
    `Your business has reached its limit of ${limit.toLocaleString('en-GB')} listings. Archive listings you no longer sell, or contact GreenFarm if you need more.`);
}

/** Before a new listing is created. */
export function listingQuota(quotas: VendorQuotas): RequestHandler {
  return async (req, _res, next) => {
    if (!req.vendorAccess) throw new Error('listingQuota must run after vendorAuth');
    await requireRoom(req.vendorAccess.id, quotas);
    next();
  };
}

/** Before a listing is changed: checks only a change that brings an archived listing back, as a draft or published. */
export function restoredListingQuota(quotas: VendorQuotas): RequestHandler {
  return async (req, _res, next) => {
    if (!req.vendorAccess) throw new Error('restoredListingQuota must run after vendorAuth');
    const { id: vendorId } = req.vendorAccess;
    const status = (req.body as { publicationStatus?: unknown } | undefined)?.publicationStatus;
    const restoring = (status === 'draft' || status === 'published') && mongoose.isValidObjectId(req.params.id)
      && await Product.exists({ _id: req.params.id, vendorId, publicationStatus: 'archived' });
    if (restoring) await requireRoom(vendorId, quotas);
    next();
  };
}
