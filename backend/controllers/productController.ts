/**
 * Shared product handlers. Each mount supplies a trusted owner for catalogue and inventory queries: the platform
 * catalogue routes use GreenFarm, the seller workspace routes (/api/vendors/:slug/products) use the vendor that
 * vendorAuth resolved from the signed-in member. The owner never comes from the request.
 *
 * Seller-only behaviour (Phase 9), active when req.vendorAccess is set:
 * - ?listing=live|draft|review|rejected|archived filters by listing state; without it, archived listings are left
 *   out of lists and stock figures, because archiving is how a seller deletes a listing.
 * - archive (DELETE /api/vendors/:slug/products/:id) sets publicationStatus "archived" instead of deleting, so the
 *   listing leaves the store while past orders keep their link to it. Restoring is a PATCH back to "draft".
 * Also: marketplace browsing (marketplaceProducts) and platform moderation of seller listings, which tells the
 * seller's catalogue team the decision (services/notifications.ts notifyVendor).
 *
 * Phase 10 moderation rules for seller listings:
 * - A trusted seller (Vendor.trustedSeller) publishes new listings and content edits without review; everyone else's
 *   go to "pending". Price and stock edits never need review.
 * - A trusted seller's change is still reviewed when it would lower GreenFarm's percentage (services/commissionDrop.ts), and
 *   while such a change waits, or after a rejection, another edit doesn't put the listing live.
 * - A listing GreenFarm removed ("removed") can't be edited or republished by the seller (409 with the reason); it can
 *   still be archived. Only moderateVendorProduct can reinstate it.
 * - Sellers must use an existing global category (400 otherwise).
 * - Rejections and removals require a reason, stored on the listing (moderationNote) and in the audit event.
 *
 * Selling options: a product form sends `variants` (services/variants.ts applyOptions); the older price, unit and stock
 * fields still work for a product with one option. Updates read and save the product in one transaction, and a stock
 * figure sent with the figure it replaces (`expectedStock`) is refused when an order changed it meanwhile. Lists and
 * detail answers for sellers and administrators always include `variants`.
 *
 * Pre-orders: ?availability=preorder lists what can be pre-ordered now. A product customers are waiting for can't be
 * deleted or archived (409).
 *
 * Product types: a form may say what the product is (`productType`, services/productTypes.ts). The type must belong to the
 * product's category, and the options this save adds or resizes must suit it. Saying it for the first time doesn't send a
 * listing back to review; changing it does. Listings without a type keep working as they are.
 *
 * Phase 16: the public list sorts and pages on the product indexes before joining sellers (services/publicCatalogue.ts),
 * and "price high to low" breaks ties by newest ID so { category, price, _id } serves it read backwards.
 */
import mongoose, { type ClientSession, type QueryFilter, type Types } from "mongoose";
import type { Request, Response } from "express";
import Product, { moderationStatuses, publicationStatuses, type ProductDocument } from "../models/Product.js";
import { announceLater } from "../services/followers.js";
import { commissionDrop } from "../services/commissionDrop.js";
import * as validate from "../middleware/validate.js";
import { HttpError } from "../middleware/errors.js";
import { removeReviewsFor } from "./reviewController.js";
import { fieldName } from "../middleware/fieldName.js";
import { GREENFARM_VENDOR_ID, ownedByVendor, vendorData } from "../config/vendorOwnership.js";
import VendorActivity from "../models/VendorActivity.js";
import Category from "../models/Category.js";
import { notifyVendor } from "../services/notifications.js";
import Vendor, { availableVendorStatus, lockSellingVendor, vendorSlug } from "../models/Vendor.js";
import { publicVendorText } from "../services/publicVendors.js";
import { countPublicProducts, productKey, publicCardFields, publicListingSummary, publicListings, publicProduct, searchFilter, type PublicProduct } from "../services/publicCatalogue.js";
import { closeReportsAsActioned } from "./listingReportController.js";
import { recordOperation } from "../models/PlatformOperation.js";
import { pageOffset } from "../middleware/pagination.js";
import { catalogueCache } from "../middleware/cache.js";
import { hasOptions, optionsOf } from "../models/productOptions.js";
import { refuseWhileWaiting } from "../services/preorders.js";
import { checkOptionsForType, chooseType, typeFilter } from "../services/productTypes.js";
import { sellingUnitsByCode } from "../services/sellingUnits.js";
import { anyOptionStock, applyOptions, optionChanges, optionsLow, optionsOut, originalPriceFor, someOptionLow, someOptionOut, someOptionToRestock, stockChanged, stockOptions, stockValue, withOptions, type ListingDocument } from "../services/variants.js";

