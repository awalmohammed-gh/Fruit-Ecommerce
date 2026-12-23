/**
 * The paid spots in the store's search box (2026-12-23): products and stores whose boost includes the search box
 * (config/boostPlaces.ts, "suggest"). Module: promotions. Used by services/searchSuggestions.ts, which reads the chosen
 * products fresh and leaves out their unpaid copies. BOOSTS_V2.md, "Sponsored in the search box".
 *
 * - Before typing: up to 4. While typing: up to 2, and only those whose name fits what was typed, or
 *   sounds like it when nothing in the shop fits (searchSuggestions.ts decides which).
 * - One seller gets at most half of the spots while another seller could be shown too. Boosts take turns every 10 minutes.
 * - Which boosts can be shown is kept for 20 seconds, so typing doesn't read them each time. One that ends is left out
 *   at once; one that is stopped is gone within that time and the time an answer is kept.
 * - The search must work without it: any failure is logged and means "no paid spots".
 */
import type { Types } from 'mongoose';
import Vendor, { availableVendorStatus } from '../models/Vendor.js';
import { runningBoosts, stockedStores, turn } from './boosts.js';
import { publicListingSummary } from './publicCatalogue.js';
import { safeMessage } from './securityLog.js';
import { best, fit, plain, type soundsLike } from './searchText.js';

export const START_SPOTS = 4, TYPING_SPOTS = 2;
const KEPT_MS = 20_000;

/** One boost that can be shown. seller: whose it is. key: its name as the search compares it. */
export type PaidSpot = { key: string; seller: string; endsAt: Date } & (
  | { kind: 'product'; product: Types.ObjectId }
  | { kind: 'store'; store: { slug: string; name: string; logo: string } });

/** The first `limit`, with at most half for one seller while there is another one. */
export function fairShare<T extends { seller: string }>(spots: readonly T[], limit: number): T[] {
  const most = new Set(spots.map((spot) => spot.seller)).size > 1 ? Math.ceil(limit / 2) : limit;
  const had = new Map<string, number>(), chosen: T[] = [];
  for (const spot of spots) {
    const count = had.get(spot.seller) ?? 0;
    if (chosen.length === limit || count === most) continue;
    had.set(spot.seller, count + 1);
    chosen.push(spot);
  }
  return chosen;
}

/** Every boost bought for the search box that shoppers can see and buy from now: public, in stock, the seller open. */
async function readSpots(now: Date): Promise<PaidSpot[]> {
  const [products, stores] = await Promise.all([runningBoosts('product', 'suggest', now), runningBoosts('store', 'suggest', now)]);
  const [listings, stocked] = await Promise.all([
    products.length ? publicListingSummary<{ _id: Types.ObjectId; name: string }>({ _id: { $in: products.map((boost) => boost.product!) }, stock: { $gt: 0 } }, [{ $project: { name: 1 } }]) : [],
    stockedStores(stores.map((boost) => boost.vendorId)),
  ]);
  const vendors = stocked.length ? await Vendor.find({ _id: { $in: stocked }, ...availableVendorStatus }).select('name slug logo').lean() : [];
  const nameOf = new Map(listings.map(({ _id, name }) => [String(_id), name])), storeOf = new Map(vendors.map((vendor) => [String(vendor._id), vendor]));
  return [...products, ...stores].sort((a, b) => a.startsAt!.getTime() - b.startsAt!.getTime() || String(a._id).localeCompare(String(b._id))).flatMap((boost): PaidSpot[] => {
    const base = { seller: String(boost.vendorId), endsAt: boost.endsAt! };
    if (boost.product) {
      const name = nameOf.get(String(boost.product));
      return name ? [{ ...base, key: plain(name), kind: 'product', product: boost.product }] : [];
    }
    const store = storeOf.get(String(boost.vendorId));
    return store ? [{ ...base, key: plain(store.name), kind: 'store', store: { slug: store.slug, name: store.name, logo: store.logo ?? '' } }] : [];
  });
}

let kept: { at: number; spots: Promise<PaidSpot[]> } | null = null;
/** Forgets the boosts (tests). */
export const forgetSpots = () => { kept = null; };

/**
 * The paid spots to show now. query: what was typed, already plain; "" before typing. match: how names are compared.
 * Never throws: without them the search box is just as useful.
 */
export async function paidSpots(query: string, now: number, match: typeof fit | typeof soundsLike = fit): Promise<PaidSpot[]> {
  if (!kept || now - kept.at >= KEPT_MS) kept = { at: now, spots: readSpots(new Date(now)) };
  const reading = kept;
  try {
    const running = (await reading.spots).filter((spot) => spot.endsAt.getTime() > now);
    const shift = turn(new Date(now), running.length), inTurn = [...running.slice(shift), ...running.slice(0, shift)];
    // While typing, better matches first; the turn decides between equals.
    return query ? fairShare(best(inTurn, query, inTurn.length, () => 0, match), TYPING_SPOTS) : fairShare(inTurn, START_SPOTS);
  } catch (error) {
    if (kept === reading) kept = null;
    console.error('The paid spots in the search box could not be read:', safeMessage(error));
    return [];
  }
}
