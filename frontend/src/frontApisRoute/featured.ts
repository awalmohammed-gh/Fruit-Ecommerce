/**
 * API client for featured products and sellers (Phase 10 step 4). Module: marketplace curation.
 * Uses the cookie-aware apiRequest (./client.ts).
 * - featuredApi (public, no sign-in): GET /api/content/featured/products and /sellers. The server returns only items
 *   the store shows right now, in the admin's order; a listing or seller that is hidden drops out on its own.
 * - featuredAdminApi (Admin → Featured): GET and PUT /api/admin/marketplace/featured, which the server allows only
 *   with marketplace:manage. A save sends the version it loaded (updatedAt); if another admin saved since, the server
 *   answers 409 instead of overwriting their change.
 * Security: featuring stores product IDs and seller slugs only. There is no call here that changes a product, a
 * price or a seller's details.
 */
import { apiRequest } from "./client";
import type { Product } from "../types";
import type { PublicVendor } from "./vendors";

/** A saved featured product, as the admin page shows it. live: false when shoppers can't see it right now. */
export interface FeaturedProductEntry {
  _id: string;
  name: string;
  slug: string;
  image: string;
  price: number;
  seller: { name: string; slug: string } | null;
  live: boolean;
}
/** A saved featured seller. live: false while the seller is hidden from shoppers (suspended, paused...). */
export interface FeaturedSellerEntry { slug: string; name: string; logo: string; live: boolean }
export interface FeaturedLists {
  products: FeaturedProductEntry[];
  sellers: FeaturedSellerEntry[];
  limits: { products: number; sellers: number };
  /** The admin who saved last, and when (null before the first save). */
  updatedBy: string;
  updatedAt: string | null;
}

export const featuredApi = {
  products: () => apiRequest<{ products: Product[] }>("/content/featured/products"),
  sellers: () => apiRequest<{ vendors: PublicVendor[] }>("/content/featured/sellers"),
};

export const featuredAdminApi = {
  get: () => apiRequest<FeaturedLists>("/admin/marketplace/featured"),
  /** Replaces both lists. products: product IDs; sellers: seller slugs; updatedAt: the version this page loaded. */
  save: (input: { products: string[]; sellers: string[]; updatedAt: string | null }) =>
    apiRequest<FeaturedLists & { message: string }>("/admin/marketplace/featured", { method: "PUT", body: JSON.stringify(input) }),
};