const PAGE_SIZE = 12;
const MAX_PAGE_SIZE = 100;

// Keys match the `sort` values the storefront already puts in the URL.
const sorts: Record<string, Record<string, 1 | -1>> = {
  newest: { createdAt: -1, _id: -1 },
  price_asc: { price: 1, _id: 1 },
  // Equal prices in newest-ID order, so { category, price, _id } read backwards gives this order (Phase 16).
  price_desc: { price: -1, _id: -1 },
  rating: { rating: -1, reviewCount: -1, _id: 1 },
  name: { name: 1, _id: 1 },
  updated: { updatedAt: -1, _id: -1 },
  stock_asc: { stock: 1, _id: 1 },
  discount: { discount: -1, _id: 1 },
};

const DEFAULT_LOW_STOCK = 10;
const moderatedFields = ["name", "description", "category", "unit", "image", "gallery", "storage", "isOrganic", "seoTitle", "seoDescription"];

// Seller listing states for ?listing=. "live" matches what the public catalogue shows (listingAvailability).
// Also used by the platform's marketplace listings page (marketplaceListingsController.ts), so both agree.
export const listingStates = {
  live: { publicationStatus: 'published', moderationStatus: 'approved' },
  draft: { publicationStatus: 'draft' },
  // Published by the seller and waiting for GreenFarm. Drafts aren't submitted yet, so they aren't in review.
  review: { publicationStatus: 'published', moderationStatus: 'pending' },
  rejected: { publicationStatus: { $ne: 'archived' }, moderationStatus: 'rejected' },
  // Taken down by GreenFarm (Phase 10); listed whatever the seller's own publication choice.
  removed: { moderationStatus: 'removed' },
  archived: { publicationStatus: 'archived' },
} as const;

/**
 * The seller workspace's listing-state filter, or nothing on the platform routes (their behaviour is unchanged).
 * @throws 400 for an unknown ?listing value.
 */
function vendorListingFilter(req: Request): QueryFilter<ProductDocument> {
  if (!req.vendorAccess) return {};
  const listing = param(req, "listing");
  if (!listing || listing === "all") return { publicationStatus: { $ne: "archived" } };
  if (!Object.hasOwn(listingStates, listing)) throw new HttpError(400, "Choose a valid listing state");
  return listingStates[listing as keyof typeof listingStates];
}

/** Vendor drafts can be staged or archived. Moderation remains a platform decision. */
function requestedPublication(req: Request) {
  const value = req.vendorAccess && req.body?.publicationStatus;
  if (value === undefined) return undefined;
  if (!publicationStatuses.some(status => status === value)) throw new HttpError(400, "Choose a valid publication status");
  return value as typeof publicationStatuses[number];
}

// ?view=card: only what a storefront product card shows (no description or search-engine fields).
// Admin tables and the product page keep the full record.
const CARD_FIELDS = "name slug category price originalPrice discount image unit stock variants isOrganic rating reviewCount";

function validId(req: Request) {
  if (!mongoose.isObjectIdOrHexString(req.params.id))
    throw new HttpError(400, "We couldn't find that product");
}

function param(req: Request, key: string) {
  const value = req.query[key];
  return typeof value === "string" ? value.trim() : "";
}

function positiveNumber(req: Request, key: string) {
  const raw = param(req, key);
  if (!raw) return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0)
    throw new HttpError(400, `${fieldName(key)} must be a number of zero or more`);
  return value;
}

function pageNumber(req: Request, key: string, fallback: number, max = Infinity) {
  const value = Number(param(req, key) || fallback);
  if (!Number.isInteger(value) || value < 1)
    throw new HttpError(400, `${fieldName(key)} must be a whole number of 1 or more`);
  return Math.min(value, max);
}

function lowStockThreshold(req: Request) {
  const value = pageNumber(req, "lowStockBelow", req.vendorAccess?.lowStockThreshold ?? DEFAULT_LOW_STOCK);
  return Math.min(value, 100000);
}


