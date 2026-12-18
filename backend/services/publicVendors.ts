/**
 * Public seller identity for the storefront: the vendor directory, seller profile pages, the seller summary that
 * product cards carry, and SEO metadata. Module: marketplace discovery (Phases 7 and 8).
 * Called by controllers/vendorController.ts (GET /api/vendors, /api/vendors/:slug/profile and
 * /api/vendors/:slug/categories, all public with no sign-in), by services/publicCatalogue.ts (seller projection) and
 * by services/seo.ts.
 * Security boundary: every read starts from availableVendorStatus, so pending, rejected, suspended, paused and
 * unfinished sellers never appear. Responses are built from allowlisted fields only: contact details, registration
 * data, review notes, ownership and the vendor's database ID never leave this module. Product previews and
 * category counts use the same listing rules as the public catalogue (published and approved; for GreenFarm, also
 * older products saved before ownership existed).
 */
import type { QueryFilter, Types } from 'mongoose';
import Vendor, { availableVendorStatus, vendorSlug } from '../models/Vendor.js';
import Product, { listingAvailability, type ProductDocument } from '../models/Product.js';
import { GREENFARM_VENDOR_ID, ownedByVendor } from '../config/vendorOwnership.js';

export const sellerCardProjection = {
  _id: 0, slug: 1, name: 1,
  verified: { $eq: [{ $ifNull: ['$administration.verificationStatus', ''] }, 'verified'] },
} as const;

const directoryProjection = {
  ...sellerCardProjection,
  description: 1, logo: 1, location: 1, businessCategory: 1,
  // GreenFarm is the marketplace's own store; the profile describes it differently from independent sellers.
  official: { $eq: ['$_id', GREENFARM_VENDOR_ID] },
} as const;

/** How many product photos a directory card shows. Small and fixed, so a directory page stays cheap. */
export const PREVIEWS_PER_VENDOR = 3;
/** Upper bound on category chips for one seller; a profile never needs more and the response stays small. */
const MAX_VENDOR_CATEGORIES = 30;

export interface ProductPreview {
  _id: Types.ObjectId;
  name: string;
  slug?: string;
  image: string;
}

export interface PublicVendor {
  slug: string;
  name: string;
  verified: boolean;
  official: boolean;
  description?: string;
  logo?: string;
  coverImage?: string;
  location?: string;
  businessCategory?: string;
  /** When the seller joined GreenFarm; profile only. */
  joinedAt?: Date;
  /** Directory only: a few in-stock listings to preview the seller's range. */
  products?: ProductPreview[];
}

/** Turns bounded visitor text into a literal match for public business names and locations. */
export const publicVendorText = (value: string) =>
  new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

/**
 * Public listings owned by one seller, for previews and category counts.
 * Mirrors publicCatalogue's eligibility: the owner must be exactly this vendor (GreenFarm also owns older products
 * with no vendorId), the listing must be published and approved, and an array-valued vendorId is never accepted.
 * The vendor itself must already be known to be available; callers only pass IDs read with availableVendorStatus.
 * @param vendorId a vendor ID from a trusted registry read, never from the request.
 */
function publicListingsOf(vendorId: Types.ObjectId): QueryFilter<ProductDocument> {
  return { $and: [ownedByVendor(vendorId), { vendorId: { $not: { $type: 'array' as const } } }], ...listingAvailability(vendorId) };
}

/**
 * Up to PREVIEWS_PER_VENDOR in-stock listings for each vendor, newest first.
 * One small query per vendor, run in parallel: each uses the { vendorId, createdAt } index and stops after a few
 * rows, so the cost stays flat however many products a seller has. (A single aggregation over all of the page's
 * vendors would have to read every product of every vendor on the page before keeping three of each.)
 * Returns only the fields a thumbnail needs: no price, stock, moderation or ownership data.
 * @param vendorIds trusted IDs of vendors on the current directory page (at most the page limit).
 * @returns a map from vendor ID (string) to its previews; vendors with no in-stock listings get an empty list.
 */
