/**
 * Delivery rates for platform staff (/api/admin/delivery/rates). Module: admin API.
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
export interface RateInput { fromRegion: string; toRegion: string; fee: number; active: boolean }

export const deliveryRatesApi = {
  list: () => apiRequest<{ rates: DeliveryRate[]; regions: string[]; defaults: RateDefaults }>("/admin/delivery/rates"),
  save: (input: RateInput) => apiRequest<{ message: string; rate: DeliveryRate }>("/admin/delivery/rates", { method: "PUT", body: JSON.stringify(input) }),
};