function catalogueFilter(req: Request) {
  const filter: QueryFilter<ProductDocument> = {};
  // One category, or a few together ("meat-poultry,fish-seafood", for the home page's combined rows).
  const categories = [...new Set(param(req, "category").toLowerCase().split(",").map((slug) => slug.trim()).filter(Boolean))].slice(0, 5);
  if (categories.length) filter.category = categories.length === 1 ? categories[0]! : { $in: categories };
  const organic = param(req, "organic");
  if (organic === "true" || organic === "false") filter.isOrganic = organic === "true";
  if (param(req, "onSale") === "true") filter.discount = { $gt: 0 };
  if (param(req, "inStock") === "true") filter.stock = { $gt: 0 };

  const availability = param(req, "availability");
  if (availability === "preorder") filter.variants = { $elemMatch: { isActive: true, availability: "pre-order", "preorder.paused": { $ne: true }, "preorder.closesAt": { $gte: new Date() } } };
  else if (availability) throw new HttpError(400, "Choose a valid availability filter");

  // stock=in|low|out|restock; "low" and "restock" use the admin's low-stock threshold.
  const threshold = lowStockThreshold(req);
  const stockFilters: Record<string, NonNullable<QueryFilter<ProductDocument>["stock"]>> = {
    in: { $gt: 0 },
    low: { $gt: 0, $lt: threshold },
    out: { $lte: 0 },
    restock: { $lt: threshold },
  };
  const stock = param(req, "stock");
  if (stock) {
    if (!Object.hasOwn(stockFilters, stock)) throw new HttpError(400, "Choose a valid stock filter");
    filter.stock = stockFilters[stock]!;
  }

  const min = positiveNumber(req, "minPrice");
  const max = positiveNumber(req, "maxPrice");
  if (min !== undefined && max !== undefined && min > max)
    throw new HttpError(400, "The lowest price can't be more than the highest price");
  if (min !== undefined || max !== undefined)
    filter.price = { ...(min !== undefined && { $gte: min }), ...(max !== undefined && { $lte: max }) };

  // The same words find a search's Sponsored row (services/boosts.ts).
  return Object.assign(filter, searchFilter(param(req, "q")));
}

function productSort(req: Request) {
  const sort = param(req, 'sort');
  return (Object.hasOwn(sorts, sort) ? sorts[sort] : sorts.newest)!;
}

/**
 * Inventory lists: a product is low or out of stock when any option on sale is, so a sold-out size isn't hidden by
 * another that has plenty. The public list never uses this: it would reveal sellers' stock per option.
 */
function inventoryFilter(req: Request): QueryFilter<ProductDocument> {
  const { stock, ...filter } = catalogueFilter(req);
  const state = param(req, "stock");
  if (stock === undefined || (state !== "low" && state !== "out" && state !== "restock")) return { ...filter, ...(stock !== undefined && { stock }) };
  return { $and: [filter, anyOptionStock(stock as { $gt?: number; $lt?: number; $lte?: number })] };
}

/** The older form fields for price, unit and stock, which can only mean a product's one option. */
const singleFields = ["price", "originalPrice", "stock", "unit"] as const;

/**
 * Applies a product form's price, unit and stock to the product: its `variants`, or the older fields on a product with
 * one option. `noun` is what one of the product is called ("egg"), from its type. Doesn't save.
 * @returns whether text shoppers read changed on an option.
 * @throws 400/409 from services/variants.ts, and 409 for the older fields on a product with several options.
 * Reads: the selling units, when options are sent.
 */
async function applyPricing(current: ListingDocument, { variants, expectedStock, originalPrice, price, stock, unit }: validate.ProductFields, session?: ClientSession, noun?: string) {
  if (variants) return applyOptions(current, variants, await sellingUnitsByCode(session), noun);
  if (price === undefined && originalPrice === undefined && stock === undefined && unit === undefined) return false;
  if (hasOptions(current)) {
    const active = optionsOf(current).filter((option) => option.isActive !== false);
    if (active.length !== 1) throw new HttpError(409, "This product has several selling options. Change the price and stock of each option instead.");
    return applyOptions(current, [{
      _id: String(active[0]!._id), ...(price !== undefined && { price }), ...(originalPrice !== undefined && { originalPrice }), ...(stock !== undefined && { stock }),
      ...(expectedStock !== undefined && { expectedStock }), ...(unit !== undefined && { label: unit }),
    }], await sellingUnitsByCode(session));
  }
  if (stock !== undefined && expectedStock !== undefined && expectedStock !== current.stock) throw stockChanged(current.name, current.stock);
  const next = price ?? current.price;
  Object.assign(current, { originalPrice: originalPriceFor(next, originalPrice, current), price: next }, stock !== undefined && { stock }, unit !== undefined && { unit });
  return false;
}

