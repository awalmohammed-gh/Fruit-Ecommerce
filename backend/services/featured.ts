/**
 * Featured products and sellers (Phase 10 step 4). Module: marketplace curation.
 * The admin picks up to FEATURED_LIMITS.products products and FEATURED_LIMITS.sellers sellers, in order; the lists
 * are stored as IDs on the single SiteContent document (models/SiteContent.ts, `featured`), never on the product or
 * seller records, so featuring can't change a price, a listing or a seller's business details.
 * Called by controllers/featuredController.ts: the public reads (GET /api/content/featured/products and /sellers)
 * and the admin page (GET and PUT /api/admin/marketplace/featured, marketplace:manage).
 * Security and vendor isolation:
 * - Shoppers only ever get items the store already shows: products go through publicListings and sellers through
 *   publicVendorsInOrder, the same rules as the rest of the storefront. A listing that is taken down, unpublished or
 *   whose seller is suspended drops out on its own, and comes back if it becomes public again.
 * - IDs and slugs from the request are only lookup keys: each one is checked against the database, and a new
 *   addition must be public right now. Items already on the list may stay while hidden, so a short suspension
 *   doesn't lose the admin's order.
 * - Saves are conditional on the version the admin loaded (featured.updatedAt), so two admins can't overwrite each
 *   other without noticing, and each save records who made it and when.
 */
import mongoose, { type Types } from 'mongoose';
import Product from '../models/Product.js';
import SiteContent from '../models/SiteContent.js';
import Vendor, { availableVendorStatus, vendorSlug } from '../models/Vendor.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import { siteContent } from './content.js';
import { publicCardFields, publicListings, type PublicProduct } from './publicCatalogue.js';
import { publicVendorsInOrder } from './publicVendors.js';

export const FEATURED_LIMITS = { products: 8, sellers: 6 } as const;

