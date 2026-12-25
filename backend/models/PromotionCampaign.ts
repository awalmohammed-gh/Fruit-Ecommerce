/**
 * PromotionCampaign (Phase 10 step 5): a marketplace promotion that GreenFarm runs over discounts that already
 * exist. Module: marketplace curation. A new collection; no existing record changes shape.
 *
 * A campaign has a name, a public address (slug), dates, an optional banner and headline, and its contents. The
 * contents are either products the admin picked (`mode: 'products'`, in order) or a category with a minimum
 * discount (`mode: 'category'`). Only listings already on sale qualify: the discount is the one the seller set
 * (originalPrice above price), or GreenFarm's own for its own products. A campaign stores IDs and rules only. It
 * never stores or changes a price, so an admin can't reprice a seller's listing through it.
 *
 * Lifecycle: a draft (published false) is private and may be deleted. Publishing makes it public from startsAt to
 * endsAt. A published campaign can be edited while it hasn't ended and can be ended early, but can't be deleted or
 * moved back to draft, so the record of what shoppers and sellers were shown stays.
 *
 * Audit: `history` keeps who did what and when (created, edited, published, ended), newest last, capped at
 * CAMPAIGN_LIMITS.history entries. `notifiedProducts` lists the independent sellers' listings whose sellers were told that the
 * listing is included, so a later save doesn't notify them again. Each inclusion is also a VendorActivity event the
 * seller sees in their own activity feed (services/promotions.ts).
 *
 * Added 2026-12-25, all optional so older campaigns need no change: `note` (for staff only, never sent to shoppers or
 * sellers), `placements` (where the banner shows; missing means everywhere) and `counts` (how often the banner was seen
 * and opened, and the campaign's products opened: services/promotionCounts.ts).
 * Used by services/promotions.ts, services/promotionCounts.ts and controllers/promotionController.ts.
 */
import mongoose from 'mongoose';
import { categorySlug } from './Product.js';

export const CAMPAIGN_LIMITS = {
  name: 80, slug: 60, headline: 200, note: 300, products: 24, shown: 48, history: 100, days: 92,
  minDiscount: { min: 1, max: 90 },
} as const;
export const campaignModes = ['products', 'category'] as const;
/** Where a campaign's banner can show: the home page and the deals page. */
export const campaignPlacements = ['home', 'deals'] as const;
export type CampaignPlacement = typeof campaignPlacements[number];
export const campaignActions = ['created', 'edited', 'published', 'ended'] as const;

const historySchema = new mongoose.Schema({
  action: { type: String, enum: campaignActions, required: true },
  actor: { type: String, required: true },
  // A managed operator's account ID stays stable across email changes.
  actorId: { type: String, maxlength: 40 },
  at: { type: Date, required: true },
  // What changed, in a few words (e.g. "Products: 3 added, 1 removed"). Never a price.
  note: { type: String, trim: true, maxlength: 300 },
}, { _id: false });

const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: CAMPAIGN_LIMITS.name },
  slug: { type: String, required: true, trim: true, lowercase: true, maxlength: CAMPAIGN_LIMITS.slug, match: categorySlug },
  headline: { type: String, trim: true, maxlength: CAMPAIGN_LIMITS.headline, default: '' },
  banner: { type: String, trim: true, maxlength: 2048, default: '' },
  note: { type: String, trim: true, maxlength: CAMPAIGN_LIMITS.note },
  placements: { type: [{ type: String, enum: campaignPlacements }], default: undefined },
  startsAt: { type: Date, required: true },
  endsAt: { type: Date, required: true },
  published: { type: Boolean, default: false, required: true },
  publishedAt: { type: Date, default: null },
  mode: { type: String, enum: campaignModes, required: true },
  // mode 'products': the admin's picks, in order.
  products: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }], default: [] },
  // mode 'category': every live listing in the category whose own discount is at least minDiscount percent.
  category: { type: String, trim: true, lowercase: true, maxlength: 60, match: categorySlug, default: undefined },
  minDiscount: { type: Number, min: CAMPAIGN_LIMITS.minDiscount.min, max: CAMPAIGN_LIMITS.minDiscount.max, default: undefined },
  notifiedProducts: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }], default: [] },
  history: { type: [historySchema], default: [] },
  // Totals only, nothing about the shopper. No defaults: a missing number is 0, so saving a form never writes them.
  counts: { views: { type: Number, min: 0 }, clicks: { type: Number, min: 0 }, products: { type: Number, min: 0 } },
  createdBy: { type: String, required: true },
  updatedBy: { type: String, required: true },
}, { timestamps: true, versionKey: false });

schema.pre('validate', function () {
  if (this.endsAt && this.startsAt && this.endsAt <= this.startsAt) this.invalidate('endsAt', 'The campaign must end after it starts');
  if (this.mode === 'products' && this.products.length > CAMPAIGN_LIMITS.products)
    this.invalidate('products', `A campaign can have at most ${CAMPAIGN_LIMITS.products} products`);
  if (this.mode === 'category' && (!this.category || this.minDiscount == null))
    this.invalidate('category', 'Choose the category and the smallest discount');
});

schema.index({ slug: 1 }, { unique: true });
schema.index({ published: 1, endsAt: 1 }); // the running campaigns
schema.index({ createdAt: -1 }); // the admin list, newest first

const PromotionCampaign = mongoose.model('PromotionCampaign', schema);
export type CampaignDocument = InstanceType<typeof PromotionCampaign>;
export type CampaignState = 'draft' | 'scheduled' | 'running' | 'ended';

/** Where a campaign is in its life right now. */
export function campaignState(campaign: { published: boolean; startsAt: Date; endsAt: Date }, now = new Date()): CampaignState {
  if (!campaign.published) return 'draft';
  if (campaign.endsAt <= now) return 'ended';
  return campaign.startsAt > now ? 'scheduled' : 'running';
}

/** The placements of a campaign: one saved before they existed shows everywhere. */
export const placementsOf = (campaign: { placements?: readonly string[] | null }) =>
  campaignPlacements.filter((place) => !campaign.placements?.length || campaign.placements.includes(place));

/** The filter for campaigns in one state: the same rules as campaignState, for the database. */
export function inState(state: CampaignState, now = new Date()) {
  if (state === 'draft') return { published: false };
  if (state === 'ended') return { published: true, endsAt: { $lte: now } };
  if (state === 'scheduled') return { published: true, startsAt: { $gt: now }, endsAt: { $gt: now } };
  return runningCampaign(now);
}

/** The filter for campaigns shoppers may see right now. */
export const runningCampaign = (now = new Date()) => ({ published: true, startsAt: { $lte: now }, endsAt: { $gt: now } });

export default PromotionCampaign;
