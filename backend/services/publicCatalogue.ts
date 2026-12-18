/**
 * Public product reads share one eligibility join and one allowlist for product data.
 * checkoutAvailable is true for GreenFarm's own listings, and for every public listing once marketplace checkout is
 * switched on (Phase 11, config/marketplaceCheckout.ts). Independent sellers' stock stays masked either way.
 */
import mongoose, { type PipelineStage, type QueryFilter } from 'mongoose';
import { GREENFARM_VENDOR_ID, greenFarmOwnership } from '../config/vendorOwnership.js';
import { marketplaceCheckout } from '../config/marketplaceCheckout.js';
import Product, { listingAvailability, type ProductDocument } from '../models/Product.js';
import Vendor, { availableVendorStatus } from '../models/Vendor.js';
import { sellerCardProjection } from './publicVendors.js';

type ProductFilter = QueryFilter<ProductDocument>;
export const publicCardFields = {
  _id: 1, name: 1, slug: 1, category: 1, price: 1, originalPrice: 1, discount: 1,
  image: 1, unit: 1, stock: 1, isOrganic: 1, rating: 1, reviewCount: 1,
  seller: 1, checkoutAvailable: 1,
} as const;

const publicDetailFields = {
  ...publicCardFields, description: 1, gallery: 1, storage: 1, seoTitle: 1, seoDescription: 1,
  createdAt: 1, updatedAt: 1,
} as const;

export type PublicProduct = Pick<ProductDocument, keyof typeof publicDetailFields & keyof ProductDocument> & {
  seller: { name: string; slug: string; verified: boolean };
  checkoutAvailable: boolean;
};

export function productKey(key: string) {
  return mongoose.isObjectIdOrHexString(key)
    ? { _id: new mongoose.Types.ObjectId(key) }
    : { slug: key.toLowerCase() };
}

/**
 * Filters candidates before looking up their vendor by the indexed registry ID. A missing owner
 * resolves to GreenFarm for legacy data only. The public projection keeps vendor contact,
 * moderation and ownership data out of all downstream reads, including search metadata.
 */
export function publicListings<T = PublicProduct>(filter: ProductFilter = {}, stages: PipelineStage[] = [], location?: RegExp) {
  // Apply stock filters after projection so independent stock quantities can't be inferred.
  const { stock, ...candidates } = filter;
  const legacy = { $eq: ['$publicVendorId', GREENFARM_VENDOR_ID] };
  return Product.aggregate<T>([
    { $match: { $and: [candidates, { $or: [
      { ...greenFarmOwnership, ...listingAvailability(GREENFARM_VENDOR_ID) },
      { publicationStatus: 'published', moderationStatus: 'approved' },
    ] }] } },
    { $set: { publicVendorId: { $ifNull: ['$vendorId', GREENFARM_VENDOR_ID] } } },
    // An array owner could otherwise match several registry rows in an equality lookup.
    { $match: { $expr: { $eq: [{ $type: '$publicVendorId' }, 'objectId'] } } },
    { $lookup: {
      from: Vendor.collection.name, localField: 'publicVendorId', foreignField: '_id', as: 'seller',
      pipeline: [{ $match: { ...availableVendorStatus, ...(location && { location }) } }, { $project: sellerCardProjection }],
    } },
    { $unwind: '$seller' },
    { $project: {
      ...publicDetailFields,
      // Every listing here belongs to a seller open for orders (the join above), so with marketplace checkout on all of them can be bought.
      checkoutAvailable: marketplaceCheckout() ? { $literal: true } : legacy,
      stock: { $cond: [legacy, '$stock', { $cond: [{ $gt: ['$stock', 0] }, 1, 0] }] },
    } },
    ...(stock === undefined ? [] : [{ $match: { stock } }]),
    ...stages,
  ]);
}

export async function publicProduct(key: string) {
  const [product] = await publicListings(productKey(key), [{ $limit: 1 }]);
  return product;
}

export async function countPublicProducts(filter?: ProductFilter) {
  const [result] = await publicListings<{ total: number }>(filter, [{ $count: 'total' }]);
  return result?.total ?? 0;
}
