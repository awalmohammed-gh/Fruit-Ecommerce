/**
 * Delivery fees for one seller's order (vendor checkout).
 *
 * Purpose: decides what delivery costs, and whether GreenFarm delivers at all, from the seller's pickup region to the
 * customer's saved address. The storefront never sends or calculates a fee: services/checkout.ts asks here for every
 * quote and again when the order is placed.
 * Module: delivery. Dependencies: models/DeliveryRate.ts, models/Vendor.ts (the private administration region the
 * seller gave when applying), config/pricing.ts (GreenFarm's store region and the default fee).
 *
 * Rules, in order:
 * 1. The pickup region: GreenFarm's store (pricing.storeRegion), or the seller's administration.region. A seller with
 *    no usable region is charged the default fee, the same as before rates existed.
 * 2. The rate for that route (one indexed read). Inactive: not delivered, and checkout stops. No rate: the default
 *    fee, so routes cost what they always did until platform staff set one.
 * 3. Free delivery over pricing.freeDeliveryOver is applied afterwards by orderTotals, whatever the rate.
 *
 * Privacy: the seller's region stays on the server. Callers only show the customer's own region.
 */
import type { ClientSession, Types } from 'mongoose';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { pricing } from '../config/pricing.js';
import { regions } from '../config/regions.js';
import DeliveryRate from '../models/DeliveryRate.js';
import Vendor from '../models/Vendor.js';

export interface DeliveryFee {
  /** The rate before free delivery is applied (orderTotals does that). */
  fee: number;
  /** False when GreenFarm doesn't deliver this route: the order can't be placed. */
  available: boolean;
  /** The customer's region, shown back to them. */
  toRegion: string;
}

/** Where this seller's orders are collected. Reads: Vendor (its private region) for independent sellers only. */
async function pickupRegion(vendorId: Types.ObjectId, session: ClientSession | null) {
  if (vendorId.equals(GREENFARM_VENDOR_ID)) return pricing.storeRegion;
  const vendor = await Vendor.findById(vendorId).select('administration.region').session(session).lean();
  const region = vendor?.administration?.region;
  return region && regions.includes(region) ? region : null;
}

/**
 * The delivery fee from `vendorId`'s pickup region to `toRegion`.
 * Reads: Vendor (independent sellers), DeliveryRate (one lookup by its unique route index).
 */
export async function deliveryFeeFor(vendorId: Types.ObjectId, toRegion: string, session: ClientSession | null = null): Promise<DeliveryFee> {
  const fromRegion = await pickupRegion(vendorId, session);
  const rate = fromRegion
    ? await DeliveryRate.findOne({ fromRegion, toRegion }).select('fee active').session(session).lean()
    : null;
  if (rate && !rate.active) return { fee: pricing.deliveryFee, available: false, toRegion };
  return { fee: rate?.fee ?? pricing.deliveryFee, available: true, toRegion };
}
