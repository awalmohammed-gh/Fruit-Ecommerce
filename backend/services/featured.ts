/**
 * Featured sellers (Phase 10 step 4). Module: marketplace curation.
 * The admin picks up to FEATURED_LIMITS.sellers sellers, in order; the list is stored as IDs on the single SiteContent
 * document (models/SiteContent.ts, `featured.sellers`), never on the seller records, so featuring can't change a
 * seller's business details.
 * Featured PRODUCTS were removed on 2026-12-22: the home page's paid Sponsored Products (services/boosts.ts) took their
 * place, so only paid boosts are presented as advertising. The old product list stays in the database untouched
 * (`featured.products`): nothing reads or writes it any more.
 * Called by controllers/featuredController.ts: the public read (GET /api/content/featured/sellers) and the admin page
 * (GET and PUT /api/admin/marketplace/featured, marketplace:manage).
 * Security and vendor isolation:
 * - Shoppers only ever get sellers the store already shows (publicVendorsInOrder). A seller that is suspended or paused
 *   drops out on its own, and comes back if it opens again.
 * - Slugs from the request are only lookup keys: each one is checked against the database, and a new addition must be
 *   open in the store right now. Sellers already on the list may stay while hidden, so a short suspension doesn't lose
 *   the admin's order.
 * - Saves are conditional on the version the admin loaded (featured.updatedAt), so two admins can't overwrite each
 *   other without noticing, and each save records who made it and when.
 */
import type { Types } from 'mongoose';
import { recordOperation } from '../models/PlatformOperation.js';
import SiteContent from '../models/SiteContent.js';
import Vendor, { availableVendorStatus, vendorSlug } from '../models/Vendor.js';
import { HttpError } from '../middleware/errors.js';
import { siteContent } from './content.js';
import { publicVendorsInOrder } from './publicVendors.js';

export const FEATURED_LIMITS = { sellers: 6 } as const;

/** The saved list (empty on a database that has never featured anything). */
async function savedList() {
  const { featured } = await siteContent();
  return {
    sellers: (featured?.sellers ?? []) as Types.ObjectId[],
    updatedBy: featured?.updatedBy ?? '',
    updatedAt: featured?.updatedAt ?? null,
  };
}

const inOrder = <T>(ids: Types.ObjectId[], rows: T[], key: (row: T) => unknown) => {
  const position = new Map(ids.map((itemId, index) => [String(itemId), index]));
  return rows.filter((row) => position.has(String(key(row))))
    .sort((a, b) => position.get(String(key(a)))! - position.get(String(key(b)))!);
};

/** The featured sellers shoppers may see, as directory cards (public fields only), in the admin's order. */
export async function featuredSellers() {
  return publicVendorsInOrder((await savedList()).sellers);
}

/**
 * The admin's view of the list: every saved seller, including those shoppers can't see right now (marked live:
 * false), so the admin can tell why one isn't showing and take it off.
 */
export async function featuredForAdmin() {
  const saved = await savedList();
  const [sellers, visibleSellers] = await Promise.all([
    Vendor.find({ _id: { $in: saved.sellers } }).select('name slug logo').lean(),
    Vendor.find({ _id: { $in: saved.sellers }, ...availableVendorStatus }).distinct('_id'),
  ]);
  const shown = new Set(visibleSellers.map(String));
  return {
    sellers: inOrder(saved.sellers, sellers, (row) => row._id).map((seller) => ({
      slug: seller.slug, name: seller.name, logo: seller.logo ?? '', live: shown.has(String(seller._id)),
    })),
    limits: FEATURED_LIMITS,
    updatedBy: saved.updatedBy,
    updatedAt: saved.updatedAt,
  };
}

/** Reads an ordered list of unique strings of at most `max` items, each checked by `valid`. */
function orderedList(value: unknown, max: number, label: string, valid: (item: string) => boolean) {
  if (!Array.isArray(value)) throw new HttpError(400, `Choose the featured ${label}`);
  if (value.length > max) throw new HttpError(400, `Feature at most ${max} ${label}`);
  if (!value.every((item): item is string => typeof item === 'string' && valid(item))) {
    throw new HttpError(400, `One of the featured ${label} isn't valid. Please reload the page and try again.`);
  }
  if (new Set(value).size !== value.length) throw new HttpError(400, `Each of the featured ${label} can be listed only once`);
  return value;
}

/**
 * Saves the list (PUT /api/admin/marketplace/featured).
 * @param body { sellers: seller slugs, updatedAt: the featured.updatedAt the admin loaded (null when nothing was saved
 *   yet) }. Sellers are given by their public slug, the key the storefront itself uses, resolved against the database
 *   here. A `products` field from an older page is ignored.
 * @param admin the signed-in operator, recorded as the author of the change.
 * @throws 400 for a bad or unknown seller, or a new one that the store doesn't show; 409 when someone else saved the
 *   list since this admin loaded it.
 */
export async function saveFeatured(body: unknown, admin: { email: string; _id: string }) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, "We couldn't read that request. Please refresh the page and try again.");
  const input = body as Record<string, unknown>;
  const slugs = orderedList(input.sellers, FEATURED_LIMITS.sellers, 'sellers', (item) => item.length <= 60 && vendorSlug.test(item));
  const version = input.updatedAt;
  if (version !== null && (typeof version !== 'string' || Number.isNaN(Date.parse(version)))) {
    throw new HttpError(400, "We couldn't read that request. Please refresh the page and try again.");
  }

  const kept = new Set((await savedList()).sellers.map(String));
  // Resolved from their public slug; a new one must be visible to shoppers right now.
  const vendors = await Vendor.find({ slug: { $in: slugs } }).select('slug name').lean();
  const visible = new Set((await Vendor.find({ slug: { $in: slugs }, ...availableVendorStatus }).distinct('_id')).map(String));
  const bySlug = new Map(vendors.map((vendor) => [vendor.slug, vendor]));
  const sellerIds = slugs.map((slug) => {
    const vendor = bySlug.get(slug);
    if (!vendor) throw new HttpError(400, 'One of the featured sellers no longer exists. Please reload the page.');
    if (!kept.has(String(vendor._id)) && !visible.has(String(vendor._id))) {
      throw new HttpError(400, `${vendor.name} isn't open in the store, so it can't be featured`);
    }
    return vendor._id;
  });

  await siteContent(); // makes sure the document exists on a fresh database
  const updatedAt = new Date();
  // Only the sellers and the author: the old featured.products list is left as it is.
  const result = await SiteContent.updateOne(
    { key: 'site', 'featured.updatedAt': version === null ? null : new Date(version) },
    { $set: { 'featured.sellers': sellerIds, 'featured.updatedBy': admin.email, 'featured.updatedById': String(admin._id), 'featured.updatedAt': updatedAt } },
  );
  if (!result.matchedCount) {
    throw new HttpError(409, 'Another admin changed the featured sellers while you were editing. Reload to see their changes.');
  }
  await recordOperation(admin, 'content-saved', { kind: 'content', id: 'featured', label: 'Featured sellers' });
  return featuredForAdmin();
}