/**
 * Saves a product's type and options together: works out the type, applies the options, then checks that what changed
 * suits the type. Doesn't save. `category` on the product is already the new one.
 * @returns whether an option's text changed, and whether a type that was already set was changed.
 * @throws 400 from services/productTypes.ts, and everything applyPricing throws.
 * Reads: the types only when this save could involve one; a price or stock edit of one option reads nothing extra.
 */
async function applyTypeAndPricing(current: ListingDocument, input: validate.ProductFields, session?: ClientSession) {
  const saved = current.productType;
  const before = current.isNew ? [] : optionsOf(current);
  const involved = current.isNew || input.productType !== undefined || (saved && (current.isModified("category") || input.variants || input.unit !== undefined));
  // A new product with selling options must say what it is. The older single price and unit still work without a type.
  const required = current.isNew && !!input.variants;
  const chosen = involved ? await chooseType(current.category, input.productType, saved, required, session) : null;
  if (chosen?.changed) current.set("productType", chosen.type?.code);
  const optionsChanged = await applyPricing(current, input, session, chosen?.type?.item);
  if (chosen?.type) checkOptionsForType(chosen, before, optionsOf(current), await sellingUnitsByCode(session));
  return { optionsChanged, typeChanged: !!saved && !!chosen?.changed };
}

/**
 * A seller's listing must use one of the marketplace's global categories (Phase 10). Reads one category.
 * @throws 400 when no category has that slug.
 */
async function requireCategory(slug: string, session?: ClientSession) {
  if (!await Category.exists({ slug }).session(session ?? null))
    throw new HttpError(400, "Choose one of GreenFarm's categories");
}

/**
 * A seller's photos must be uploaded to the store (validate.sellerImage), so a listing can't load pictures from the
 * seller's own server and see who looks at it (Phase 17). `kept` are the listing's saved photos, which may stay.
 */
function checkSellerPhotos(fields: validate.ProductFields, vendorId: string, kept: readonly string[] = []) {
  validate.sellerImage(fields.image, "The main photo", kept, vendorId);
  fields.gallery?.forEach((photo, index) => validate.sellerImage(photo, `Extra photo ${index + 1}`, kept, vendorId));
}

/** Why a trusted seller's listing waits after a rejection. */
const REJECTED_BEFORE = "GreenFarm didn't approve the last version, so it checks this one first.";

/** The 409 a seller gets for a listing GreenFarm removed, with GreenFarm's reason. */
const removedListing = (note?: string | null) => new HttpError(409,
  `GreenFarm removed this listing${note ? `: ${note}` : ""}. Contact GreenFarm if you think this is a mistake.`);

/**
 * Commits a vendor write with its audit event. The legacy route keeps its existing write path.
 * The write receives the session and whether the seller is trusted (Phase 10), which skips listing review.
 * `changes` describes what happened to prices and stock, for the log; it is read after the write.
 */
async function writeProduct<T extends { _id: Types.ObjectId }>(
  req: Request,
  vendorId: Types.ObjectId,
  action: 'product-created' | 'product-updated' | 'product-archived',
  write: (session?: ClientSession, trusted?: boolean) => Promise<T>,
  changes: () => string = () => "",
) {
  if (vendorId.equals(GREENFARM_VENDOR_ID)) {
    // GreenFarm's own catalogue, changed by a platform operator: recorded in the operations log (Phase 17). One
    // transaction, so a save can't undo stock an order took while the form was being saved.
    return mongoose.connection.transaction(async session => {
      const product = await write(session);
      const label = [(product as { name?: string }).name, changes()].filter(Boolean).join(': ');
      if (req.admin && action !== 'product-archived') await recordOperation(req.admin,
        action === 'product-created' ? 'catalogue-product-created' : 'catalogue-product-updated',
        { kind: 'product', id: String(product._id), label }, undefined, session);
      return product;
    });
  }
  return mongoose.connection.transaction(async session => {
    const vendor = await lockSellingVendor(vendorId, session);
    if (!vendor)
      throw new HttpError(409, 'Complete your seller profile and make sure your business is active before editing listings');
    const product = await write(session, vendor.trustedSeller === true);
    const reason = changes();
    await VendorActivity.create([{
      vendorId, actor: String(req.user._id), action, targetProductId: product._id, ...(reason && { reason }),
    }], { session });
    return product;
  });
}

