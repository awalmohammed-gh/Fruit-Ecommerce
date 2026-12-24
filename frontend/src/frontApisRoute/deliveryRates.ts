/**
 * Delivery fee settings and rates for platform staff (/api/admin/delivery). Module: admin API.
 * saveSettings: switches the delivery fee on or off, and changes the standard fee and the free-delivery level.
 * list: every route's rate, the region list, and what applies without a rate (the default fee, free-delivery level,
 * GreenFarm's store region). save: sets one route's fee and whether GreenFarm delivers it. The server checks the
 * staff member's delivery permission, validates the fee and records who changed it; rates are never deleted.
 * Used by pages/admin/AdminDeliveryRates.tsx.
 */
import { apiRequest } from "./client";

export interface RateChange { fee: number; active: boolean; by: string; at: string }
export interface DeliveryRate {
  _id: string;
  fromRegion: string;
  toRegion: string;
  fee: number;
  active: boolean;
  updatedBy: string;
  updatedAt: string;
  /** Recent changes, newest first. */
  history: RateChange[];
}
export interface RateDefaults { deliveryFee: number; freeDeliveryOver: number; storeRegion: string; currency: string }
/**
 * The charges that apply everywhere in Ghana. feeEnabled false: delivery is free on every order. extraPickupFee (one
 * checkout for several sellers, since 2026-12-22): added for each extra seller one rider collects from in the same
 * delivery; missing on changes saved before then.
 */
export interface DeliveryCharges { feeEnabled: boolean; deliveryFee: number; freeDeliveryEnabled: boolean; freeDeliveryOver: number; extraPickupFee?: number }
/** The charges in force, who last changed them (null: never changed) and the recent changes, newest first. */
export interface DeliverySettings extends DeliveryCharges { /** Sent back with a save, so an old page can't undo a newer change. */ version: number | null; updatedBy: string | null; updatedAt: string | null; history: (DeliveryCharges & { by: string; at: string })[] }
export interface RateInput { fromRegion: string; toRegion: string; fee: number; active: boolean }

export const deliveryRatesApi = {
  list: () => apiRequest<{ rates: DeliveryRate[]; regions: string[]; defaults: RateDefaults; settings: DeliverySettings }>("/admin/delivery/rates"),
  saveSettings: (input: DeliveryCharges & { version: number | null }) => apiRequest<{ message: string; settings: DeliverySettings }>("/admin/delivery/settings", { method: "PUT", body: JSON.stringify(input) }),
  save: (input: RateInput) => apiRequest<{ message: string; rate: DeliveryRate }>("/admin/delivery/rates", { method: "PUT", body: JSON.stringify(input) }),
};
