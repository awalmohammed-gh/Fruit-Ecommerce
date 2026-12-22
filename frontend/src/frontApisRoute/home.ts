/**
 * The home page's own rows (GET /api/home/..., backend/controllers/homeController.ts), 2026-12-22 redesign.
 * Public and anonymous; the CDN may keep each answer for a minute. Category rows and More Products to Explore use
 * productsApi.list instead (a category may be "meat-poultry,fish-seafood" for a combined row).
 * - affordable(limit): in stock, priced in the admin's range, shared fairly between sellers; with the range used.
 * - popular(limit): what customers received most in the last 30 days, then the best rated. No sales counts.
 * - products(ids): the current cards of these products, in this order, leaving out any that aren't public any more
 *   (Recently Viewed: prices and stock are never taken from what the browser remembered).
 * - recent(): the signed-in customer's own Recently Viewed cards (private, never cached). Recording and clearing are
 *   in utils/recentlyViewed.ts.
 */
import { apiRequest } from "./client";
import type { Product } from "../types";

type Cards = { products: Product[] };

export const homeApi = {
  affordable: (limit: number) => apiRequest<Cards & { range: { min: number; max: number } }>(`/home/affordable?limit=${limit}`),
  popular: (limit: number) => apiRequest<Cards>(`/home/popular?limit=${limit}`),
  products: (ids: string[]) => ids.length
    ? apiRequest<Cards>(`/home/products?ids=${ids.map(encodeURIComponent).join(",")}`)
    : Promise.resolve<Cards>({ products: [] }),
  recent: () => apiRequest<Cards>("/home/recent"),
};
