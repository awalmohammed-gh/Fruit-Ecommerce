/**
 * Delivery fees for one seller's order (vendor checkout).
 *
 * Purpose: decides what delivery costs, and whether GreenFarm delivers at all, from where the seller's goods are
 * collected to the customer's saved address. The storefront never sends or calculates a fee: services/checkout.ts asks
 * here for every quote and again when the order is placed. The calculator on the admin page asks here too, so it always
 * gives the answer a real order would get.
 * Module: delivery. Dependencies: models/DeliverySettings.ts (the charges administrators set), models/DeliveryRate.ts,
 * models/Vendor.ts (the private administration region and town the seller gave when applying), config/pricing.ts
 * (GreenFarm's store and the starting charges), config/towns.ts (the towns and how far apart they are).
 *
 * Rules, in order:
 * 1. The route: the most exact one saved wins (routesFor). This shop to this town, this shop to the whole region, the
 *    shop's region to this town, then region to region. A seller with no usable region has only its own shop's routes.
 * 2. A route that is switched off isn't delivered, whatever the pricing method, and checkout stops.
 * 3. The fee, by the pricing method administrators chose:
 *    - fixed: the standard fee everywhere;
 *    - zone: the route's own fee, or the standard fee where no route is saved;
 *    - distance: a starting fee and an amount for each kilometre between the two towns.
 * 4. orderTotals then charges that fee once for each different product. Delivery is free when administrators switched the
 *    fee off, or above the free-delivery level. GreenFarm delivers to all 16 regions of Ghana.
 *
 * Privacy: where the seller is stays on the server. Callers only show the customer's own town and region.
 */
import type { ClientSession, Types } from 'mongoose';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { pricing, roundMoney, type DeliveryCharges } from '../config/pricing.js';
import { regions } from '../config/regions.js';
import { mainTown, roadKm, townNamed, townOf, type Town } from '../config/towns.js';
import { financeSettings, taxPercent } from './finance.js';
import DeliveryRate, { MAX_DELIVERY_RATE, sellerPlace, townPlace } from '../models/DeliveryRate.js';
import DeliverySettings from '../models/DeliverySettings.js';
import Vendor from '../models/Vendor.js';

/** Where goods are collected: one shop, or (seller null, for the calculator) any shop in a region. Private to the server. */
export interface Pickup { seller: Types.ObjectId | null; region: string | null; town: Town | null }
/** Where an order goes: the address's region, and its town as the customer typed it. */
export interface Place { region: string; city?: string | null | undefined }

export interface DeliveryFee {
  /** What one product costs on this route, before free delivery is applied (orderTotals does that). */
  fee: number;
  /** False when GreenFarm doesn't deliver this route: the order can't be placed. */
  available: boolean;
  /** Where to, in words for the customer: their region, or "Ho, Volta" when the answer is about their town only. */
  to: string;
  /** Where the seller's goods are collected; null when the seller has no usable region. Never sent to the browser. */
  fromRegion: string | null;
  /** The saved route that decided, by its _id; null when none is saved. */
  route: string | null;
  /** Kilometres by road, about, when the distance decided the fee; otherwise null. */
  km: number | null;
}

/**
 * The delivery charges in force, and the tax: what administrators saved, or the starting values. Read afresh each time
 * (two lookups by _id), so switching the fee or the tax off reaches the next cart, quote and order straight away.
 */
export async function deliveryCharges(session: ClientSession | null = null): Promise<DeliveryCharges> {
  const read = () => DeliverySettings.findById('delivery').select('-history').session(session).lean();
  // A transaction does one thing at a time.
  const [saved, finance] = session ? [await read(), await financeSettings(session)] : await Promise.all([read(), financeSettings()]);
  return {
    feeEnabled: saved?.feeEnabled ?? true, method: saved?.method ?? pricing.method, deliveryFee: saved?.deliveryFee ?? pricing.deliveryFee,
    distanceBase: saved?.distanceBase ?? pricing.distanceBase, distancePerKm: saved?.distancePerKm ?? pricing.distancePerKm,
    freeDeliveryEnabled: saved?.freeDeliveryEnabled ?? true, freeDeliveryOver: saved?.freeDeliveryOver ?? pricing.freeDeliveryOver,
    taxRate: taxPercent(finance) / 100,
  };
}

