/**
 * Public product reads share one eligibility rule and one allowlist for product data.
 * checkoutAvailable is true for GreenFarm's own listings, and for every public listing once marketplace checkout is
 * switched on (Phase 11, config/marketplaceCheckout.ts).
 * Stock (since 2026-12-22, the owner's decision): every listing shows its real stock, the number the seller entered
 * less what orders have taken, for GreenFarm and independent sellers alike. `unitStock` is the stock of the option
 * whose price and unit a card shows, so a card never adds several sizes together.
 *
 * Phase 16 (query performance): which sellers are open is read first, from the small vendor registry, and goes into
 * the first $match as their IDs. MongoDB can then filter, sort and page products on the product indexes, and the
 * seller join runs only for the page being returned (12 lookups instead of one per matching listing).
 * - publicListings: listings as shoppers see them. `order` stages (sort, skip, limit) run before the join.
 * - publicListingSummary / countPublicProducts: counts and groups over the same listings, with no join at all.
 * The join still applies the seller availability rule, so a seller closed a moment ago drops out of the page too.
 * See backend/DATABASE_INDEXES.md for the measurements.
 *
 * Pre-orders: an option on pre-order shows its own price, no stock, and `preorder`: the expected dates, the note, its
 * state now (open, upcoming, closed or full) and, when few are left, how many. How many were sold, what is on its way
 * and why a seller was stopped stay private. Cards get `preorder` for the option whose price they show.
 */
import mongoose, { type PipelineStage, type QueryFilter } from 'mongoose';
import { GREENFARM_VENDOR_ID, greenFarmOwnership } from '../config/vendorOwnership.js';
import { marketplaceCheckout } from '../config/marketplaceCheckout.js';
import { preorderPolicy } from '../config/preorderPolicy.js';
import type { Availability } from '../models/preorderOptions.js';
import Product, { listingAvailability, type ProductDocument } from '../models/Product.js';
import Vendor, { availableVendorStatus } from '../models/Vendor.js';
import { sellerCardProjection } from './publicVendors.js';
import { sameText } from '../config/filledIndex.js';

type ProductFilter = QueryFilter<ProductDocument>;
export const publicCardFields = {
  _id: 1, name: 1, slug: 1, category: 1, price: 1, originalPrice: 1, discount: 1,
  image: 1, unit: 1, stock: 1, isOrganic: 1, rating: 1, reviewCount: 1,
  // How many selling options can be chosen, and whether their prices differ ("From GH₵20").
  optionCount: 1, priceVaries: 1,
  // The stock of the option the card shows (its unit and price), not the total of every size.
  unitStock: 1,
  // Set when nothing is in stock but an option can be pre-ordered.
  preorder: 1,
  seller: 1, checkoutAvailable: 1,
} as const;

const publicDetailFields = {
  ...publicCardFields, variants: 1, description: 1, gallery: 1, storage: 1, seoTitle: 1, seoDescription: 1,
  createdAt: 1, updatedAt: 1,
} as const;

/** A pre-order as shoppers see it. "paused" (by the seller or GreenFarm) reads as closed. */
export interface PublicPreorder {
  state: 'open' | 'upcoming' | 'closed' | 'full';
  expectedFrom: Date; expectedTo?: Date; opensAt?: Date; closesAt: Date; perCustomer: number; note?: string;
  /** Only when few are left. */
  placesLeft?: number;
}
/** A selling option as shoppers see it: never its SKU. `stock` is what can be bought now. */
export interface PublicOption {
  _id: mongoose.Types.ObjectId; label: string; sellingUnit?: string; packageQuantity?: number; measurementUnit?: string; approximate?: boolean;
  itemCount?: number; itemUnit?: string; sizeName?: string;
  price: number; originalPrice: number; discount: number; stock: number;
  availability?: Availability; preorder?: PublicPreorder;
}
export type PublicProduct = Omit<Pick<ProductDocument, keyof typeof publicDetailFields & keyof ProductDocument>, 'variants'> & {
  /** The options on sale; one, made from the product's own unit and price, when it has no saved options. */
  variants: PublicOption[];
  optionCount: number;
  priceVaries: boolean;
  /** Stock of the option whose price and unit the card shows. */
  unitStock: number;
  preorder?: PublicPreorder;
  seller: { name: string; slug: string; verified: boolean };
  checkoutAvailable: boolean;
};

/** Products whose name or description has these words, for ?q= (at most 100 characters); null without any. */
export function searchFilter(q: string): ProductFilter | null {
  const search = q.trim().slice(0, 100);
  if (!search) return null;
  const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  return { $or: [{ name: pattern }, { description: pattern }] };
}