/**
 * Builds product handlers for a route's vendor scope. The caller must resolve the vendor before
 * dispatch, and product fields are allowlisted separately from the server-assigned owner.
 */
export function productsFor(scopeFor: (req: Request) => { id: Types.ObjectId; data: ReturnType<typeof vendorData> }) {
  const list = (report = false) => async (req: Request, res: Response) => {
    const filter = scopeFor(req).data.where({ ...inventoryFilter(req), ...vendorListingFilter(req) }, true);
    const page = pageNumber(req, "page", 1);
    const limit = pageNumber(req, "limit", PAGE_SIZE, MAX_PAGE_SIZE);
    const fields = report ? `${CARD_FIELDS} createdAt updatedAt` : param(req, "view") === "card" ? CARD_FIELDS : "-__v";
    const [products, total] = await Promise.all([
      Product.find(filter).sort(productSort(req)).skip((page - 1) * limit).limit(limit).select(fields).lean(),
      Product.countDocuments(filter),
    ]);
    res.json({
      products: products.map(withOptions),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  };
  return {
    list: list(),
    report: list(true),
    stats: async (req: Request, res: Response) => {
      const threshold = lowStockThreshold(req);
      const [totals] = await Product.aggregate([
        { $match: scopeFor(req).data.where(vendorListingFilter(req), true) },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            inStock: { $sum: { $cond: [{ $gt: ["$stock", 0] }, 1, 0] } },
            // Any option on sale counts, the same as the ?stock=low and ?stock=out lists.
            lowStock: { $sum: { $cond: [someOptionLow(threshold), 1, 0] } },
            outOfStock: { $sum: { $cond: [someOptionOut, 1, 0] } },
            needsRestock: { $sum: { $cond: [someOptionToRestock(threshold), 1, 0] } },
            optionsTotal: { $sum: stockOptions },
            optionsLow: { $sum: optionsLow(threshold) },
            optionsOut: { $sum: optionsOut },
            onSale: { $sum: { $cond: [{ $gt: ["$discount", 0] }, 1, 0] } },
            organic: { $sum: { $cond: ["$isOrganic", 1, 0] } },
            stockUnits: { $sum: "$stock" },
            inventoryValue: { $sum: stockValue },
            averageDiscount: { $avg: { $cond: [{ $gt: ["$discount", 0] }, "$discount", null] } },
            biggestDiscount: { $max: "$discount" },
          },
        },
        { $project: { _id: 0 } },
      ]);
      const empty = { total: 0, inStock: 0, lowStock: 0, outOfStock: 0, needsRestock: 0, optionsTotal: 0, optionsLow: 0, optionsOut: 0, onSale: 0, organic: 0, stockUnits: 0, inventoryValue: 0, averageDiscount: null, biggestDiscount: 0 };
      res.json({ stats: { ...empty, ...totals, inventoryValue: Math.round((totals?.inventoryValue ?? 0) * 100) / 100, lowStockBelow: threshold } });
    },
    // Accepts the database ID (older links) or the readable slug (/products/cheese-200g).
    get: async (req: Request, res: Response) => {
      const product = await Product.findOne(scopeFor(req).data.where(productKey(String(req.params.id)), true));
      if (!product) throw new HttpError(404, "Product not found");
      res.json({ product: withOptions(product.toJSON()) });
    },
    create: async (req: Request, res: Response) => {
      const { originalPrice, variants, expectedStock: _expectedStock, productType, ...fields } = validate.product(req.body);
      if (req.vendorAccess) checkSellerPhotos(fields, String(req.vendorAccess.id));
      const { id: vendorId, data } = scopeFor(req);
      const publicationStatus = requestedPublication(req);
      const input = data.insert({
        ...fields,
        ...(publicationStatus ? { publicationStatus } : {}),
        // With options, the price, unit and stock are worked out from them.
        ...(!variants && { originalPrice: originalPriceFor(fields.price!, originalPrice) }),
      });
      const product = await writeProduct(req, vendorId, 'product-created', async (session, trusted) => {
        if (req.vendorAccess) await requireCategory(input.category!, session);
        // followersNotice: the store's followers hear about it the first time it is public (services/followers.ts).
        const created = new Product({ ...input, followersNotice: 'waiting', ...(trusted && { moderationStatus: 'approved' }) });
        await applyTypeAndPricing(created, { ...(variants && { variants }), ...(productType !== undefined && { productType }) }, session);
        const drop = trusted ? await commissionDrop(vendorId, created, null, session ?? null) : null;
        if (drop) created.set({ moderationStatus: 'pending', moderationNote: drop });
        return created.save({ session: session ?? null });
      });
      announceLater(product._id); // only if it is public now; otherwise when it first is
      res.status(201).json({ message: "Product added", product: withOptions(product.toJSON()) });
    },
    update: async (req: Request, res: Response) => {
      validId(req);
      const input = validate.product(req.body, true);
      const fields = Object.fromEntries(Object.entries(input).filter(([key]) =>
        key !== "variants" && key !== "expectedStock" && key !== "productType" && !singleFields.some((field) => field === key))) as validate.ProductFields;
      let changes = "";
      const { id: vendorId, data } = scopeFor(req);
      const scope = data.where({}, true);
      const publicationStatus = requestedPublication(req);
      const product = await writeProduct(req, vendorId, 'product-updated', async (session, trusted) => {
        const current = await Product.findOne(data.where({ _id: req.params.id }, true)).session(session ?? null);
        if (!current) throw new HttpError(404, "Product not found");
        if (req.vendorAccess && current.moderationStatus === 'removed') throw removedListing(current.moderationNote);
        if (req.vendorAccess) checkSellerPhotos(fields, String(req.vendorAccess.id), [current.image, ...(current.gallery ?? [])]);
        const before = optionsOf(current), { category } = current;
        Object.assign(current, fields);
        const { optionsChanged, typeChanged } = await applyTypeAndPricing(current, input, session);
        changes = optionChanges(before, optionsOf(current));
        if (publicationStatus === 'archived') refuseWhileWaiting(optionsOf(current), 'archive');
        if (publicationStatus) current.publicationStatus = publicationStatus;
        if (req.vendorAccess && current.isModified("category")) await requireCategory(current.category, session);
        // Changing what shoppers read goes back to review (straight to approved for a trusted seller), and the old
        // review note no longer applies to the new revision.
        // With saved options `unit` is only a copy of one's label: what counts is whether an option's text changed.
        const textChanged = moderatedFields.some(field => current.isModified(field));
        if (req.vendorAccess && (optionsChanged || textChanged || typeChanged)) {
          // A trusted seller's listing with a note waits, and keeps its note through later edits, until GreenFarm decides.
          const waiting = current.moderationStatus === 'rejected' ? REJECTED_BEFORE : current.moderationStatus === 'pending' ? current.moderationNote : undefined;
          const note = trusted ? await commissionDrop(vendorId, current, { category, options: before }, session ?? null) ?? waiting : undefined;
          current.moderationStatus = trusted && !note ? 'approved' : 'pending';
          current.set("moderationNote", note);
        }
        current.$where = scope;
        return current.save({ session: session ?? null });
      }, () => changes);
      announceLater(product._id); // a new product published or approved by this save is announced once
      res.json({ message: "Product updated", product: withOptions(product.toJSON()) });
    },
    /**
     * Seller "delete": archives the listing (catalog:write, selling mode). It leaves the store, carts and search,
     * while orders that already include it keep their link. Records a product-archived activity event.
     * @returns { product }. Errors: 400 bad ID, 404 not this seller's listing, 409 the business can't sell now.
     */
    archive: async (req: Request, res: Response) => {
      validId(req);
      const { id: vendorId, data } = scopeFor(req);
      if (vendorId.equals(GREENFARM_VENDOR_ID)) throw new HttpError(404, "Product not found");
      const product = await writeProduct(req, vendorId, 'product-archived', async session => {
        const current = await Product.findOne(data.where({ _id: req.params.id }, true)).session(session ?? null);
        if (!current) throw new HttpError(404, "Product not found");
        refuseWhileWaiting(optionsOf(current), 'archive');
        current.publicationStatus = 'archived';
        current.$where = data.where({}, true);
        return current.save({ session: session ?? null });
      });
      res.json({ message: "Product archived", product });
    },
    // Products are only removed on purpose; running out of stock just leaves stock at 0.
    remove: async (req: Request, res: Response) => {
      validId(req);
      // One transaction: a pre-order placed at the same moment makes MongoDB retry this, and it then finds the customer.
      const product = await mongoose.connection.transaction(async session => {
        const own = scopeFor(req).data.where({ _id: req.params.id }, true);
        const current = await Product.findOne(own).session(session);
        if (!current) throw new HttpError(404, "Product not found");
        refuseWhileWaiting(optionsOf(current), 'delete');
        await Product.deleteOne(own, { session });
        return current;
      });
      await removeReviewsFor(product._id);
      if (req.admin) await recordOperation(req.admin, 'catalogue-product-deleted', { kind: 'product', id: String(product._id), label: product.name });
      res.json({ message: "Product deleted", productId: product._id });
    },
  };
}

