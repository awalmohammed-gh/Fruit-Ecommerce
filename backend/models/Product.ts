/**
 * Marketplace listing and inventory. Vendor ownership is stable across edits and stock changes.
 * Selling options: `variants` holds the ways the product is sold, each with its own price and stock
 * (models/productOptions.ts). When it is set, price, originalPrice, discount, unit and stock are a summary of it, worked
 * out on every save; products from before options have no `variants` and those fields are the product's own.
 * Moderation (Phase 10): "pending", "approved", "rejected" (the seller may fix and resubmit) and "removed" (taken
 * down by GreenFarm as prohibited or inappropriate; the seller can't republish it, only a platform moderator can
 * reinstate it). moderationNote is GreenFarm's reason for a rejection or removal, shown to the seller only.
 *
 * Phase 16: indexes are chosen from measured queries (backend/DATABASE_INDEXES.md); each says what it serves.
 */
import mongoose, { type HydratedDocument, type InferSchemaType } from 'mongoose';
import { GREENFARM_VENDOR_ID, vendorOwnerField } from '../config/vendorOwnership.js';
import { MAX_OPTIONS, MAX_OPTION_LABEL, discountFor, optionSchema, summaryOf } from './productOptions.js';
import { sameText } from '../config/filledIndex.js';

export { discountFor };

