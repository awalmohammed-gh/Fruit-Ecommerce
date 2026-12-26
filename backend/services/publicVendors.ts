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
 * The directory view adds filters (category, location, minimum rating) and sorts; the home view returns at most four
 * sellers. Both add catalogueStats (public listing count, product reviews and their average rating) per seller.
 * The profile (publicVendorPage) adds the same catalogueStats, for the product page's "Sold by" card.
 * Vendors page redesign: the directory view also returns pages (how many pages the filtered list fills), counted in
 * the same aggregation as the page itself ($facet), so the storefront can show numbered pages.
 * Vendors page redesign 2 (2026-12-26): the directory also returns total (how many stores match, for "Showing N
 * stores"), and its search finds a store by its name, its business category, or what it sells: a public listing
 * whose name or category matches (sellersSelling). Other views still match the business name only.
 * Phase 10 step 4: publicVendorsInOrder returns the featured sellers (services/featured.ts) as directory cards, in the
 * admin's order, starting from the same availableVendorStatus rule, so a hidden seller drops out on its own.
 * Every filter value is validated by the controller before it reaches a query.
 */
import type { PipelineStage, QueryFilter, Types } from "mongoose";
import Category from "../models/Category.js";
import Vendor, { availableVendorStatus, vendorSlug } from "../models/Vendor.js";
import { standingOf, type PublicStanding } from "./vendorStanding.js";
import Product, {
  listingAvailability,
  type ProductDocument,
} from "../models/Product.js";
import {
  GREENFARM_VENDOR_ID,
  ownedByVendor,
} from "../config/vendorOwnership.js";

export const sellerCardProjection = {
  _id: 0,
  slug: 1,
  name: 1,
  verified: {
    $eq: [{ $ifNull: ["$administration.verificationStatus", ""] }, "verified"],
  },
} as const;

const directoryProjection = {
  ...sellerCardProjection,
  description: 1,
  logo: 1,
  location: 1,
  businessCategory: 1,
  // GreenFarm is the marketplace's own store; the profile describes it differently from independent sellers.
  official: { $eq: ["$_id", GREENFARM_VENDOR_ID] },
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
  /** Totals across the seller's public product listings. */
  catalogueStats?: {
    productCount: number;
    reviewCount: number;
    rating: number;
  };
  /** Profile only: followers and seller scores (services/vendorStanding.ts). */
  standing?: PublicStanding;
}

/** Turns bounded visitor text into a literal match for public business names and locations. */
export const publicVendorText = (value: string) =>
  new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

/**
 * Public listings owned by one seller, for previews and category counts.
 * Mirrors publicCatalogue's eligibility: the owner must be exactly this vendor (GreenFarm also owns older products
 * with no vendorId), the listing must be published and approved, and an array-valued vendorId is never accepted.
 * The vendor itself must already be known to be available; callers only pass IDs read with availableVendorStatus.
 * @param vendorId a vendor ID from a trusted registry read, never from the request.
 */
function publicListingsOf(
  vendorId: Types.ObjectId,
): QueryFilter<ProductDocument> {
  return {
    $and: [
      ownedByVendor(vendorId),
      { vendorId: { $not: { $type: "array" as const } } },
    ],
    ...listingAvailability(vendorId),
  };
}

/**
 * The directory's search by product: the sellers with a public listing whose name, category slug or category name
 * contains the visitor's words ("tomatoes", "fruits"). Independent sellers' listings must be published and approved
 * (listingAvailability) and owned by exactly one vendor; GreenFarm's own store also counts its older listings saved
 * before ownership existed. Only IDs come back, and the caller still keeps just the public sellers among them.
 * @param text the literal, case-insensitive pattern from publicVendorText (bounded by the controller).
 */
async function sellersSelling(text: RegExp) {
  const slugs = await Category.distinct("slug", { name: text });
  const matching = { $or: [{ name: text }, { category: text }, ...(slugs.length ? [{ category: { $in: slugs } }] : [])] };
  const [independent, greenfarm] = await Promise.all([
    Product.distinct("vendorId", {
      ...matching,
      vendorId: { $type: "objectId" as const },
      publicationStatus: "published",
      moderationStatus: "approved",
    }),
    Product.exists({ $and: [matching, publicListingsOf(GREENFARM_VENDOR_ID)] }),
  ]);
  return greenfarm ? [...independent, GREENFARM_VENDOR_ID] : independent;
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
  const rows = await Promise.all(
    vendorIds.map((vendorId) =>
      Product.find({ ...publicListingsOf(vendorId), stock: { $gt: 0 } })
        .sort({ createdAt: -1, _id: -1 })
        .limit(PREVIEWS_PER_VENDOR)
        .select("name slug image")
        .lean<ProductPreview[]>(),
    ),
  );
  return new Map(
    vendorIds.map((vendorId, index) => [String(vendorId), rows[index]!]),
  );
}

const catalogueTotals = {
  productCount: { $sum: 1 },
  reviewCount: { $sum: { $ifNull: ["$reviewCount", 0] } },
  ratingPoints: {
    $sum: {
      $multiply: [
        { $ifNull: ["$rating", 0] },
        { $ifNull: ["$reviewCount", 0] },
      ],
    },
  },
};

/** Public listing count, product reviews and their average rating for one seller (also used by the admin, Phase 14). */
export async function catalogueStats(vendorId: Types.ObjectId) {
  const [totals] = await Product.aggregate<{
    productCount: number;
    reviewCount: number;
    ratingPoints: number;
  }>([
    { $match: publicListingsOf(vendorId) },
    { $group: { _id: null, ...catalogueTotals } },
  ]);
  return {
    productCount: totals?.productCount ?? 0,
    reviewCount: totals?.reviewCount ?? 0,
    rating: totals?.reviewCount ? totals.ratingPoints / totals.reviewCount : 0,
  };
}

export interface VendorDirectoryFilters {
  category: string;
  location: string;
  minRating: number;
  sort: "recommended" | "rating" | "name" | "newest";
}

/** Apply listing filters before pagination, using the same public ownership and publication rules as the profile. */
function directoryListingStages({
  category,
  minRating,
}: VendorDirectoryFilters): PipelineStage[] {
  return [
    {
      $lookup: {
        from: Product.collection.name,
        let: { owner: "$_id" },
        as: "totals",
        pipeline: [
          {
            $match: {
              $or: [
                {
                  ...publicListingsOf(GREENFARM_VENDOR_ID),
                  $expr: { $eq: ["$$owner", GREENFARM_VENDOR_ID] },
                },
                // Independent sellers: listingAvailability's rule. $expr $eq is a strict comparison, so (unlike a
                // plain vendorId match) an array vendorId never matches: the same guard as publicListingsOf.
                {
                  publicationStatus: "published",
                  moderationStatus: "approved",
                  $expr: { $eq: ["$vendorId", "$$owner"] },
                },
              ],
            },
          },
          {
            $group: {
              _id: null,
              ...catalogueTotals,
              ...(category && {
                categoryCount: {
                  $sum: { $cond: [{ $eq: ["$category", category] }, 1, 0] },
                },
              }),
            },
          },
          {
            $project: {
              _id: 0,
              productCount: 1,
              reviewCount: 1,
              categoryCount: 1,
              rating: {
                $cond: [
                  { $gt: ["$reviewCount", 0] },
                  { $divide: ["$ratingPoints", "$reviewCount"] },
                  0,
                ],
              },
            },
          },
        ],
      },
    },
    {
      $set: {
        catalogueStats: {
          $ifNull: [
            { $first: "$totals" },
            { productCount: 0, reviewCount: 0, rating: 0 },
          ],
        },
      },
    },
    {
      $match: {
        ...(category && { "catalogueStats.categoryCount": { $gt: 0 } }),
        ...(minRating > 0 && { "catalogueStats.rating": { $gte: minRating } }),
      },
    },
    { $unset: ["totals", "catalogueStats.categoryCount"] },
  ];
}

/**
 * Looks up an available seller by its public slug. Returns undefined for an invalid slug or a seller that is not
 * publicly visible, so callers answer 404 without revealing whether a hidden seller exists.
 * The internal _id is returned separately and is never part of the public object.
 */
async function findPublicVendor(slug: string) {
  if (slug.length > 60 || !vendorSlug.test(slug)) return undefined;
  const [row] = await Vendor.aggregate<
    PublicVendor & { vendorId: Types.ObjectId }
  >([
    { $match: { slug, ...availableVendorStatus } },
    {
      $project: {
        ...directoryProjection,
        coverImage: 1,
        joinedAt: "$createdAt",
        vendorId: "$_id",
      },
    },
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
 * The vendor also carries catalogueStats (listing count, reviews and their average rating), worked out the way the
 * directory does, which the product page's "Sold by" card shows, and standing: its follower count and seller scores
 * (services/vendorStanding.ts; one read by ID, worked out from orders only the first time or in the background).
 * The category count reads Product with the vendor's ownership predicate first, so the { vendorId, ... } index
 * narrows the scan to this seller's products. Category names are resolved by the storefront from the global list.
 * @returns undefined when the seller is missing or hidden (the caller answers 404).
 */
export async function publicVendorPage(slug: string) {
  const found = await findPublicVendor(slug);
  if (!found) return undefined;
  const [[summary], stats] = await Promise.all([Product.aggregate<{
    categories: { _id: string; count: number }[];
    totals: { count: number }[];
  }>([
    { $match: publicListingsOf(found.vendorId) },
    { $group: { _id: "$category", count: { $sum: 1 } } },
    {
      $facet: {
        categories: [
          { $sort: { count: -1, _id: 1 } },
          { $limit: MAX_VENDOR_CATEGORIES },
        ],
        totals: [{ $group: { _id: null, count: { $sum: "$count" } } }],
      },
    },
  ]), catalogueStats(found.vendorId)]);
  const standing = await standingOf(found.vendorId, stats);
  return {
    vendor: { ...found.vendor, catalogueStats: stats, standing },
    categories: (summary?.categories ?? []).map((group) => ({
      slug: group._id,
      count: group.count,
    })),
    productCount: summary?.totals[0]?.count ?? 0,
  };
}

/**
 * Directory cards for a short list of sellers, in the order given (the featured sellers, Phase 10 step 4).
 * Starts from availableVendorStatus like every public read here, so sellers that are not public are left out
 * silently. Each card has the cover photo, catalogue totals and product previews, so it suits both the home page's
 * vendor cards and the directory's VendorCard. The vendor ID is used internally and removed before returning.
 * @param vendorIds trusted IDs from the saved featured list (at most six), never from the request.
 */
export async function publicVendorsInOrder(vendorIds: Types.ObjectId[]): Promise<PublicVendor[]> {
  if (!vendorIds.length) return [];
  const rows = await Vendor.aggregate<PublicVendor & { vendorId: Types.ObjectId }>([
    { $match: { _id: { $in: vendorIds }, ...availableVendorStatus } },
    { $project: { ...directoryProjection, coverImage: 1, vendorId: "$_id" } },
  ]);
  const position = new Map(vendorIds.map((vendorId, index) => [String(vendorId), index]));
  rows.sort((a, b) => position.get(String(a.vendorId))! - position.get(String(b.vendorId))!);
  const previews = await productPreviews(rows.map((row) => row.vendorId));
  return Promise.all(rows.map(async ({ vendorId, ...vendor }) => ({
    ...vendor,
    catalogueStats: await catalogueStats(vendorId),
    products: previews.get(String(vendorId)) ?? [],
  })));
}

/**
 * Bounded seller directory, newest sellers first, with product previews.
 * Reads one extra vendor to tell whether another page exists, then fetches previews for the vendors on this page
 * only. The vendor ID is used internally to fetch previews and removed before the response.
 * @param name optional literal search (already trimmed and length-limited by the controller): the business name,
 * or in the directory also the business category and what the store sells (sellersSelling).
 * @param independent true to leave out GreenFarm's own store.
 * @param home the home page's vendor section: cover photos and catalogue totals, no product previews.
 * @param directory the directory's validated filters and sort; also returns the list of seller locations.
 * @returns the page of public sellers (never their database IDs), whether there is a next page and, for the
 * directory, how many stores match (total) and how many pages they fill (pages, at least 1).
 */
export async function browsePublicVendors({
  name,
  independent,
  page,
  limit,
  home,
  directory,
}: {
  name?: string;
  independent?: boolean;
  page: number;
  limit: number;
  home?: boolean;
  directory?: VendorDirectoryFilters;
}) {
  const needsListingStages =
    directory &&
    (directory.category || directory.minRating || directory.sort === "rating");
  const newest = { createdAt: -1, _id: -1 } as const;
  const sort =
    directory?.sort === "name"
      ? ({ name: 1, _id: 1 } as const)
      : directory?.sort === "rating"
        ? ({
            "catalogueStats.rating": -1,
            "catalogueStats.reviewCount": -1,
            ...newest,
          } as const)
        : directory?.sort === "recommended"
          ? ({ verified: -1, official: -1, ...newest } as const)
          : newest;
  type Row = PublicVendor & { vendorId: Types.ObjectId };
  const text = name ? publicVendorText(name) : undefined;
  const searched = text && (directory
    ? { $or: [{ name: text }, { businessCategory: text }, { _id: { $in: await sellersSelling(text) } }] }
    : { name: text });
  // Which sellers qualify: public status, the search, location and (when needed) listing filters.
  const matchStages: PipelineStage[] = [
    {
      $match: {
        ...availableVendorStatus,
        ...searched,
        ...(independent && { _id: { $ne: GREENFARM_VENDOR_ID } }),
        ...(directory?.location && { location: directory.location }),
      },
    },
    ...(needsListingStages ? directoryListingStages(directory) : []),
  ];
  // The requested page of them, plus one extra row to tell whether another page exists.
  const pageStages: PipelineStage.FacetPipelineStage[] = [
    ...(directory?.sort === "recommended"
      ? [
          {
            $set: {
              verified: directoryProjection.verified,
              official: directoryProjection.official,
            },
          },
        ]
      : []),
    { $sort: sort },
    { $skip: (page - 1) * limit },
    { $limit: limit + 1 },
    {
      $project: {
        ...directoryProjection,
        ...((home || directory) && { coverImage: 1 }),
        ...(needsListingStages && { catalogueStats: 1 }),
        vendorId: "$_id",
      },
    },
  ];
  const [{ rows, total }, locations] = await Promise.all([
    directory
      ? // One aggregation pass returns the page and the count of every qualifying seller.
        Vendor.aggregate<{ rows: Row[]; total: { count: number }[] }>([
          ...matchStages,
          { $facet: { rows: pageStages, total: [{ $count: "count" }] } },
        ]).then(([result]) => ({
          rows: result?.rows ?? [],
          total: result?.total[0]?.count ?? 0,
        }))
      : Vendor.aggregate<Row>([...matchStages, ...pageStages]).then((rows) => ({
          rows,
          total: 0,
        })),
    directory
      ? Vendor.distinct("location", {
          ...availableVendorStatus,
          location: { $type: "string", $ne: "" },
        })
      : undefined,
  ]);
  const onPage = rows.slice(0, limit);
  if (home) {
    const vendors = await Promise.all(
      onPage.map(async ({ vendorId, ...vendor }) => ({
        ...vendor,
        catalogueStats: await catalogueStats(vendorId),
      })),
    );
    return { vendors, hasNext: rows.length > limit };
  }
  const [previews, summaries] = await Promise.all([
    productPreviews(onPage.map((row) => row.vendorId)),
    Promise.all(
      onPage.map(async ({ vendorId, ...vendor }) => ({
        ...vendor,
        ...(directory && {
          catalogueStats:
            vendor.catalogueStats ?? (await catalogueStats(vendorId)),
        }),
      })),
    ),
  ]);
  const vendors = summaries.map((vendor, index) => ({
    ...vendor,
    products: previews.get(String(onPage[index]!.vendorId)) ?? [],
  }));
  return {
    vendors,
    hasNext: rows.length > limit,
    ...(directory && { total, pages: Math.max(1, Math.ceil(total / limit)) }),
    ...(locations && {
      locations: locations.sort((a, b) => a.localeCompare(b, "en-GH")),
    }),
  };
}
