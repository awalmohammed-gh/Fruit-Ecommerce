/**
 * API client for the platform's "Vendors Products" page (Phase 10, step 2): every independent seller's listings,
 * the review queue, one listing's detail and history, and moderation decisions.
 * Module: marketplace moderation (admin side). Uses the cookie-aware apiRequest (./client.ts).
 * Interactions: GET /api/admin/marketplace/products[/summary|/:id] and
 * PATCH /api/admin/vendors/:vendorId/products/:id/moderation (backend/controllers/marketplaceListingsController.ts and
 * moderateVendorProduct in productController.ts).
 * Security: the server checks catalog:read (to look) and catalog:write (to decide) on every call and never lists
 * GreenFarm's own catalogue here. A decision names the listing revision the admin reviewed (updatedAt), so a listing
 * the seller changed in the meantime is refused (409) instead of being approved unseen. There is deliberately no call
 * that edits a seller's price, text or photos.
 */
import { apiRequest } from "./client";
import { toQuery } from "./products";
import type { ProductVariant } from "../types";

/** "reported" (Phase 10 step 3): listings with open shopper reports, in any state, most-reported first. */
export type ListingState = "review" | "reported" | "live" | "draft" | "rejected" | "removed" | "archived" | "all";
export type ModerationStatus = "pending" | "approved" | "rejected" | "removed";
export type PublicationStatus = "draft" | "published" | "archived";

/** The seller behind a listing, with the standing that affects whether it can sell. */
export interface ListingSeller {
  _id: string;
  name: string;
  slug: string;
  status: "pending" | "approved" | "rejected" | "suspended";
  operationalStatus: "active" | "paused";
  trustedSeller: boolean;
}

/** One row of the marketplace listings table. */
export interface MarketplaceListing {
  _id: string;
  vendorId: string;
  name: string;
  slug?: string;
  category: string;
  price: number;
  originalPrice?: number;
  discount: number;
  image: string;
  unit: string;
  stock: number;
  /** Every selling option of the listing, including ones the seller switched off. */
  variants?: ProductVariant[];
  isOrganic: boolean;
  publicationStatus: PublicationStatus;
  moderationStatus: ModerationStatus;
  /** GreenFarm's reason for the last rejection or removal; never shown to shoppers. */
  moderationNote?: string;
  createdAt: string;
  updatedAt: string;
  seller: ListingSeller | null;
  /** Open shopper reports on this listing (Phase 10 step 3). Rows only. */
  openReports: number;
}

/** A listing as shoppers would see it, for the review panel. */
export interface MarketplaceListingDetail extends Omit<MarketplaceListing, "seller" | "openReports"> {
  description: string;
  gallery: string[];
  storage: string;
  seoTitle: string;
  seoDescription: string;
  rating: number;
  reviewCount: number;
}

/** An event on the listing: the seller's own edits ("Seller") or a platform decision (the operator's email). */
export interface ListingEvent {
  _id: string;
  action: string;
  moderationStatus?: ModerationStatus;
  reason?: string;
  by: string;
  createdAt: string;
}

export interface ListingQuery { state?: ListingState; vendor?: string; category?: string; q?: string; page?: number; limit?: number }

export const marketplaceListingsApi = {
  /** A page of listings in one state (the review queue by default). Needs catalog:read or catalog:write. */
  list: (query: ListingQuery) =>
    apiRequest<{ products: MarketplaceListing[]; pagination: { page: number; limit: number; total: number; totalPages: number } }>(
      `/admin/marketplace/products${toQuery(query)}`,
    ),
  /** Listing counts per state (optionally for one seller) and the sellers that have listings. */
  summary: (vendor?: string) =>
    apiRequest<{ counts: Record<ListingState, number>; sellers: { _id: string; name: string; slug: string }[] }>(
      `/admin/marketplace/products/summary${toQuery({ vendor })}`,
    ),
  /** One listing, its seller and its recent history. */
  detail: (id: string) =>
    apiRequest<{ product: MarketplaceListingDetail; seller: ListingSeller | null; history: ListingEvent[] }>(
      `/admin/marketplace/products/${encodeURIComponent(id)}`,
    ),
  /**
   * Approves, rejects, removes or reinstates (approves a removed listing) one seller listing. Needs catalog:write.
   * reason is required for "rejected" and "removed" and is shown to the seller. updatedAt is the revision reviewed.
   */
  moderate: (vendorId: string, id: string, input: { moderationStatus: ModerationStatus; reason?: string; updatedAt: string }) =>
    apiRequest<{ product: MarketplaceListingDetail }>(
      `/admin/vendors/${encodeURIComponent(vendorId)}/products/${encodeURIComponent(id)}/moderation`,
      { method: "PATCH", body: JSON.stringify(input) },
    ),
};