export const categorySlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// "Fruits & Vegetables" -> "fruits-vegetables". Used for category and product slugs.
export function slugify(name: string) {
  return name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

const wholeNumber = { validator: Number.isInteger, message: '{PATH} must be a whole number' };

// Extra photos on top of the main image (the product page shows up to five in all).
export const MAX_GALLERY_PHOTOS = 4;
export const publicationStatuses = ['draft', 'published', 'archived'] as const;
export const moderationStatuses = ['pending', 'approved', 'rejected', 'removed'] as const;

/** Legacy eligibility applies only to GreenFarm. Independent listings require both explicit decisions. */
export function listingAvailability(vendorId: mongoose.Types.ObjectId) {
  return vendorId.equals(GREENFARM_VENDOR_ID)
    ? { publicationStatus: { $in: ['published', null] }, moderationStatus: { $in: ['approved', null] } } as const
    : { publicationStatus: 'published', moderationStatus: 'approved' } as const;
}

const schema = new mongoose.Schema({
  vendorId: vendorOwnerField(),
  publicationStatus: { type: String, enum: publicationStatuses },
  moderationStatus: { type: String, enum: moderationStatuses },
  // GreenFarm's reason for the last rejection or removal, or why a trusted seller's change waits for review
  // (services/commissionDrop.ts, productController.ts); cleared on approval or resubmission. Never public.
  moderationNote: { type: String, trim: true, default: undefined, maxlength: 500 },
  // Following stores (services/followers.ts): "waiting" on products created from 2026-12-22, "sent" once the store's
  // followers were told the first time it was public. Older products have neither and are never announced.
  followersNotice: { type: String, enum: ['waiting', 'sent'], default: undefined, select: false },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  // Optional: a tomato needs no explanation. The pages that use it have their own words when it is empty.
  description: { type: String, default: '', trim: true, maxlength: 1000 },
  price: { type: Number, required: true, min: 0 },
  // Equal to price when the product isn't on sale, so clients can always compare the two.
  originalPrice: { type: Number, min: 0 },
  image: { type: String, required: true, trim: true, maxlength: 2048 },
  // Up to four more photos for the product page gallery. The main image is always shown first; cards use only it.
  gallery: {
    type: [{ type: String, trim: true, maxlength: 2048 }], default: [],
    validate: { validator: (photos: string[]) => photos.length <= MAX_GALLERY_PHOTOS, message: `A product can have up to ${MAX_GALLERY_PHOTOS} extra photos` },
  },
  // Optional "Storage instructions" shown on the product page; empty hides that panel.
  storage: { type: String, trim: true, default: '', maxlength: 600 },
  // Free-form slug rather than an enum so new categories don't need a schema change.
  category: { type: String, required: true, trim: true, lowercase: true, maxlength: 60, match: categorySlug },
  // What the product is (config/productTypes.ts), chosen by its seller. It also says which subcategory it is in. Missing on
  // listings from before types existed and in categories that have none. Never sent to shoppers.
  productType: { type: String, trim: true, lowercase: true, maxlength: 60, match: categorySlug },
  // With options: the label of the one whose price is shown.
  unit: { type: String, required: true, trim: true, maxlength: MAX_OPTION_LABEL },
  stock: { type: Number, required: true, default: 0, min: 0, validate: wholeNumber },
  // Left out entirely (not an empty list) for a product without saved options.
  variants: {
    type: [optionSchema], default: undefined,
    validate: { validator: (options?: unknown[]) => !options || options.length <= MAX_OPTIONS, message: `A product can have up to ${MAX_OPTIONS} selling options` },
  },
  isOrganic: { type: Boolean, default: false },
  // Owned by the review system; the product endpoints never write these.
  rating: { type: Number, default: 0, min: 0, max: 5 },
  reviewCount: { type: Number, default: 0, min: 0, validate: wholeNumber },
  discount: { type: Number, default: 0, min: 0, max: 100 },
  // Readable address: /products/cheese-200g. Made from the name once, then kept so links never break.
  slug: { type: String, trim: true, lowercase: true, maxlength: 140, match: categorySlug },
  // Optional search-engine overrides; empty means the page uses the name and description.
  seoTitle: { type: String, trim: true, default: '', maxlength: 70 },
  seoDescription: { type: String, trim: true, default: '', maxlength: 160 },
}, { timestamps: true, toJSON: { versionKey: false } });

// Each index matches a storefront query (controllers/productController.ts sorts):
// Phase 16: _id is part of the shop's sort orders (ties), so it is in the index too; then the index gives the whole
// order and a page stops after its 12 listings instead of sorting every match. See backend/DATABASE_INDEXES.md.
schema.index({ category: 1, price: 1, _id: 1 }); // a category by price, low to high (read backwards: high to low)
schema.index({ category: 1, createdAt: -1, _id: -1 }); // a category, newest first (the default)
schema.index({ createdAt: -1, _id: -1 }); // all products, newest first; also the category cover pictures
schema.index({ rating: -1, reviewCount: -1, _id: 1 }); // home page "Popular products", search results
schema.index({ discount: -1, _id: 1 }); // Flash Deals: on sale, biggest discount first
schema.index({ slug: 1 }, { unique: true, partialFilterExpression: { slug: { $type: 'string' } } });
schema.index({ vendorId: 1, createdAt: -1, _id: -1 }); // vendor inventory and listing pages
// Phase 16: the listings review queue (published and pending, longest waiting first) and the other moderation tabs
// that name both statuses: two equalities, then the sort. See backend/DATABASE_INDEXES.md.
schema.index({ moderationStatus: 1, publicationStatus: 1, updatedAt: 1, _id: 1 });
// Live changes (services/liveChanges.ts): the time of the newest change to any listing (admins) or to one seller's
// listings, so open screens can tell that something changed and load it again. Each check is read from the index alone.
schema.index({ updatedAt: -1 });
schema.index({ vendorId: 1, updatedAt: -1 });

schema.pre('validate', function () {
  if (this.isNew) {
    const greenFarm = this.vendorId?.equals(GREENFARM_VENDOR_ID);
    this.publicationStatus ??= greenFarm ? 'published' : 'draft';
    this.moderationStatus ??= greenFarm ? 'approved' : 'pending';
  }
  if (this.variants?.length) {
    for (const option of this.variants) {
      option.originalPrice ??= option.price;
      if (option.originalPrice < option.price) this.invalidate('variants', 'Original price cannot be lower than the selling price');
      option.discount = discountFor(option.price, option.originalPrice);
    }
    this.set(summaryOf(this.variants));
  }
  if (this.originalPrice == null) this.originalPrice = this.price;
  if (this.originalPrice < this.price) this.invalidate('originalPrice', 'Original price cannot be lower than the selling price');
  this.discount = discountFor(this.price, this.originalPrice);
});

// Products created without a slug get one from their name; a taken slug gets -2, -3, ...
// A slug never looks like a database ID, so /products/:idOrSlug is never ambiguous.
schema.pre('validate', async function () {
  if (this.slug) return;
  const base = (slugify(this.name || '') || 'product').slice(0, 120);
  const safe = /^[a-f0-9]{24}$/.test(base) ? `${base}-item` : base;
  const Model = this.constructor as mongoose.Model<unknown>;
  let candidate = safe;
  for (let n = 2; await Model.exists({ slug: sameText(candidate), _id: { $ne: this._id } }); n++) candidate = `${safe}-${n}`;
  this.slug = candidate;
});

export type ProductDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export default mongoose.model('Product', schema);
