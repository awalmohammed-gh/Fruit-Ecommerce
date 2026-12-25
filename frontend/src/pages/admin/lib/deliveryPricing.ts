/**
 * The words and small rules of the Delivery Fee & Rates page: what a route and the charges are called, amounts as typed,
 * and the choices of the two route pickers. Module: pages/admin/lib. Pure functions, no requests; the fee itself is only
 * ever worked out by the server. `money` is format.ts's, passed in because it follows the operator's preferences. Used by AdminDeliveryRates and pages/admin/delivery/pricing.
 * Tests: frontend/tests/delivery-pricing.test.ts.
 */
import type { DeliveryCharges, DeliveryEstimate, DeliveryMethod, DeliveryRate, RouteEnds } from "../../../frontApisRoute/deliveryRates";

export const METHOD_LABEL: Record<DeliveryMethod, string> = { fixed: "Fixed Fee", zone: "Zone-Based", distance: "Distance-Based" };

/** An amount as typed, or null when it isn't cedis with at most two decimals, from 0 to `max`. */
export function amount(text: string, max: number) {
  const value = Number(text);
  return text.trim() !== "" && Number.isFinite(value) && value >= 0 && value <= max && Math.round(value * 100) / 100 === value ? value : null;
}

// ---------- The two ends of a route ----------

/** Where from, as one value for a select: "shop:<id>" or "region:<name>". */
export const pickupValue = (ends: { seller?: string | undefined; fromRegion?: string | null | undefined }) => ends.seller ? `shop:${ends.seller}` : `region:${ends.fromRegion ?? ""}`;
/** Where to, as one value for a select: "Greater Accra>Madina", or "Greater Accra>" for the whole region. */
export const areaValue = ({ toRegion, town }: { toRegion: string; town: string }) => `${toRegion}>${town}`;
/** Both select values as the server wants them. */
export function endsFrom(pickup: string, area: string): RouteEnds {
  const id = pickup.slice(pickup.indexOf(":") + 1), [toRegion = "", town = ""] = area.split(">");
  return { ...(pickup.startsWith("shop:") ? { seller: id } : { fromRegion: id }), toRegion, town };
}
/** The route already saved between these two ends, if there is one. */
export const savedRoute = (rates: DeliveryRate[], pickup: string, area: string) =>
  rates.find((rate) => pickupValue({ seller: rate.seller?._id, fromRegion: rate.fromRegion }) === pickup && areaValue(rate) === area) ?? null;

export const fromWords = (rate: Pick<DeliveryRate, "seller" | "fromRegion">) => rate.seller?.name ?? `Every shop in ${rate.fromRegion}`;
export const toWords = ({ toRegion, town }: Pick<DeliveryRate, "toRegion" | "town">) => town || `All of ${toRegion}`;

/** The routes that hold every word typed, in the shop, the town or the region. */
export function findRoutes(rates: DeliveryRate[], search: string) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return rates.filter((rate) => { const text = `${fromWords(rate)} ${toWords(rate)} ${rate.toRegion}`.toLowerCase(); return words.every((word) => text.includes(word)); });
}

// ---------- The charges in words ----------

type Money = (value: number) => string;

/** One state of the charges in a sentence, for the history. Changes from before 2026-12-25 were all by route. */
export function chargesWords(charges: DeliveryCharges, money: Money) {
  if (!charges.feeEnabled) return "Collection off, free on every order";
  const price = charges.method === "distance" ? `${money(charges.distanceBase)} and ${money(charges.distancePerKm)} a kilometre` : charges.method === "fixed" ? `${money(charges.deliveryFee)} everywhere` : `by route, otherwise ${money(charges.deliveryFee)}`;
  return `${METHOD_LABEL[charges.method]}: ${price}, ${charges.freeDeliveryEnabled ? `free over ${money(charges.freeDeliveryOver)}` : "no free delivery"}`;
}

/** Why the calculator gives this fee. `route`: the saved route the server says decided. */
export function reason(estimate: DeliveryEstimate, charges: DeliveryCharges, route: DeliveryRate | undefined, money: Money) {
  if (!estimate.available) return route ? `The route ${fromWords(route)} to ${toWords(route)} is marked as not delivered.` : "GreenFarm doesn't deliver this route.";
  if (estimate.method === "distance") return estimate.km === null ? "This shop has no region on file, so the standard fee applies."
    : `About ${estimate.km} km by road: ${money(charges.distanceBase)} + ${estimate.km} × ${money(charges.distancePerKm)}.`;
  if (estimate.method === "fixed") return "The standard fee, the same everywhere.";
  return route ? `Your route: ${fromWords(route)} to ${toWords(route)}.` : "No route saved for this, so the standard fee applies.";
}
