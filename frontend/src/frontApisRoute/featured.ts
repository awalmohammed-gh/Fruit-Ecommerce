/**
 * API client for featured sellers (Phase 10 step 4). Module: marketplace curation.
 * Featured products were removed on 2026-12-22: paid Sponsored Products (./boosts.ts) took their place.
 * Uses the cookie-aware apiRequest (./client.ts).
 * - featuredApi (public, no sign-in): GET /api/content/featured/sellers. The server returns only sellers the store
 *   shows right now, in the admin's order; a seller that is hidden drops out on its own.
 * - featuredAdminApi (Admin → Featured): GET and PUT /api/admin/marketplace/featured, which the server allows only
 *   with marketplace:manage. A save sends the version it loaded (updatedAt); if another admin saved since, the server
 *   answers 409 instead of overwriting their change.
 * Security: featuring stores seller slugs only. There is no call here that changes a seller's details.
 */
import { apiRequest } from "./client";
import type { PublicVendor } from "./vendors";

/** A saved featured seller. live: false while the seller is hidden from shoppers (suspended, paused...). */
export interface FeaturedSellerEntry { slug: string; name: string; logo: string; live: boolean }
export interface FeaturedLists {
  sellers: FeaturedSellerEntry[];
  limits: { sellers: number };
  /** The admin who saved last, and when (null before the first save). */
  updatedBy: string;
  updatedAt: string | null;
}

export const featuredApi = {
  sellers: () => apiRequest<{ vendors: PublicVendor[] }>("/content/featured/sellers"),
};

export const featuredAdminApi = {
  get: () => apiRequest<FeaturedLists>("/admin/marketplace/featured"),
  /** Replaces the list. sellers: seller slugs; updatedAt: the version this page loaded. */
  save: (input: { sellers: string[]; updatedAt: string | null }) =>
    apiRequest<FeaturedLists & { message: string }>("/admin/marketplace/featured", { method: "PUT", body: JSON.stringify(input) }),
};