/** The saved lists (empty on a database that has never featured anything). */
async function savedLists() {
  const { featured } = await siteContent();
  return {
    products: (featured?.products ?? []) as Types.ObjectId[],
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

/** The featured products shoppers may see, as product cards, in the admin's order. */
export async function featuredProducts() {
  const { products } = await savedLists();
  if (!products.length) return [];
  const rows = await publicListings<PublicProduct>({ _id: { $in: products } }, [{ $project: publicCardFields }]);
  return inOrder(products, rows, (row) => row._id);
}

/** The featured sellers shoppers may see, as directory cards (public fields only), in the admin's order. */
export async function featuredSellers() {
  return publicVendorsInOrder((await savedLists()).sellers);
}

/** IDs among `products` that the storefront shows right now. */
async function publicProductIds(products: Types.ObjectId[]) {
  if (!products.length) return new Set<string>();
  const rows = await publicListings<{ _id: Types.ObjectId }>({ _id: { $in: products } }, [{ $project: { _id: 1 } }]);
  return new Set(rows.map((row) => String(row._id)));
}

/**
 * The admin's view of the lists: every saved item, including those shoppers can't see right now (marked live:
 * false), so the admin can tell why something isn't showing and take it off. Product price and seller name are
 * shown read-only; nothing here can change them.
 */
export async function featuredForAdmin() {
  const saved = await savedLists();
  const [products, live, sellers, visibleSellers] = await Promise.all([
    Product.find({ _id: { $in: saved.products } }).select('name slug image price vendorId').lean(),
    publicProductIds(saved.products),
    Vendor.find({ _id: { $in: saved.sellers } }).select('name slug logo').lean(),
    Vendor.find({ _id: { $in: saved.sellers }, ...availableVendorStatus }).distinct('_id'),
  ]);
  const owners = await Vendor.find({ _id: { $in: products.map((product) => product.vendorId ?? GREENFARM_VENDOR_ID) } })
    .select('name slug').lean();
  const ownerOf = new Map(owners.map((owner) => [String(owner._id), owner]));
  const shown = new Set(visibleSellers.map(String));
  return {
    products: inOrder(saved.products, products, (row) => row._id).map((product) => {
      const owner = ownerOf.get(String(product.vendorId ?? GREENFARM_VENDOR_ID));
      return {
        _id: String(product._id), name: product.name, slug: product.slug ?? '', image: product.image, price: product.price,
        seller: owner ? { name: owner.name, slug: owner.slug } : null,
        live: live.has(String(product._id)),
      };
    }),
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
 * Saves both lists at once (PUT /api/admin/marketplace/featured).
 * @param body { products: product IDs, sellers: seller slugs, updatedAt: the featured.updatedAt the admin loaded
 *   (null when nothing was saved yet) }. Products are given by ID and sellers by their public slug, the keys the
 *   storefront itself uses; both are resolved against the database here.
 * @param admin the signed-in operator, recorded as the author of the change.
 * @throws 400 for a bad or unknown item, or a new item that the store doesn't show; 409 when someone else saved
 *   the lists since this admin loaded them.
 */
export async function saveFeatured(body: unknown, admin: { email: string; _id: unknown }) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, "We couldn't read that request. Please refresh the page and try again.");
  const input = body as Record<string, unknown>;
  const productIds = orderedList(input.products, FEATURED_LIMITS.products, 'products', (item) => mongoose.isObjectIdOrHexString(item))
    .map((item) => new mongoose.Types.ObjectId(item));
  const slugs = orderedList(input.sellers, FEATURED_LIMITS.sellers, 'sellers', (item) => item.length <= 60 && vendorSlug.test(item));
  const version = input.updatedAt;
  if (version !== null && (typeof version !== 'string' || Number.isNaN(Date.parse(version)))) {
    throw new HttpError(400, "We couldn't read that request. Please refresh the page and try again.");
  }

  const saved = await savedLists();
  const kept = (list: Types.ObjectId[]) => new Set(list.map(String));
  const keptProducts = kept(saved.products);
  const keptSellers = kept(saved.sellers);

  // Products: each must exist; one that wasn't on the list before must be in the store right now.
  const [found, live] = await Promise.all([
    Product.find({ _id: { $in: productIds } }).select('name').lean(),
    publicProductIds(productIds),
  ]);
  const productName = new Map(found.map((product) => [String(product._id), product.name]));
  for (const productId of productIds.map(String)) {
    if (!productName.has(productId)) throw new HttpError(400, 'One of the featured products no longer exists. Please reload the page.');
    if (!keptProducts.has(productId) && !live.has(productId)) {
      throw new HttpError(400, `${productName.get(productId)} isn't live in the store, so it can't be featured`);
    }
  }

  // Sellers: resolved from their public slug; a new one must be visible to shoppers right now.
  const vendors = await Vendor.find({ slug: { $in: slugs } }).select('slug name').lean();
  const visible = new Set((await Vendor.find({ slug: { $in: slugs }, ...availableVendorStatus }).distinct('_id')).map(String));
  const bySlug = new Map(vendors.map((vendor) => [vendor.slug, vendor]));
  const sellerIds = slugs.map((slug) => {
    const vendor = bySlug.get(slug);
    if (!vendor) throw new HttpError(400, 'One of the featured sellers no longer exists. Please reload the page.');
    if (!keptSellers.has(String(vendor._id)) && !visible.has(String(vendor._id))) {
      throw new HttpError(400, `${vendor.name} isn't open in the store, so it can't be featured`);
    }
    return vendor._id;
  });

  await siteContent(); // makes sure the document exists on a fresh database
  const updatedAt = new Date();
  const result = await SiteContent.updateOne(
    { key: 'site', 'featured.updatedAt': version === null ? null : new Date(version) },
    { $set: {
      'featured.products': productIds, 'featured.sellers': sellerIds,
      'featured.updatedBy': admin.email, 'featured.updatedById': String(admin._id), 'featured.updatedAt': updatedAt,
    } },
  );
  if (!result.matchedCount) {
    throw new HttpError(409, 'Another admin changed the featured lists while you were editing. Reload to see their changes.');
  }
  return featuredForAdmin();
}