export const productController = productsFor(() => ({ id: GREENFARM_VENDOR_ID, data: vendorData(GREENFARM_VENDOR_ID) }));

/** Public browsing uses registry eligibility and explicit public fields, independent of management routes. */
export const marketplaceProducts = {
  /** Totals and category tabs for the deals page, without sending the products behind them. */
  offers: async (_req: Request, res: Response) => {
    const groups = await publicListingSummary<{ _id: string; count: number; maxDiscount: number }>(
      { discount: { $gt: 0 }, stock: { $gt: 0 } },
      [{ $group: { _id: '$category', count: { $sum: 1 }, maxDiscount: { $max: '$discount' } } }],
    );
    catalogueCache(res);
    res.json({
      categories: groups.map(group => ({ slug: group._id, count: group.count })),
      total: groups.reduce((total, group) => total + group.count, 0),
      maxDiscount: groups.reduce((maximum, group) => Math.max(maximum, group.maxDiscount), 0),
    });
  },
  list: async (req: Request, res: Response) => {
    const filter = catalogueFilter(req);
    // ?subcategory= and ?type=, from the category menu. Beside the other conditions, so a search still applies.
    const shelf = await typeFilter(param(req, 'subcategory').toLowerCase(), param(req, 'type').toLowerCase());
    if (shelf) filter.$and = [shelf];
    const page = pageNumber(req, 'page', 1, Math.floor(Number.MAX_SAFE_INTEGER / MAX_PAGE_SIZE));
    const limit = pageNumber(req, 'limit', PAGE_SIZE, MAX_PAGE_SIZE);
    // Public and anonymous, so its depth is capped (Phase 18, middleware/pagination.ts).
    const offset = pageOffset(page, limit);
    const seller = param(req, 'vendor').toLowerCase();
    const location = param(req, 'location').slice(0, 120);
    const minRating = positiveNumber(req, 'minRating');
    if (minRating !== undefined && minRating > 5) throw new HttpError(400, 'Rating must be between zero and five');
    if (minRating) Object.assign(filter, { rating: { $gte: minRating }, reviewCount: { $gt: 0 } });
    if (seller) {
      // Resolve a public slug once and push the owner predicate before the aggregation join.
      const vendor = seller.length <= 60 && vendorSlug.test(seller)
        ? await Vendor.exists({ slug: seller, ...availableVendorStatus }) : null;
      if (!vendor) {
        res.json({ products: [], pagination: { page, limit, total: 0, totalPages: 1 } });
        return;
      }
      Object.assign(filter, ownedByVendor(vendor._id));
    }
    const sortBySaving = param(req, 'sort') === 'saving';
    const sort = sortBySaving ? { catalogueSaving: -1 as const, _id: 1 as const } : productSort(req);
    // Phase 16: sort and page on the product indexes first; only the page's listings are joined to their seller.
    const sellers = location ? publicVendorText(location) : undefined;
    const [products, total] = await Promise.all([
      publicListings<PublicProduct>(filter, param(req, 'view') === 'card' ? [{ $project: publicCardFields }] : [], sellers, [
        ...(sortBySaving ? [{ $set: { catalogueSaving: { $subtract: [{ $ifNull: ['$originalPrice', '$price'] }, '$price'] } } }] : []),
        { $sort: sort }, { $skip: offset }, { $limit: limit },
      ]),
      countPublicProducts(filter, sellers),
    ]);
    // Category and filter pages are shared by everyone; a search and one seller's store stay live (catalogueCache).
    if (!param(req, 'q') && !seller) catalogueCache(res);
    res.json({ products, pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } });
  },
  get: async (req: Request, res: Response) => {
    const product = await publicProduct(String(req.params.id));
    if (!product) throw new HttpError(404, 'Product not found');
    res.json({ product });
  },
};

