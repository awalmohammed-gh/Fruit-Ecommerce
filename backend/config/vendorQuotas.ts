/**
 * How much of the shared marketplace one seller's data may take up (Phase 18, MARKETPLACE_PHASE_18_SCALABILITY.md).
 * Request budgets per seller are in config/rateLimits.ts (vendorWrites, vendorUploads, vendorReports).
 * createApp({ vendorQuotas }) overrides these, e.g. in tests.
 *
 * listings: live listings (drafts and published; archived ones don't count) per seller. Every listing adds entries
 * to the catalogue's shared indexes and to the public catalogue's counts, so one seller importing a huge catalogue
 * would slow the store for everyone. 5,000 is well above a farm or a shop and leaves room for a large grocer; a
 * seller that needs more gets its own Vendor.listingLimit once the platform has checked the extra load.
 * GreenFarm's own catalogue is managed by the platform and has no quota.
 */
export const vendorQuotas = { listings: 5000 };

export type VendorQuotas = typeof vendorQuotas;
