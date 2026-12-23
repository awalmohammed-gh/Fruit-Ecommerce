/**
 * Everything the admin edits about the storefront except promotional banners (see Banner.ts). Module: storefront
 * content. There is exactly one document, found by key "site" (services/content.ts creates it on first read).
 * The blocks in CONTENT_BLOCKS are saved one at a time from Admin → Storefront (controllers/contentController.ts).
 * Phase 10 step 4 adds `featured`: the marketplace's featured products and sellers, as ordered ID lists. It is not
 * a Settings block: only services/featured.ts writes it, behind marketplace:manage, with who saved it and when.
 * Featuring stores IDs only and never changes a product, a price or a seller's business record.
 */
import mongoose, { type InferSchemaType } from 'mongoose';
import { SEO_DEFAULTS } from '../config/siteDefaults.js';
import { HOME_DEFAULTS, HOME_LIMITS, HOME_SECTIONS } from '../config/homeSections.js';

const text = (maxlength: number) => ({ type: String, trim: true, default: '', maxlength });

// One hero picture with its words. Single mode uses `hero.single`; slider mode uses `hero.slides`, in array order.
const slide = new mongoose.Schema({
  image: text(2048),
  label: text(60),
  heading: text(90),
  // Shown on its own line in the accent colour, after the heading.
  highlight: text(60),
  description: text(240),
  primaryText: text(30),
  primaryLink: text(300),
  secondaryText: text(30),
  secondaryLink: text(300),
  active: { type: Boolean, default: true },
});

// An advertisement block on the home page (delivery partner recruitment, deals strip).
const advert = new mongoose.Schema({
  active: { type: Boolean, default: true },
  label: text(60),
  title: text(90),
  description: text(300),
  points: { type: [text(60)], default: [] },
  ctaText: text(30),
  ctaLink: text(300),
  image: text(2048),
}, { _id: false });

const sectionHeading = new mongoose.Schema({ eyebrow: text(60), heading: text(80), description: text(200) }, { _id: false });

const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, immutable: true },
  store: {
    description: text(300),
    address: text(160),
    phone: text(25),
    email: text(254),
  },
  announcement: {
    active: { type: Boolean, default: true },
    message: text(90),
    secondary: text(90),
    // Optional page or web address the first message opens.
    link: text(300),
    // More messages that take turns with the first one in the bar (none until the admin adds them), each with an
    // optional link, and how many seconds each one stays.
    messages: { type: [new mongoose.Schema({ text: text(90), link: text(300) }, { _id: false })], default: [] },
    seconds: { type: Number, min: 3, max: 15, default: 5 },
  },
  hero: {
    mode: { type: String, enum: ['single', 'slider'], default: 'single' },
    // Seconds between slides; 0 turns automatic sliding off.
    autoplaySeconds: { type: Number, min: 0, max: 30, default: 6 },
    single: { type: slide, default: () => ({}) },
    slides: { type: [slide], default: [] },
  },
  sections: {
    features: { type: [new mongoose.Schema({ title: text(40), description: text(80) }, { _id: false })], default: [] },
    categories: { type: sectionHeading, default: () => ({}) },
    popular: { type: sectionHeading, default: () => ({}) },
  },
  // The home page's product sections (config/homeSections.ts): the low-stock level product cards use everywhere, the
  // Affordable Finds price range, how many products a row shows, and the rows the admin switched off.
  home: {
    lowStockAt: { type: Number, min: HOME_LIMITS.lowStockAt[0], max: HOME_LIMITS.lowStockAt[1], default: HOME_DEFAULTS.lowStockAt },
    affordableMin: { type: Number, min: HOME_LIMITS.price[0], max: HOME_LIMITS.price[1], default: HOME_DEFAULTS.affordableMin },
    affordableMax: { type: Number, min: HOME_LIMITS.price[0], max: HOME_LIMITS.price[1], default: HOME_DEFAULTS.affordableMax },
    perSection: { type: Number, min: HOME_LIMITS.perSection[0], max: HOME_LIMITS.perSection[1], default: HOME_DEFAULTS.perSection },
    hidden: { type: [{ type: String, enum: HOME_SECTIONS }], default: [] },
  },
  ads: {
    partner: { type: advert, default: () => ({}) },
    newsletter: { type: advert, default: () => ({}) },
  },
  // Search and sharing defaults (Storefront → Search & sharing). Each field has a default, so older documents get them too.
  seo: {
    siteName: { type: String, trim: true, default: SEO_DEFAULTS.siteName, maxlength: 60 },
    defaultTitle: { type: String, trim: true, default: SEO_DEFAULTS.defaultTitle, maxlength: 70 },
    defaultDescription: { type: String, trim: true, default: SEO_DEFAULTS.defaultDescription, maxlength: 160 },
    socialImage: { type: String, trim: true, default: SEO_DEFAULTS.socialImage, maxlength: 2048 },
    // The browser tab icon. Empty: the storefront's built-in /favicon.png.
    favicon: { type: String, trim: true, default: '', maxlength: 2048 },
  },
  // Featured sellers, in the order shoppers see them (Admin → Featured). Sellers that stop being public stay listed
  // here but are left out of what shoppers get. updatedAt guards against two admins saving at once.
  featured: {
    // No longer used since 2026-12-22 (paid Sponsored Products replaced featured products). Kept so the saved list
    // stays in the database as it was; nothing reads or writes it.
    products: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }], default: [] },
    sellers: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Vendor' }], default: [] },
    updatedBy: { type: String, default: '' },
    updatedById: { type: String, default: '' },
    updatedAt: { type: Date, default: null },
  },
}, { timestamps: true, toJSON: { versionKey: false } });

export type SiteContent = InferSchemaType<typeof schema>;
export const CONTENT_BLOCKS = ['store', 'announcement', 'hero', 'sections', 'home', 'ads', 'seo'] as const;
export type ContentBlock = typeof CONTENT_BLOCKS[number];
export default mongoose.model('SiteContent', schema);
