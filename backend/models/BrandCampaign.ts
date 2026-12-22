/**
 * One paid advert of an outside brand (2026-12-22): its pictures, where it goes, its days and the agreed price.
 * Module: brand advertising (BRAND_ADVERTISING.md). Its own collection, so GreenFarm's normal banners (models/Banner.ts)
 * and hero slides are never touched. Written only by services/brandAdverts.ts.
 *
 * `status` is what staff decided; whether it is waiting for payment, scheduled, running or over follows from the
 * payment, the dates and the brand (campaignState there), so an advert ends by itself with no job to run:
 * - draft: being prepared, or taken back for changes; the only status in which it can be edited;
 * - submitted: waiting for the Super Admin;
 * - approved: may run once it is paid and its days have come;
 * - paused: approved, but held back for now;
 * - cancelled: for good.
 * `payment` is there only once Finance has confirmed the money. The price can't change while it is.
 * `history` keeps who did what and when, newest last.
 */
import mongoose, { type HydratedDocument, type InferSchemaType } from 'mongoose';
import { categorySlug } from './Product.js';

/** Where an advert can go: a slide in the home banner, a wide advert between home rows, one on category pages. */
export const BRAND_PLACES = ['home-banner', 'home-row', 'category'] as const;
export const CAMPAIGN_STATUSES = ['draft', 'submitted', 'approved', 'paused', 'cancelled'] as const;
export const PAYMENT_METHODS = ['bank', 'mobile-money', 'cheque', 'cash'] as const;
export const HISTORY_ACTIONS = ['created', 'edited', 'submitted', 'approved', 'sent-back', 'reopened', 'paused', 'resumed', 'cancelled', 'moved', 'payment-confirmed', 'payment-undone'] as const;
export const BRAND_CAMPAIGN_LIMITS = { name: 80, alt: 160, link: 500, days: 366, price: 1_000_000, history: 100, note: 300, reference: 80 } as const;

const paymentSchema = new mongoose.Schema({
  method: { type: String, enum: PAYMENT_METHODS, required: true },
  // The bank's, mobile money's or cheque's own number; for cash, GreenFarm's receipt number.
  reference: { type: String, required: true, trim: true, maxlength: BRAND_CAMPAIGN_LIMITS.reference },
  amount: { type: Number, required: true, min: 1 },
  receivedOn: { type: Date, required: true },
  confirmedBy: { type: String, required: true, maxlength: 254 },
  confirmedAt: { type: Date, required: true },
}, { _id: false });

const historySchema = new mongoose.Schema({
  action: { type: String, enum: HISTORY_ACTIONS, required: true },
  actor: { type: String, required: true, maxlength: 254 },
  at: { type: Date, required: true },
  note: { type: String, trim: true, maxlength: BRAND_CAMPAIGN_LIMITS.note },
}, { _id: false });

const schema = new mongoose.Schema({
  brand: { type: mongoose.Schema.Types.ObjectId, ref: 'Brand', required: true },
  // For staff only, e.g. "Easter cooking oil".
  name: { type: String, required: true, trim: true, maxlength: BRAND_CAMPAIGN_LIMITS.name },
  places: { type: [{ type: String, enum: BRAND_PLACES }], required: true },
  // For the category place: one category's page, or "" for every category page.
  category: { type: String, trim: true, lowercase: true, default: '', maxlength: 60, validate: (value: string) => !value || categorySlug.test(value) },
  // One picture for wide screens and one for phones; empty only while it is a draft.
  wideImage: { type: String, trim: true, default: '', maxlength: 2048 },
  phoneImage: { type: String, trim: true, default: '', maxlength: 2048 },
  // What the picture says, for people who can't see it.
  alt: { type: String, trim: true, default: '', maxlength: BRAND_CAMPAIGN_LIMITS.alt },
  link: { type: String, trim: true, default: '', maxlength: BRAND_CAMPAIGN_LIMITS.link },
  // Exact moments: it may be shown from startsAt until endsAt, a whole number of days later.
  startsAt: { type: Date, required: true },
  endsAt: { type: Date, required: true },
  price: { type: Number, required: true, min: 1, max: BRAND_CAMPAIGN_LIMITS.price },
  status: { type: String, enum: CAMPAIGN_STATUSES, default: 'draft', required: true },
  payment: { type: paymentSchema, default: undefined },
  history: { type: [historySchema], default: [] },
  createdBy: { type: String, required: true, maxlength: 254, immutable: true },
  approvedBy: { type: String, default: '', maxlength: 254 },
}, { timestamps: true, optimisticConcurrency: true });

schema.index({ createdAt: -1 });
schema.index({ brand: 1, createdAt: -1 });
// What may be running, and Finance's list.
schema.index({ status: 1, endsAt: 1 });
// One payment can pay for one campaign only.
schema.index({ 'payment.method': 1, 'payment.reference': 1 }, { unique: true, partialFilterExpression: { 'payment.reference': { $type: 'string' } } });

export type BrandCampaignFields = InferSchemaType<typeof schema>;
export type BrandCampaignDocument = HydratedDocument<BrandCampaignFields>;
export default mongoose.model('BrandCampaign', schema);
