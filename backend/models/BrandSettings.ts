/**
 * Prices and room for brand adverts (2026-12-22): what a day in each place costs and how many adverts may share it.
 * Module: brand advertising (BRAND_ADVERTISING.md). One document (_id "brands"), saved only by the Super Admin
 * (services/brandSettings.ts). Until it is first saved there are no prices: the request page then says "We will send
 * you the price".
 * - prices: GH₵ a day for each place; 0 means no price yet.
 * - room: how many adverts may run in one place at the same time, so each brand gets the turns it paid for.
 * A request and a campaign keep the price they were made with, so a new price never changes an old agreement.
 */
import mongoose, { type InferSchemaType } from 'mongoose';
import { BRAND_PLACES } from './BrandCampaign.js';

export const BRAND_ROOM = { usual: 3, max: 10 } as const;
export const MAX_DAY_PRICE = 100_000;

const each = (type: object) => Object.fromEntries(BRAND_PLACES.map((place) => [place, type])) as Record<typeof BRAND_PLACES[number], object>;
const schema = new mongoose.Schema({
  _id: { type: String, default: 'brands' },
  prices: each({ type: Number, default: 0, min: 0, max: MAX_DAY_PRICE }),
  room: each({ type: Number, default: BRAND_ROOM.usual, min: 1, max: BRAND_ROOM.max, validate: Number.isInteger }),
  updatedBy: { type: String, default: '', maxlength: 254 },
}, { timestamps: true });

export type BrandSettingsFields = InferSchemaType<typeof schema>;
export default mongoose.model('BrandSettings', schema);
