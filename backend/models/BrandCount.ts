/**
 * How often a paid brand advert was seen and clicked: one total for each campaign, day and place (2026-12-22).
 * Module: brand advertising, step 3 (BRAND_ADVERTISING.md). Written and read only by services/brandCounts.ts.
 * Totals only: nothing about the shopper, their device or the page before is ever kept.
 */
import mongoose from 'mongoose';
import { BRAND_PLACES } from './BrandCampaign.js';

const schema = new mongoose.Schema({
  campaign: { type: mongoose.Schema.Types.ObjectId, ref: 'BrandCampaign', required: true },
  // The day's first moment in Accra, which is UTC all year.
  day: { type: Date, required: true },
  place: { type: String, enum: BRAND_PLACES, required: true },
  views: { type: Number, default: 0, min: 0 },
  clicks: { type: Number, default: 0, min: 0 },
}, { versionKey: false });

// One total each, also when two shoppers are counted at the same moment.
schema.index({ campaign: 1, day: 1, place: 1 }, { unique: true });

export default mongoose.model('BrandCount', schema);