export function productKey(key: string) {
  return mongoose.isObjectIdOrHexString(key)
    ? { _id: new mongoose.Types.ObjectId(key) }
    : { slug: sameText(key.toLowerCase()) };
}

/** A missing owner is GreenFarm (legacy data). */
const legacy = { $eq: [{ $ifNull: ['$vendorId', GREENFARM_VENDOR_ID] }, GREENFARM_VENDOR_ID] };
/** The options on sale (one implied option for a product without saved ones), joined to each public product as `onSale`. */
const optionsOnSale: PipelineStage.Set = { $set: { onSale: { $cond: [
  { $gt: [{ $size: { $ifNull: ['$variants', []] } }, 0] },
  { $filter: { input: '$variants', as: 'option', cond: { $ne: ['$$option.isActive', false] } } },
  [{ _id: '$_id', label: '$unit', price: '$price', originalPrice: '$originalPrice', discount: '$discount', stock: '$stock' }],
] } } };
const onPreorder = { $eq: ['$$option.availability', 'pre-order'] };
const ownPrice = { $and: [onPreorder, { $ne: [{ $ifNull: ['$$option.preorder.price', null] }, null] }] };
const optionPrice = { $cond: [ownPrice, '$$option.preorder.price', '$$option.price'] };
/** Stock that can be bought now: none for an option on pre-order or marked unavailable (models/preorderOptions.ts sellableStock). */
const optionStock = { $cond: [{ $eq: [{ $ifNull: ['$$option.availability', 'in-stock'] }, 'in-stock'] }, '$$option.stock', 0] };
const places = { $subtract: ['$$option.preorder.limit', '$$option.preorder.reserved'] };
/** models/preorderOptions.ts preorderState, inside MongoDB. `stopped`: the sellers GreenFarm stopped. */
const publicPreorder = (stopped: mongoose.Types.ObjectId[], now: Date) => ({ $cond: [onPreorder, {
  state: { $switch: { branches: [
    { case: { $or: ['$$option.preorder.paused', { $lt: ['$$option.preorder.closesAt', now] }, { $in: ['$publicVendorId', stopped] }] }, then: 'closed' },
    { case: { $gt: ['$$option.preorder.opensAt', now] }, then: 'upcoming' },
    { case: { $lte: [places, 0] }, then: 'full' },
  ], default: 'open' } },
  expectedFrom: '$$option.preorder.expectedFrom', expectedTo: '$$option.preorder.expectedTo', opensAt: '$$option.preorder.opensAt',
  closesAt: '$$option.preorder.closesAt', perCustomer: '$$option.preorder.perCustomer', note: '$$option.preorder.note',
  placesLeft: { $cond: [{ $and: [{ $gt: [places, 0] }, { $lte: [places, preorderPolicy.showPlacesBelow] }] }, places, '$$REMOVE'] },
}, '$$REMOVE'] });
const publicOptions = (stopped: mongoose.Types.ObjectId[], now: Date) => ({ $map: { input: '$onSale', as: 'option', in: {
  _id: '$$option._id', label: '$$option.label', sellingUnit: '$$option.sellingUnit', packageQuantity: '$$option.packageQuantity',
  measurementUnit: '$$option.measurementUnit', approximate: '$$option.approximate', itemCount: '$$option.itemCount', itemUnit: '$$option.itemUnit', sizeName: '$$option.sizeName', price: optionPrice,
  originalPrice: { $cond: [ownPrice, optionPrice, { $ifNull: ['$$option.originalPrice', '$$option.price'] }] }, discount: { $cond: [ownPrice, 0, { $ifNull: ['$$option.discount', 0] }] },
  stock: optionStock,
  availability: { $ifNull: ['$$option.availability', '$$REMOVE'] }, preorder: publicPreorder(stopped, now),
} } });
// An array owner could otherwise match several registry rows; the schema never writes one.
const notArray = { $not: { $type: 'array' } };

/**
 * The stages that keep only listings shoppers may see: published and approved (GreenFarm's legacy listings with no
 * status count as both) and owned by a seller open for orders. Reads the open sellers' IDs (Vendor, _id only),
 * optionally only those whose location matches. Every condition, stock included, is in the first (indexed) $match.
 */
