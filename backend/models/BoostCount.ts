/**
 * How often a paid boost was seen and opened: one total for each boost, day and place (2026-12-23).
 * Module: promotions, step 5 part B (BOOSTS_V2.md). Written and read only by services/boostCounts.ts.
 * Totals only: nothing about the shopper, their device or the page before is ever kept.
 */
import mongoose from 'mongoose';

/** Where shoppers see a boost: a Product Boost in the first three, a Store Boost on the home and Vendors pages. */
export const BOOST_PLACES = ['home', 'category', 'search', 'vendors'] as const;
export type BoostPlace = typeof BOOST_PLACES[number];

const schema = new mongoose.Schema({
  // A ProductBoost or a StoreBoost, by kind.
  boost: { type: mongoose.Schema.Types.ObjectId, required: true },
  kind: { type: String, enum: ['product', 'store'], required: true },
  // The day's first moment in Accra, which is UTC all year.
  day: { type: Date, required: true },
  place: { type: String, enum: BOOST_PLACES, required: true },
  views: { type: Number, default: 0, min: 0 },
  clicks: { type: Number, default: 0, min: 0 },
}, { versionKey: false });

// One total each, also when two shoppers are counted at the same moment. Finds one boost's totals too.
schema.index({ boost: 1, day: 1, place: 1 }, { unique: true });

export default mongoose.model('BoostCount', schema);
