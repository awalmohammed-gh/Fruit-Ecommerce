/**
 * A delivery rate from one region to another (vendor checkout, delivery fees).
 *
 * Purpose: what GreenFarm charges to deliver one seller's order collected in `fromRegion` (the seller's pickup region)
 * to a customer in `toRegion`. A route with no rate costs the default fee (config/pricing.ts deliveryFee); a rate that
 * is not `active` means GreenFarm doesn't deliver that route, and checkout stops before an order is placed.
 * Module: delivery. Read by services/deliveryFees.ts (one indexed lookup per quote), managed by platform staff with
 * delivery:write through controllers/deliveryRateController.ts.
 *
 * Audit: rates are never deleted. Each change records who made it in `history` (the last 20 changes), so a fee can't
 * change silently. Regions are the 16 Ghana regions of config/regions.ts, the same list addresses and sellers use.
 */
import mongoose, { type InferSchemaType } from 'mongoose';
import { regions } from '../config/regions.js';

/** The most a delivery rate may be, in cedis: a typo guard, not a business rule. */
export const MAX_DELIVERY_RATE = 1000;
const HISTORY_KEPT = 20;

const fee = {
  type: Number, required: true, min: 0, max: MAX_DELIVERY_RATE,
  validate: { validator: (value: number) => Number.isFinite(value) && Math.round(value * 100) / 100 === value,
    message: 'Use an amount with at most two decimal places' },
} as const;

const change = new mongoose.Schema({
  fee, active: { type: Boolean, required: true },
  by: { type: String, required: true, maxlength: 254 },
  at: { type: Date, default: Date.now },
}, { _id: false });

const schema = new mongoose.Schema({
  fromRegion: { type: String, required: true, enum: regions, immutable: true },
  toRegion: { type: String, required: true, enum: regions, immutable: true },
  fee,
  active: { type: Boolean, default: true },
  updatedBy: { type: String, required: true, maxlength: 254 },
  history: { type: [change], default: [], validate: (entries: unknown[]) => entries.length <= HISTORY_KEPT },
}, { timestamps: true, optimisticConcurrency: true });

// One rate per route; also the lookup every checkout quote makes.
schema.index({ fromRegion: 1, toRegion: 1 }, { unique: true });

export { HISTORY_KEPT };
export type DeliveryRateFields = InferSchemaType<typeof schema>;
export default mongoose.model('DeliveryRate', schema);
