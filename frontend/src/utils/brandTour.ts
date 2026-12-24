/**
 * The tour of the places a brand's picture can stand in, for the moving example store. Module: utils.
 * Used by hooks/usePlaceTour.ts (the timing) and components/brands/StoreStage.tsx (the name's size).
 */
import type { BrandPlace } from "../frontApisRoute/brands.ts";

/** In the order a shopper meets them: down the home page, then on a category page. */
export const TOUR: BrandPlace[] = ["home-banner", "home-row", "category"];
/** The place after this one; from the last one, or before the start, the first. */
export const nextPlace = (place: BrandPlace | null): BrandPlace => TOUR[(TOUR.indexOf(place!) + 1) % TOUR.length]!;

export const NAME_MAX = 24;
/** The name as the example shows it: one line, never empty. */
export const shownName = (typed: string) => typed.replace(/\s+/g, " ").trim().slice(0, NAME_MAX) || "Your brand";
