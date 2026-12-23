/**
 * The percentages that count for one seller, while they type a price. Module: utils. Pure functions.
 * The sums are the ones the Super Admin's page uses (commissionRanges.ts); this only puts a seller's places in order.
 */
import type { PlaceRule } from "../frontApisRoute/finance";
import { rateAt, type RatePlace } from "./commissionRanges.ts";

interface RateSet { normal: PlaceRule; categories: Record<string, PlaceRule>; product: (PlaceRule & { sizes: Record<string, PlaceRule> }) | null }
/** GET /vendors/:slug/commission. */
export interface CommissionInfo extends RateSet {
  /** Orders placed now carry the percentage. */
  on: boolean;
  /** When it starts or started; null when GreenFarm keeps nothing. */
  startsAt: string | null;
  /** The percentages from each day an announced increase starts, soonest first. */
  upcoming: (RateSet & { from: string })[];
}

/** The places asked about one size, the most exact first, as checkout asks them. A new size (null) has none of its own. */
export function placesOf({ normal, categories, product }: RateSet, category: string, size: string | null): RatePlace[] {
  const places: [RatePlace["from"], PlaceRule | null | undefined][] = [["size", size === null ? null : product?.sizes[size]], ["product", product], ["category", categories[category]], ["normal", normal]];
  return places.flatMap(([from, place]) => (place ? [{ from, rate: place.rate, bands: place.bands }] : []));
}

/** The next announced change of the percentage at this price (in pesewas), or null when nothing changes for it. */
export function nextChange(info: CommissionInfo, category: string, size: string | null, price: number) {
  const now = rateAt(placesOf(info, category, size), price).rate;
  for (const set of info.upcoming) {
    const places = placesOf(set, category, size), { rate } = rateAt(places, price);
    if (rate !== now) return { from: set.from, rate, places };
  }
  return null;
}