/** What the seller's team is told about a decision (Phase 9; reasons and removal added in Phase 10). */
function moderationNotice(status: "approved" | "rejected" | "removed", name: string, published: boolean, reason: string, reinstated: boolean) {
  if (status === "approved") return {
    title: reinstated ? "Listing reinstated" : "Listing approved",
    message: published ? `${name} is now live in the store.` : `${name} was approved. Publish it to show it in the store.`,
  };
  if (status === "rejected") return {
    title: "Listing not approved",
    message: `GreenFarm didn't approve ${name}: ${reason} Edit the listing and publish it again for review.`,
  };
  return { title: "Listing removed", message: `GreenFarm removed ${name} from the store: ${reason}` };
}

/**
 * PATCH /api/admin/vendors/:vendorId/products/:id/moderation (catalog:write). A platform decision on one seller
 * listing, bound to the exact revision the operator reviewed.
 * @param req.body.moderationStatus "approved", "rejected", "removed" (prohibited or inappropriate; the seller can't
 *   republish it) or "pending"; approving a removed listing reinstates it.
 * @param req.body.reason required for "rejected" and "removed" (up to 500 characters); shown to the seller.
 * @param req.body.updatedAt the listing revision reviewed.
 * Writes: the listing's moderationStatus and moderationNote, a VendorActivity "product-moderated" event with the
 * operator and reason, and a seller notice, in one transaction. Rejecting or removing also closes the listing's open
 * shopper reports as "actioned" (Phase 10 step 3), without telling the seller who reported it. Never changes the seller's price, text or photos.
 * Errors: 400 missing reason or bad input, 404 GreenFarm or another vendor's listing, 409 a stale revision.
 */
