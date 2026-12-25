/**
 * Product Boost packages (Sponsored Products, 2026-12-22): what a seller can buy, set only by the Super Admin
 * (controllers/boostController.ts). One document (_id "boost"). Until it is first saved boosts are off and there are
 * no packages, so nothing changes for sellers or shoppers.
 * - enabled: whether sellers can buy boosts now (running boosts keep running when it is switched off).
 * - packages: fixed prices for a number of days ("7 days, GH₵40"); an inactive package can't be bought. Sellers see them
 *   in the saved order. description: who it suits, in a few words. recommended: a badge on at most one package of each
 *   list. Both are missing in packages saved before 2026-12-23. Benefits are never saved: they are what the code does.
 *   places: where its boosts are shown (config/boostPlaces.ts); missing: everywhere boosts were shown before the Super
 *   Admin could choose.
 * - maxPerSeller: boosts one seller may have waiting for payment or running at the same time.
 * - storePackages: the same, for an Official Store advert (models/StoreBoost.ts): the seller's store and its products
 *   in their own row on the home page. One per seller at a time. Missing in documents saved before it existed.
 * - flyer: the promotional flyer on sellers' Home pages (services/boostFlyer.ts): whether it is shown, its words, picture
 *   and buttons, a version that grows when any of those change, and who changed it when. Missing until it is first saved;
 *   the starting flyer is used then. It has its own updatedAt: saving it leaves the document's alone, so a page with the
 *   packages open isn't refused because of the flyer, or the other way round.
 * A boost keeps a copy of the package it was bought with (models/ProductBoost.ts), so changing prices never changes a
 * boost already paid for. Module: promotions.
 */
import mongoose, { type InferSchemaType } from 'mongoose';
import { BOOST_PLACES } from '../config/boostPlaces.js';

export const MAX_PACKAGES = 8;
export const MAX_DESCRIPTION = 120;
export const BOOST_LIMITS = { days: [1, 60], price: [1, 100_000], maxPerSeller: [1, 20] } as const;

const twoDecimals = { validator: (value: number) => Number.isFinite(value) && Math.round(value * 100) / 100 === value, message: 'Use an amount with at most two decimal places' };
const pack = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 40 },
  days: { type: Number, required: true, min: BOOST_LIMITS.days[0], max: BOOST_LIMITS.days[1], validate: { validator: Number.isInteger, message: 'Use whole days' } },
  price: { type: Number, required: true, min: BOOST_LIMITS.price[0], max: BOOST_LIMITS.price[1], validate: twoDecimals },
  active: { type: Boolean, default: true },
  description: { type: String, trim: true, maxlength: MAX_DESCRIPTION },
  recommended: { type: Boolean },
  places: { type: [{ type: String, enum: BOOST_PLACES }], default: undefined },
});

export const FLYER_LIMITS = { headline: 80, description: 200, label: 24 } as const;
const flyerButton = new mongoose.Schema({ enabled: { type: Boolean, required: true }, label: { type: String, required: true, trim: true, maxlength: FLYER_LIMITS.label } }, { _id: false });
const flyer = new mongoose.Schema({
  enabled: { type: Boolean, required: true },
  headline: { type: String, required: true, trim: true, maxlength: FLYER_LIMITS.headline },
  description: { type: String, required: true, trim: true, maxlength: FLYER_LIMITS.description },
  image: { type: String, default: '', maxlength: 600 },
  wide: { type: Boolean, default: true },
  product: { type: flyerButton, required: true },
  store: { type: flyerButton, required: true },
  version: { type: Number, required: true, min: 1 },
  updatedAt: { type: Date, required: true },
  updatedBy: { type: String, default: '', maxlength: 254 },
}, { _id: false });

const schema = new mongoose.Schema({
  _id: { type: String, default: 'boost' },
  enabled: { type: Boolean, default: false },
  packages: { type: [pack], default: [], validate: { validator: (entries: unknown[]) => entries.length <= MAX_PACKAGES, message: `At most ${MAX_PACKAGES} packages` } },
  storePackages: { type: [pack], default: [], validate: { validator: (entries: unknown[]) => entries.length <= MAX_PACKAGES, message: `At most ${MAX_PACKAGES} packages` } },
  maxPerSeller: { type: Number, default: 3, min: BOOST_LIMITS.maxPerSeller[0], max: BOOST_LIMITS.maxPerSeller[1], validate: Number.isInteger },
  flyer: { type: flyer, default: undefined },
  updatedBy: { type: String, default: '', maxlength: 254 },
}, { timestamps: true, optimisticConcurrency: true });

export type BoostSettingsFields = InferSchemaType<typeof schema>;
export default mongoose.model('BoostSettings', schema);
