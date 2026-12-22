/**
 * Product Boosts: paid Sponsored Products (2026-12-22). Module: promotions API.
 * - Sellers (/api/vendors/:slug/boosts): see packages and their boosts (catalog:read); buy, type a one-time code, check
 *   or cancel a payment (the owner only). Prices are never sent from here: the server takes them from the package.
 * - Staff (/api/admin/marketplace/boosts): the list and stopping a boost (marketplace:manage); packages and prices
 *   (Super Admin only).
 * - Shoppers (/api/home/sponsored): the Sponsored Products row.
 * Paystack is called by the server only; no payment key is ever in the browser.
 */
import type { Product } from "../types";
import { apiRequest } from "./client";

export type BoostStatus = "awaiting-payment" | "active" | "ended" | "failed" | "cancelled" | "stopped" | "problem";
export interface BoostPackage { _id: string; name: string; days: number; price: number; active?: boolean }
export interface ProductBoost {
  _id: string; vendorId: string | { _id: string; name: string; slug: string }; product: string; productName: string;
  package: { name: string; days: number; price: number }; status: BoostStatus; open?: boolean;
  startsAt: string | null; endsAt: string | null; note: string; by: string; createdAt: string;
  payment: { method: "momo" | "earnings"; reference?: string; phone?: string; network?: string; paystackStatus?: string; paidAt: string | null };
}
export interface BoostProduct { _id: string; name: string; image: string; price: number; unit: string; stock: number; boosted: boolean }
export interface SellerBoosts {
  enabled: boolean; maxPerSeller: number; packages: BoostPackage[];
  /** momo: mobile money is set up. earnings: what GreenFarm holds that a boost can be taken from, null while seller payments aren't open. */
  payWith: { momo: boolean; earnings: number | null };
  products: BoostProduct[]; boosts: ProductBoost[];
}
export type BoostAnswer = { state: "active" | "pending" | "code" | "failed" | "problem"; message: string; boost: ProductBoost | null };
export interface BuyBoost { productId: string; packageId: string; method: "momo" | "earnings"; phone?: string; network?: string }
export interface BoostSettings { enabled: boolean; maxPerSeller: number; packages: BoostPackage[]; updatedBy?: string; updatedAt?: string }

const workspace = (slug: string) => `/vendors/${encodeURIComponent(slug)}/boosts`;
const post = (body: object = {}) => ({ method: "POST", body: JSON.stringify(body) });

export const boostsApi = {
  mine: (slug: string) => apiRequest<SellerBoosts>(workspace(slug)),
  buy: (slug: string, input: BuyBoost) => apiRequest<BoostAnswer>(workspace(slug), post(input)),
  code: (slug: string, id: string, code: string) => apiRequest<BoostAnswer>(`${workspace(slug)}/${id}/code`, post({ code })),
  check: (slug: string, id: string) => apiRequest<{ state: BoostStatus; message: string; boost: ProductBoost }>(`${workspace(slug)}/${id}/check`, post()),
  cancel: (slug: string, id: string) => apiRequest<{ state: BoostStatus; message: string }>(`${workspace(slug)}/${id}/cancel`, post()),
  sponsored: (limit: number) => apiRequest<{ products: Product[] }>(`/home/sponsored?limit=${limit}`),
  adminList: (status = "") => apiRequest<{ settings: BoostSettings; boosts: ProductBoost[]; payWith: { momo: boolean } }>(`/admin/marketplace/boosts${status ? `?status=${status}` : ""}`),
  saveSettings: (settings: Omit<BoostSettings, "packages"> & { packages: (Omit<BoostPackage, "_id"> & { _id?: string })[] }) => apiRequest<{ settings: BoostSettings; message: string }>("/admin/marketplace/boosts/settings", { method: "PUT", body: JSON.stringify(settings) }),
  stop: (id: string, reason: string) => apiRequest<{ message: string }>(`/admin/marketplace/boosts/${id}/stop`, post({ reason })),
};

/** What each status means, for sellers and staff. */
export const BOOST_STATUS: Record<BoostStatus, { tone: "success" | "info" | "warning" | "danger" | "neutral"; label: string }> = {
  "awaiting-payment": { tone: "warning", label: "Waiting for payment" },
  active: { tone: "success", label: "Running" },
  ended: { tone: "neutral", label: "Ended" },
  failed: { tone: "danger", label: "Payment failed" },
  cancelled: { tone: "neutral", label: "Cancelled" },
  stopped: { tone: "danger", label: "Stopped by GreenFarm" },
  problem: { tone: "warning", label: "Payment being checked" },
};
