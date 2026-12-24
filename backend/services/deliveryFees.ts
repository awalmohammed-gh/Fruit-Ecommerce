/**
 * Delivery fees for one seller's order (vendor checkout).
 *
 * Purpose: decides what delivery costs, and whether GreenFarm delivers at all, from the seller's pickup region to the
 * customer's saved address. The storefront never sends or calculates a fee: services/checkout.ts asks here for every
 * quote and again when the order is placed.
 * Module: delivery. Dependencies: models/DeliverySettings.ts (the charges administrators set), models/DeliveryRate.ts,
 * models/Vendor.ts (the private administration region the seller gave when applying), config/pricing.ts (GreenFarm's
 * store region and the starting charges).
 *
 * Rules, in order:
 * 1. The pickup region: GreenFarm's store (pricing.storeRegion), or the seller's administration.region. A seller with
 *    no usable region is charged the default fee, the same as before rates existed.
 * 2. The rate for that route (one indexed read). Inactive: not delivered, and checkout stops. No rate: the default
 *    fee, so routes cost what they always did until platform staff set one.
 * 3. orderTotals then charges that fee once for each different product. Delivery is free when administrators switched the
 *    fee off, or above the free-delivery level.
 *    A route that isn't delivered stays undeliverable either way. GreenFarm delivers to all 16 regions of Ghana.
 *
 * Privacy: the seller's region stays on the server. Callers only show the customer's own region.
 */
import type { ClientSession, Types } from 'mongoose';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { pricing, type DeliveryCharges } from '../config/pricing.js';
import { regions } from '../config/regions.js';
import { financeSettings, taxPercent } from './finance.js';
import DeliveryRate from '../models/DeliveryRate.js';
import DeliverySettings from '../models/DeliverySettings.js';
import Vendor from '../models/Vendor.js';

export interface DeliveryFee {
  /** What one product costs on this route, before free delivery is applied (orderTotals does that). */
  fee: number;
  /** False when GreenFarm doesn't deliver this route: the order can't be placed. */
  available: boolean;
  /** The customer's region, shown back to them. */
  toRegion: string;
  /** Where the seller's goods are collected; null when the seller has no usable region. Never sent to the browser. */
  fromRegion?: string | null;
}

/**
 * The delivery charges in force, and the tax: what administrators saved, or the starting values. Read afresh each time
 * (two lookups by _id), so switching the fee or the tax off reaches the next cart, quote and order straight away.
 */
export async function deliveryCharges(session: ClientSession | null = null): Promise<DeliveryCharges> {
  const read = () => DeliverySettings.findById('delivery').select('feeEnabled deliveryFee freeDeliveryEnabled freeDeliveryOver').session(session).lean();
  // A transaction does one thing at a time.
  const [saved, finance] = session ? [await read(), await financeSettings(session)] : await Promise.all([read(), financeSettings()]);
  return {
    feeEnabled: saved?.feeEnabled ?? true, deliveryFee: saved?.deliveryFee ?? pricing.deliveryFee,
    freeDeliveryEnabled: saved?.freeDeliveryEnabled ?? true, freeDeliveryOver: saved?.freeDeliveryOver ?? pricing.freeDeliveryOver,
    taxRate: taxPercent(finance) / 100,
  };
}

/** Where this seller's orders are collected. Reads: Vendor (its private region) for independent sellers only. */
export async function pickupRegion(vendorId: Types.ObjectId, session: ClientSession | null) {
  if (vendorId.equals(GREENFARM_VENDOR_ID)) return pricing.storeRegion;
  const vendor = await Vendor.findById(vendorId).select('administration.region').session(session).lean();
  return regionOf(vendorId, vendor);
}

/** pickupRegion for a seller already read with its `administration.region`: the same answer, without another lookup. */
export function regionOf(vendorId: Types.ObjectId, vendor: { administration?: { region?: string | null } | null } | null | undefined) {
  if (vendorId.equals(GREENFARM_VENDOR_ID)) return pricing.storeRegion;
  const region = vendor?.administration?.region;
  return region && regions.includes(region) ? region : null;
}

/** The fee on one route from its saved rate (none saved: the default fee). A switched-off route can't be delivered. */
function feeOnRoute(rate: { fee: number; active: boolean } | null | undefined, fromRegion: string | null, toRegion: string, charges: DeliveryCharges): DeliveryFee {
  if (rate && !rate.active) return { fee: charges.deliveryFee, available: false, toRegion, fromRegion };
  return { fee: rate?.fee ?? charges.deliveryFee, available: true, toRegion, fromRegion };
}

/**
 * deliveryFeeFor for several sellers whose pickup regions are already known (regionOf), in the same order: one
 * DeliveryRate read for all of them instead of one each. Reads: DeliveryRate (its unique route index).
 */
export async function deliveryFeesFrom(fromRegions: (string | null)[], toRegion: string, charges: DeliveryCharges, session: ClientSession | null = null): Promise<DeliveryFee[]> {
  const wanted = [...new Set(fromRegions.filter((region): region is string => !!region))];
  const rates = wanted.length
    ? await DeliveryRate.find({ fromRegion: { $in: wanted }, toRegion }).select('fromRegion fee active').session(session).lean()
    : [];
  const rateFrom = new Map(rates.map((rate) => [rate.fromRegion, rate]));
  return fromRegions.map((fromRegion) => feeOnRoute(fromRegion ? rateFrom.get(fromRegion) : null, fromRegion, toRegion, charges));
}

/**
 * The delivery fee from `vendorId`'s pickup region to `toRegion`; `charges` are the current ones (deliveryCharges).
 * Reads: Vendor (independent sellers), DeliveryRate (one lookup by its unique route index).
 */
export async function deliveryFeeFor(vendorId: Types.ObjectId, toRegion: string, charges: DeliveryCharges, session: ClientSession | null = null): Promise<DeliveryFee> {
  const fromRegion = await pickupRegion(vendorId, session);
  const rate = fromRegion
    ? await DeliveryRate.findOne({ fromRegion, toRegion }).select('fee active').session(session).lean()
    : null;
  return feeOnRoute(rate, fromRegion, toRegion, charges);
}
