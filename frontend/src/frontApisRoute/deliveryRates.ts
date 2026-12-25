/**
 * Delivery prices for platform staff (/api/admin/delivery). Module: admin API.
 * list: every route with its own price, the choices for the forms (regions, their towns, the shops) and the charges in
 * force. saveSettings: switches the delivery fee on or off, chooses the pricing method, and changes the standard fee, the
 * distance prices and the free-delivery level. save: sets one route's fee and whether GreenFarm delivers it. remove: takes
 * a route off the list (the server keeps its record). estimate: what a delivery costs, by the same rules as an order.
 * The server checks the staff member's delivery permission, validates every amount and records who changed it.
 * Used by pages/admin/AdminDeliveryRates.tsx and pages/admin/delivery/pricing.
 */
import { apiRequest } from "./client";

export interface RateChange { fee: number; active: boolean; /** On the entry of a removal. */ removed?: boolean; by: string; at: string }
/** One route: from a shop (`seller`) or every shop in `fromRegion`, to a whole region or one `town` in it ("" for all). */
export interface DeliveryRate {
  _id: string;
  seller: { _id: string; name: string } | null;
  fromRegion: string | null;
  toRegion: string;
  town: string;
  fee: number;
  /** False: GreenFarm doesn't deliver this route, and nobody can order on it. */
  active: boolean;
  updatedBy: string;
  updatedAt: string;
  /** Recent changes, newest first. */
  history: RateChange[];
}
export type DeliveryMethod = "fixed" | "zone" | "distance";
/** The charges in force. Every fee is for each different product. feeEnabled false: delivery is free on every order. */
export interface DeliveryCharges {
  feeEnabled: boolean; method: DeliveryMethod; deliveryFee: number; distanceBase: number; distancePerKm: number; freeDeliveryEnabled: boolean; freeDeliveryOver: number;
}
/** The charges in force, who last changed them (null: never changed) and the recent changes, newest first. */
export interface DeliverySettings extends DeliveryCharges { /** Sent back with a save, so an old page can't undo a newer change. */ version: number | null; updatedBy: string | null; updatedAt: string | null; history: (DeliveryCharges & { by: string; at: string })[] }
/** The two ends of a route, as the forms and the calculator send them: `seller` or `fromRegion`, never both. */
export interface RouteEnds { seller?: string; fromRegion?: string; toRegion: string; town: string }
export interface PickupShop { _id: string; name: string; region: string | null }
export interface DeliveryPrices { rates: DeliveryRate[]; regions: string[]; /** Each region's towns, the main one first. */ towns: Record<string, string[]>; /** GreenFarm's own store first. */ sellers: PickupShop[]; settings: DeliverySettings }
/** route: the _id of the saved route that decided, if any. km: by road, about, when the distance decided. */
export interface DeliveryEstimate { fee: number; available: boolean; km: number | null; route: string | null; method: DeliveryMethod }

export const deliveryRatesApi = {
  list: () => apiRequest<DeliveryPrices>("/admin/delivery/rates"),
  saveSettings: (input: DeliveryCharges & { version: number | null }) => apiRequest<{ message: string; settings: DeliverySettings }>("/admin/delivery/settings", { method: "PUT", body: JSON.stringify(input) }),
  save: (input: RouteEnds & { fee: number; active: boolean }) => apiRequest<{ message: string; rate: DeliveryRate }>("/admin/delivery/rates", { method: "PUT", body: JSON.stringify(input) }),
  remove: (id: string) => apiRequest<{ message: string }>(`/admin/delivery/rates/${id}`, { method: "DELETE" }),
  estimate: (ends: RouteEnds, method: DeliveryMethod) => apiRequest<{ estimate: DeliveryEstimate }>(`/admin/delivery/estimate?${new URLSearchParams({ ...ends, method })}`),
};