async function productPreviews(vendorIds: Types.ObjectId[]) {
  const rows = await Promise.all(vendorIds.map(vendorId => Product.find({ ...publicListingsOf(vendorId), stock: { $gt: 0 } })
    .sort({ createdAt: -1, _id: -1 })
    .limit(PREVIEWS_PER_VENDOR)
    .select('name slug image')
    .lean<ProductPreview[]>()));
  return new Map(vendorIds.map((vendorId, index) => [String(vendorId), rows[index]!]));
}

/**
 * Looks up an available seller by its public slug. Returns undefined for an invalid slug or a seller that is not
 * publicly visible, so callers answer 404 without revealing whether a hidden seller exists.
 * The internal _id is returned separately and is never part of the public object.
 */
async function findPublicVendor(slug: string) {
  if (slug.length > 60 || !vendorSlug.test(slug)) return undefined;
  const [row] = await Vendor.aggregate<PublicVendor & { vendorId: Types.ObjectId }>([
    { $match: { slug, ...availableVendorStatus } },
    { $project: { ...directoryProjection, coverImage: 1, joinedAt: '$createdAt', vendorId: '$_id' } },
  ]);
  if (!row) return undefined;
  const { vendorId, ...vendor } = row;
  return { vendorId, vendor: vendor as PublicVendor };
}

/** The public profile of one seller, or undefined when it is missing or hidden. Used by the profile API and SEO. */
export async function publicVendorProfile(slug: string) {
  return (await findPublicVendor(slug))?.vendor;
}

/**
 * Everything the seller profile page needs in one response: the public profile and the categories the seller
 * lists in, with how many public listings each has (most-used first), for its "shop by category" chips.
 * The category count reads Product with the vendor's ownership predicate first, so the { vendorId, ... } index
 * narrows the scan to this seller's products. Category names are resolved by the storefront from the global list.
 * @returns undefined when the seller is missing or hidden (the caller answers 404).
 */
export async function publicVendorPage(slug: string) {
  const found = await findPublicVendor(slug);
  if (!found) return undefined;
  const groups = await Product.aggregate<{ _id: string; count: number }>([
    { $match: publicListingsOf(found.vendorId) },
    { $group: { _id: '$category', count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
    { $limit: MAX_VENDOR_CATEGORIES },
  ]);
  return { vendor: found.vendor, categories: groups.map(group => ({ slug: group._id, count: group.count })) };
}

/**
 * Bounded seller directory, newest sellers first, with product previews.
 * Reads one extra vendor to tell whether another page exists, then fetches previews for the vendors on this page
 * only. The vendor ID is used internally to fetch previews and removed before the response.
 * @param name optional literal business-name filter (already trimmed and length-limited by the controller).
 * @param independent true to leave out GreenFarm's own store (the home page's "newest sellers").
 */
export async function browsePublicVendors({ name, independent, page, limit }: {
  name?: string; independent?: boolean; page: number; limit: number;
}) {
  const rows = await Vendor.aggregate<PublicVendor & { vendorId: Types.ObjectId }>([
    { $match: {
      ...availableVendorStatus,
      ...(name && { name: publicVendorText(name) }),
      ...(independent && { _id: { $ne: GREENFARM_VENDOR_ID } }),
    } },
    { $sort: { createdAt: -1, _id: -1 } },
    { $skip: (page - 1) * limit }, { $limit: limit + 1 },
    { $project: { ...directoryProjection, vendorId: '$_id' } },
  ]);
  const onPage = rows.slice(0, limit);
  const previews = await productPreviews(onPage.map(row => row.vendorId));
  const vendors = onPage.map(({ vendorId, ...vendor }) => ({ ...vendor, products: previews.get(String(vendorId)) ?? [] }));
  return { vendors, hasNext: rows.length > limit };
}