async function visibleListings(filter: ProductFilter, location?: RegExp): Promise<{ stages: PipelineStage[]; stopped: mongoose.Types.ObjectId[] }> {
  const open = await Vendor.find({ ...availableVendorStatus, ...(location && { location }) }).select('_id preordersSuspended.at').lean();
  const greenFarmOpen = open.some(({ _id }) => _id.equals(GREENFARM_VENDOR_ID));
  const sellers = open.flatMap(({ _id }) => (_id.equals(GREENFARM_VENDOR_ID) ? [] : [_id]));
  const owners = [
    ...(greenFarmOpen ? [{ vendorId: { ...greenFarmOwnership.vendorId, ...notArray }, ...listingAvailability(GREENFARM_VENDOR_ID) }] : []),
    ...(sellers.length ? [{ vendorId: { $in: sellers, ...notArray }, publicationStatus: 'published', moderationStatus: 'approved' }] : []),
  ];
  const stages: PipelineStage[] = [
    { $match: { $and: [filter, owners.length ? { $or: owners } : { _id: { $in: [] } }] } },
  ];
  // Sellers GreenFarm stopped from taking pre-orders, for publicPreorder.
  return { stages, stopped: open.flatMap((vendor) => (vendor.preordersSuspended ? [vendor._id] : [])) };
}

/**
 * Listings as shoppers see them, with the seller card and only public fields.
 * @param filter product conditions (category, price, search, stock and so on).
 * @param stages run on the public documents (projections and similar).
 * @param location only sellers whose location matches.
 * @param order run before the seller join on the raw listing (sort, skip, limit): they must not read seller or
 *   checkoutAvailable. A sort here can use a product index.
 */
export async function publicListings<T = PublicProduct>(filter: ProductFilter = {}, stages: PipelineStage[] = [], location?: RegExp, order: PipelineStage[] = []) {
  const { stages: visible, stopped } = await visibleListings(filter, location);
  return Product.aggregate<T>([
    ...visible,
    ...order,
    { $set: { publicVendorId: { $ifNull: ['$vendorId', GREENFARM_VENDOR_ID] } } },
    { $lookup: {
      from: Vendor.collection.name, localField: 'publicVendorId', foreignField: '_id', as: 'seller',
      pipeline: [{ $match: { ...availableVendorStatus, ...(location && { location }) } }, { $project: sellerCardProjection }],
    } },
    { $unwind: '$seller' },
    optionsOnSale,
    { $set: { shown: publicOptions(stopped, new Date()) } },
    { $project: {
      ...publicDetailFields,
      variants: '$shown',
      optionCount: { $size: '$onSale' },
      priceVaries: { $ne: [{ $min: '$shown.price' }, { $max: '$shown.price' }] },
      // The option the card shows has the listing's unit and price (models/productOptions.ts summaryOf).
      unitStock: { $ifNull: [{ $first: { $map: {
        input: { $filter: { input: '$shown', as: 'option', cond: { $and: [{ $eq: ['$$option.label', '$unit'] }, { $eq: ['$$option.price', '$price'] }] } } },
        as: 'option', in: '$$option.stock',
      } } }, '$stock'] },
      // The pre-order behind the card's price, when nothing is in stock: an open one first.
      preorder: { $cond: [{ $gt: ['$stock', 0] }, '$$REMOVE', { $let: {
        vars: { open: { $filter: { input: '$shown', as: 'option', cond: { $eq: ['$$option.preorder.state', 'open'] } } }, any: { $filter: { input: '$shown', as: 'option', cond: { $eq: ['$$option.availability', 'pre-order'] } } } },
        in: { $ifNull: [{ $first: '$$open.preorder' }, { $first: '$$any.preorder' }] },
      } }] },
      // Every listing here belongs to a seller open for orders (the join above), so with marketplace checkout on all of them can be bought.
      checkoutAvailable: marketplaceCheckout() ? { $literal: true } : legacy,
    } },
    ...stages,
  ]);
}

/**
 * Counts and groups over the listings shoppers may see, without joining sellers. The stages read the raw listing,
 * so they must only output public facts (counts, categories, discounts, pictures), never stock.
 */
export async function publicListingSummary<T>(filter: ProductFilter, stages: PipelineStage[], location?: RegExp) {
  return Product.aggregate<T>([...(await visibleListings(filter, location)).stages, ...stages]);
}

export async function publicProduct(key: string) {
  const [product] = await publicListings(productKey(key), [], undefined, [{ $limit: 1 }]);
  return product;
}

/** How many listings shoppers see for `filter` (optionally only from sellers whose location matches). */
export async function countPublicProducts(filter: ProductFilter = {}, location?: RegExp) {
  const [result] = await publicListingSummary<{ total: number }>(filter, [{ $count: 'total' }], location);
  return result?.total ?? 0;
}
