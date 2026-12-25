/**
 * API client for marketplace promotions (Phase 10 step 5). Module: marketplace curation.
 * Uses the cookie-aware apiRequest (./client.ts).
 * - promotionsApi (public, no sign-in): GET /api/content/promotions?place= (the running campaigns whose banner shows on
 *   the home or the deals page) and /api/content/promotions/:slug (one campaign and its product cards; 404 when it isn't
 *   running). Counting views and openings is hooks/useCampaignCount.ts.
 * - promotionsAdminApi (Admin → Promotions): list (searched, filtered and paged by the server), read, create, save, publish, end and delete drafts under
 *   /api/admin/marketplace/promotions, which the server allows only with marketplace:manage. Every change sends the
 *   version it loaded (updatedAt); if another admin saved since, the server answers 409 instead of overwriting.
 * Security: a campaign stores product IDs or a category rule only. There is no call here that changes a product or
 * a price: listings qualify only with a discount the seller (or GreenFarm, for its own products) already set.
 */
import { apiRequest } from "./client";
import type { Product } from "../types";
import { toQuery, type Pagination } from "./products";

export type CampaignState = "draft" | "scheduled" | "running" | "ended";
export type CampaignMode = "products" | "category";
/** Where a campaign's banner shows. */
export type CampaignPlace = "home" | "deals";
/** Totals while it ran: banners seen and opened, and products opened from its page. */
export interface CampaignCounts { views: number; clicks: number; products: number }

/** What shoppers see of a campaign. */
export interface PublicCampaign {
  name: string;
  slug: string;
  headline: string;
  banner: string;
  startsAt: string;
  endsAt: string;
}

/** A picked product as the admin page shows it, with why it might not be showing (read-only prices). */
export interface CampaignPick {
  _id: string;
  name: string;
  slug: string;
  image: string;
  price: number;
  originalPrice: number;
  discount: number;
  seller: { name: string; slug: string } | null;
  live: boolean;
  onSale: boolean;
  inStock: boolean;
}

export interface CampaignHistoryEntry { action: "created" | "edited" | "published" | "ended"; actor: string; at: string; note?: string }

export interface CampaignSummary extends PublicCampaign {
  _id: string;
  /** For staff only. */
  note: string;
  placements: CampaignPlace[];
  counts: CampaignCounts;
  state: CampaignState;
  mode: CampaignMode;
  category: string;
  minDiscount: number | null;
  productCount: number;
  published: boolean;
  publishedAt: string | null;
  createdBy: string;
  updatedBy: string;
  updatedAt: string;
}

/** A campaign in the list, with how many listings shoppers see in it now and from how many sellers (0 once ended). */
export interface CampaignRow extends CampaignSummary { shown: number; sellers: number }
/** What the list is narrowed to; "" is everything. */
export interface CampaignQuery {
  q: string;
  status: CampaignState | "";
  placement: CampaignPlace | "";
  range: "past30" | "past90" | "next30" | "";
  sort: "oldest" | "views" | "name" | "";
  page: number;
}
export interface CampaignPage { campaigns: CampaignRow[]; counts: Record<CampaignState, number>; pagination: Pagination }

export interface CampaignDetail {
  campaign: CampaignSummary & { products: CampaignPick[]; history: CampaignHistoryEntry[]; notifiedCount: number };
  /** The first cards shoppers see right now. */
  preview: Product[];
  shown: number;
  /** The sellers whose listings shoppers see in it now, most listings first. */
  sellers: { name: string; products: number }[];
  limits: { products: number; shown: number; days: number; minDiscount: { min: number; max: number } };
}

/** The whole form, sent on every create and save. */
export interface CampaignInput {
  name: string;
  slug: string;
  headline: string;
  banner: string;
  note: string;
  placements: CampaignPlace[];
  startsAt: string;
  endsAt: string;
  mode: CampaignMode;
  products: string[];
  category: string;
  minDiscount: number;
}

const base = "/admin/marketplace/promotions";
const json = (method: string, body: unknown) => ({ method, body: JSON.stringify(body) });

export const promotionsApi = {
  running: (place: CampaignPlace) => apiRequest<{ campaigns: PublicCampaign[] }>(`/content/promotions?place=${place}`),
  page: (slug: string) => apiRequest<{ campaign: PublicCampaign; products: Product[] }>(`/content/promotions/${encodeURIComponent(slug)}`),
};

export const promotionsAdminApi = {
  list: (query: CampaignQuery) => apiRequest<CampaignPage>(`${base}${toQuery(query)}`),
  get: (id: string) => apiRequest<CampaignDetail>(`${base}/${encodeURIComponent(id)}`),
  create: (input: CampaignInput) => apiRequest<CampaignDetail & { message: string }>(base, json("POST", input)),
  save: (id: string, input: CampaignInput, updatedAt: string) =>
    apiRequest<CampaignDetail & { message: string }>(`${base}/${encodeURIComponent(id)}`, json("PATCH", { ...input, updatedAt })),
  publish: (id: string, updatedAt: string) =>
    apiRequest<CampaignDetail & { message: string }>(`${base}/${encodeURIComponent(id)}/publish`, json("POST", { updatedAt })),
  end: (id: string, updatedAt: string) =>
    apiRequest<CampaignDetail & { message: string }>(`${base}/${encodeURIComponent(id)}/end`, json("POST", { updatedAt })),
  remove: (id: string, updatedAt: string) =>
    apiRequest<{ message: string }>(`${base}/${encodeURIComponent(id)}`, json("DELETE", { updatedAt })),
};
