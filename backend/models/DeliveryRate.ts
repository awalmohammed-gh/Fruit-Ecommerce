/**
 * A delivery route with its own price (vendor checkout, delivery fees).
 *
 * Purpose: what GreenFarm charges to deliver an order collected in `fromRegion` to a customer in `toRegion`. Each end is
 * usually a region of Ghana, but can be more exact:
 *   - fromRegion: a region (every shop there), or one shop, written by sellerPlace();
 *   - toRegion: a region (all of it), or one town in it, written by townPlace().
 * The most exact route wins (services/deliveryFees.ts). A place with no route costs the standard fee; a route that is
 * not `active` means GreenFarm doesn't deliver it, and checkout stops before an order is placed.
 * Module: delivery. Read by services/deliveryFees.ts (one indexed lookup per quote), managed by platform staff with
 * delivery:write through controllers/deliveryRateController.ts.
 *
 * Audit: rates are never deleted. Removing one marks it `removed`: it no longer counts and leaves the list, and adding the
 * same route again brings it back with its history. Each change records who made it (the last 20 changes), so a fee can't
 * change silently. Regions and towns are those of config/regions.ts and config/towns.ts.
 */
import mongoose, { type InferSchemaType, type Types } from 'mongoose';
import { regions } from '../config/regions.js';
import { townNamed } from '../config/towns.js';

/** The most a delivery rate may be, in cedis: a typo guard, not a business rule. */
export const MAX_DELIVERY_RATE = 1000;
const HISTORY_KEPT = 20;

const SELLER = 'seller:';
const IN = ' > ';
/** How one shop is written in `fromRegion`. */
export const sellerPlace = (seller: Types.ObjectId | string) => `${SELLER}${String(seller)}`;
/** How one town is written in `toRegion`: "Greater Accra > Madina". */
export const townPlace = (region: string, town: string) => `${region}${IN}${town}`;
/** The shop in `fromRegion`; null when it is a whole region. */
export const sellerIn = (fromRegion: string) => fromRegion.startsWith(SELLER) ? fromRegion.slice(SELLER.length) : null;
/** The region, and the town if there is one, in `toRegion`. */
export function areaIn(toRegion: string) {
  const [region = '', town = ''] = toRegion.split(IN);
  return { region, town };
}
const isPickup = (value: string) => regions.includes(value) || /^seller:[0-9a-f]{24}$/.test(value);
const isArea = (value: string) => { const { region, town } = areaIn(value); return regions.includes(region) && (!town || !!townNamed(region, town)); };

const fee = {
  type: Number, required: true, min: 0, max: MAX_DELIVERY_RATE,
  validate: { validator: (value: number) => Number.isFinite(value) && Math.round(value * 100) / 100 === value,
    message: 'Use an amount with at most two decimal places' },
} as const;

const change = new mongoose.Schema({
  fee, active: { type: Boolean, required: true },
  // Only on the entry of a removal.
  removed: Boolean,
  by: { type: String, required: true, maxlength: 254 },
  at: { type: Date, default: Date.now },
}, { _id: false });

const schema = new mongoose.Schema({
  fromRegion: { type: String, required: true, immutable: true, validate: { validator: isPickup, message: 'Choose where orders are collected' } },
  toRegion: { type: String, required: true, immutable: true, validate: { validator: isArea, message: 'Choose where orders are delivered' } },
  fee,
  active: { type: Boolean, default: true },
  removed: { type: Boolean, default: false },
  updatedBy: { type: String, required: true, maxlength: 254 },
  history: { type: [change], default: [], validate: (entries: unknown[]) => entries.length <= HISTORY_KEPT },
}, { timestamps: true, optimisticConcurrency: true });

// One rate per route; also the lookup every checkout quote makes.
schema.index({ fromRegion: 1, toRegion: 1 }, { unique: true });

export { HISTORY_KEPT };
export type DeliveryRateFields = InferSchemaType<typeof schema>;
export default mongoose.model('DeliveryRate', schema);