export async function moderateVendorProduct(req: Request, res: Response) {
  const vendorId = new mongoose.Types.ObjectId(validate.id(req.params.vendorId, 'Vendor ID'));
  if (vendorId.equals(GREENFARM_VENDOR_ID)) throw new HttpError(404, 'Vendor listing not found');
  const productId = validate.id(req.params.id, 'Product ID');
  validate.bodyObject(req.body);
  const { updatedAt } = req.body;
  const moderationStatus = moderationStatuses.find(status => status === req.body.moderationStatus);
  if (!moderationStatus) throw new HttpError(400, 'Choose a valid moderation status');
  const needsReason = moderationStatus === 'rejected' || moderationStatus === 'removed';
  const reason = validate.text(req.body, 'reason', { max: 500 });
  if (needsReason && !reason) throw new HttpError(400, 'Give the seller a reason for this decision');
  const revision = new Date(typeof updatedAt === 'string' ? updatedAt : '');
  if (!Number.isFinite(revision.getTime())) throw new HttpError(400, 'Provide the listing revision you reviewed');
  const product = await mongoose.connection.transaction(async session => {
    const data = vendorData(vendorId);
    const current = await Product.findOne(data.where({ _id: productId })).session(session);
    if (!current) throw new HttpError(404, 'Vendor listing not found');
    if (current.updatedAt?.getTime() !== revision.getTime()) throw new HttpError(409, 'This listing changed. Reload it before reviewing');
    if (current.moderationStatus === moderationStatus && (current.moderationNote ?? "") === (needsReason ? reason : "")) return current;
    const reinstated = current.moderationStatus === 'removed' && moderationStatus === 'approved';
    current.moderationStatus = moderationStatus;
    current.set("moderationNote", needsReason ? reason : undefined);
    current.$where = data.where({});
    await current.save({ session });
    await VendorActivity.create([{
      vendorId, actor: req.admin.email, platformActorId: req.admin._id, action: 'product-moderated', targetProductId: current._id, moderationStatus,
      ...(needsReason && { reason }),
    }], { session });
    if (needsReason) await closeReportsAsActioned(current._id, req.admin, reason, session);
    // The seller's catalogue team hears the decision. Same transaction, so a rollback sends nothing.
    if (moderationStatus !== 'pending') await notifyVendor(vendorId, {
      type: 'vendor-listing', permission: 'catalog:read', page: `products/${current._id}`,
      ...moderationNotice(moderationStatus, current.name, current.publicationStatus === 'published', reason, reinstated),
    }, session);
    return current;
  });
  if (moderationStatus === 'approved') announceLater(product._id); // a new product's first approval tells its followers
  res.json({ product });
}