/** Where this seller's orders are collected, from the seller as already read with `administration.region` and `.city`. */
export function pickupOf(vendorId: Types.ObjectId, vendor: { administration?: { region?: string | null; city?: string | null } | null } | null | undefined): Pickup {
  if (vendorId.equals(GREENFARM_VENDOR_ID)) return { seller: vendorId, region: pricing.storeRegion, town: townNamed(pricing.storeRegion, pricing.storeTown) };
  const { region, city } = vendor?.administration ?? {};
  if (!region || !regions.includes(region)) return { seller: vendorId, region: null, town: null };
  return { seller: vendorId, region, town: townOf(region, city) ?? mainTown(region) };
}

/** The saved routes that could apply, the most exact first. */
function routesFor(pickup: Pickup, region: string, town: Town | null) {
  const from = [pickup.seller && sellerPlace(pickup.seller), pickup.region].filter((place) => place !== null);
  const to = town ? [townPlace(region, town.name), region] : [region];
  return from.flatMap((fromRegion) => to.map((toRegion) => ({ fromRegion, toRegion })));
}

/** What the distance costs: the starting fee, and the amount for each kilometre. */
const distanceFee = (km: number, charges: DeliveryCharges) => Math.min(MAX_DELIVERY_RATE, roundMoney(charges.distanceBase + km * charges.distancePerKm));

/**
 * The delivery fee from each pickup to one address, in the same order; `charges` are the current ones (deliveryCharges).
 * A town GreenFarm's list doesn't know counts as the region's main town for the distance, and has no route of its own.
 * Reads: DeliveryRate, once for all of them (its unique route index).
 */
export async function deliveryFeesFrom(pickups: Pickup[], place: Place, charges: DeliveryCharges, session: ClientSession | null = null): Promise<DeliveryFee[]> {
  const { region } = place;
  const town = townOf(region, place.city);
  const wanted = pickups.map((pickup) => routesFor(pickup, region, town));
  const all = wanted.flat();
  const saved = all.length ? await DeliveryRate.find({
    fromRegion: { $in: [...new Set(all.map((route) => route.fromRegion))] }, toRegion: { $in: [...new Set(all.map((route) => route.toRegion))] }, removed: { $ne: true },
  }).select('fromRegion toRegion fee active').session(session).lean() : [];

  return pickups.map((pickup, index) => {
    const route = wanted[index]!.map(({ fromRegion, toRegion }) => saved.find((rate) => rate.fromRegion === fromRegion && rate.toRegion === toRegion)).find((rate) => !!rate);
    const km = charges.method === 'distance' && pickup.town ? roadKm(pickup.town, town ?? mainTown(region)) : null;
    const fee = km !== null ? distanceFee(km, charges) : charges.method === 'zone' && route ? route.fee : charges.deliveryFee;
    return {
      fee, available: route?.active ?? true, to: town && route && route.toRegion !== region ? `${town.name}, ${region}` : region,
      fromRegion: pickup.region, route: route ? String(route._id) : null, km,
    };
  });
}

/** deliveryFeesFrom for one seller. Reads: Vendor (where an independent seller is), DeliveryRate. */
export async function deliveryFeeFor(vendorId: Types.ObjectId, place: Place, charges: DeliveryCharges, session: ClientSession | null = null): Promise<DeliveryFee> {
  const vendor = vendorId.equals(GREENFARM_VENDOR_ID) ? null : await Vendor.findById(vendorId).select('administration.region administration.city').session(session).lean();
  const [fee] = await deliveryFeesFrom([pickupOf(vendorId, vendor)], place, charges, session);
  return fee!;
}
