/**
 * What the page with all the advertising plans (/promote, Plans.tsx) shows and where its buttons lead. Module: promote;
 * pure functions (tests/plans-page.test.ts).
 *
 * GreenFarm sells three things, each with packages, prices and rules of its own: a Product Boost and a Store Boost (for
 * sellers, frontApisRoute/boosts.ts) and brand adverts (for any business, frontApisRoute/brands.ts). Here they become the
 * same kind of plan, so one card can show them all. Nothing is bought on this page: a button opens the seller's Boosts
 * page or the brands' form with the plan already chosen, and the server checks it again there.
 */
import type { BoostPackage } from "../../frontApisRoute/boosts";
import type { OfferedPackage } from "../../frontApisRoute/brands";
import { placesOf } from "../../utils/boostPlaces.ts";
import { sellerDestination, type OwnBusiness } from "../../utils/sellerLink.ts";

export const KINDS = ["product", "store", "brand"] as const;
export type Kind = typeof KINDS[number];
/** price null: "We send you the price" (brands only). places: the ids of the places it is shown in. */
export interface Plan { id: string; name: string; text: string; days: number; price: number | null; places: string[]; recommended: boolean }
/** One place adverts of a kind can be shown in. text: the plan's description when this is its only place. */
export interface Place { id: string; name: string; text: string }

/** The tab from the address (?for=store); anything unknown is the first one. */
export const kindOf = (value: string | null): Kind => KINDS.find((kind) => kind === value) ?? "product";

/** The description, when the Super Admin wrote none: the one place it has, or how many. */
export function describe(included: readonly string[], all: readonly Place[]): string {
  if (included.length === 1) return all.find(({ id }) => id === included[0])?.text ?? "";
  return included.length === all.length ? "In every place at the same time." : `In ${included.length} places at the same time.`;
}

export const boostPlans = (kind: "product" | "store", packages: readonly BoostPackage[], all: readonly Place[]): Plan[] =>
  packages.map(({ _id, name, days, price, description, recommended, places }) => {
    const included = placesOf(kind, places);
    return { id: _id, name, days, price, places: included, text: description || describe(included, all), recommended: !!recommended };
  });

export const brandPlans = (packages: readonly OfferedPackage[], all: readonly Place[]): Plan[] =>
  packages.map(({ key, name, days, price, places, recommended }) => ({ id: key, name, days, price, places, text: describe(places, all), recommended: !!recommended }));

/** Who is looking. businesses: undefined while unknown. slug: the store they chose here, when they have several. */
export interface Visitor { signedIn: boolean; businesses: readonly OwnBusiness[] | undefined; slug?: string }
export const openStores = <T extends OwnBusiness>(businesses: readonly T[] | undefined): T[] =>
  (businesses ?? []).filter(({ status }) => status === "approved" || status === "suspended");

/** The store the plan is for: the one chosen, if it is theirs and open, or their first. */
export const storeFor = <T extends OwnBusiness>(businesses: readonly T[] | undefined, slug = ""): T | undefined => {
  const stores = openStores(businesses);
  return stores.find((store) => store.slug === slug) ?? stores[0];
};

/**
 * Where "Choose" goes. Brands: their form. Sellers: their own Boosts page, which opens the payment window for the plan.
 * Signed out: the sellers' sign-in, which comes back here. Without an open store: the application, or how to open one.
 */
export function planLink(kind: Kind, plan: string, { signedIn, businesses, slug }: Visitor): string {
  const chosen = encodeURIComponent(plan);
  if (kind === "brand") return `/promote-your-brand/start?package=${chosen}`;
  if (!signedIn) return "/sell/sign-in";
  const store = storeFor(businesses, slug);
  if (!store) return sellerDestination(true, businesses).path;
  return `/seller/${encodeURIComponent(store.slug)}/boosts?${kind === "store" ? "type=store&" : ""}plan=${chosen}`;
}
