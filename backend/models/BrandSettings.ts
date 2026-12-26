/**
 * The packages brands can buy, the design fee and the room for brand adverts (2026-12-22).
 * Module: brand advertising (BRAND_ADVERTISING.md). One document (_id "brands"), saved only by the Super Admin
 * (services/brandSettings.ts). Until it is first saved there are the four usual packages without a price: the request
 * page then says "We send you the price".
 * - packages: always the same four keys; name, places, days, price and whether it is offered can change. Price 0: none yet.
 *   recommended: a badge on at most one of them (2026-12-26); missing in packages saved before that.
 * - designFee: added when GreenFarm makes the picture for the brand; 0 means no price yet.
 * - room: how many adverts may run in one place at the same time, so each brand gets the turns it paid for.
 * A request and a campaign keep the price they were made with, so a new price never changes an old agreement.
 * Documents saved before the packages existed also have `prices` (a day's price for each place); it is no longer read.
 */
import mongoose, { type InferSchemaType } from 'mongoose';
import { BRAND_CAMPAIGN_LIMITS, BRAND_PLACES } from './BrandCampaign.js';

export const BRAND_ROOM = { usual: 3, max: 10 } as const;
export const MAX_PACKAGE_PRICE = 100_000;
export const PACKAGE_KEYS = ['starter', 'standard', 'premium', 'full'] as const;
export type PackageKey = typeof PACKAGE_KEYS[number];
export interface BrandPackage { key: PackageKey; name: string; places: (typeof BRAND_PLACES[number])[]; days: number; price: number; active: boolean; recommended?: boolean }
export const USUAL_PACKAGES: BrandPackage[] = [
  { key: 'starter', name: 'Starter', places: ['category'], days: 7, price: 0, active: true },
  { key: 'standard', name: 'Standard', places: ['home-row'], days: 14, price: 0, active: true },
  { key: 'premium', name: 'Premium', places: ['home-banner'], days: 30, price: 0, active: true },
  { key: 'full', name: 'Full', places: [...BRAND_PLACES], days: 30, price: 0, active: true },
];

const packageSchema = new mongoose.Schema({
  key: { type: String, enum: PACKAGE_KEYS, required: true },
  name: { type: String, required: true, trim: true, maxlength: 40 },
  places: { type: [{ type: String, enum: BRAND_PLACES }], required: true },
  days: { type: Number, required: true, min: 1, max: BRAND_CAMPAIGN_LIMITS.days, validate: Number.isInteger },
  price: { type: Number, default: 0, min: 0, max: MAX_PACKAGE_PRICE },
  active: { type: Boolean, default: true },
  recommended: { type: Boolean },
}, { _id: false });

const each = (type: object) => Object.fromEntries(BRAND_PLACES.map((place) => [place, type])) as Record<typeof BRAND_PLACES[number], object>;
const schema = new mongoose.Schema({
  _id: { type: String, default: 'brands' },
  packages: { type: [packageSchema], default: undefined },
  designFee: { type: Number, default: 0, min: 0, max: MAX_PACKAGE_PRICE },
  room: each({ type: Number, default: BRAND_ROOM.usual, min: 1, max: BRAND_ROOM.max, validate: Number.isInteger }),
  updatedBy: { type: String, default: '', maxlength: 254 },
}, { timestamps: true });

export type BrandSettingsFields = InferSchemaType<typeof schema>;
export default mongoose.model('BrandSettings', schema);
