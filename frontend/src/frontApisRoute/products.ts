/**
 * Product API client. Feature: catalogue.
 * Two groups of calls that mirror the backend:
 * - Public marketplace reads (list, get, offerSummary) return only published listings from available sellers,
 *   with a public seller summary.
 * - GreenFarm catalogue management (listManaged, getManaged, allManaged, report, plus create, update and
 *   remove) needs an admin session and the matching platform permission, which the server checks.
 * Keeping them apart means admin pages never rely on public queries and public pages never call management
 * endpoints. allPages() loads the first page, then the rest in parallel, for CSV exports.
 */
import { apiRequest } from "./client";
import type { Product } from "../types";
import type { OptionInput } from "../utils/optionForm";

export type AdminProduct = Product & { updatedAt: string };
export type StockFilter = "in" | "low" | "out" | "restock";
export interface ProductInput {
  name: string; description: string; category: string; image: string; isOrganic: boolean;
  /** Sent when it was chosen or changed. */
  productType?: string;
  /** The selling options that are new or changed (utils/optionForm.ts); ones left out stay as they are. */
  variants?: OptionInput[];
  seoTitle: string; seoDescription: string;
  /** Up to 4 more photos for the product page, after the main image. */
  gallery: string[];
  /** Storage instructions for the product page; empty hides that panel. */
  storage: string;
}
export interface ProductQuery {
  q?: string; category?: string; stock?: StockFilter | ""; organic?: "true" | "false" | ""; minPrice?: string | number; maxPrice?: string | number;
  onSale?: boolean; sort?: string; page?: number; limit?: number; lowStockBelow?: number;
  vendor?: string; location?: string; minRating?: number; availability?: "preorder";
  /** Codes from GET /product-types: one subcategory, or one product type (public list only). */
  subcategory?: string; type?: string;
  /** "card": only the fields a product card shows, for storefront lists. */
  view?: "card";
}
export interface Pagination { page: number; limit: number; total: number; totalPages: number }
export interface ProductStats {
  total: number; inStock: number; lowStock: number; outOfStock: number;
  /** Low or out, each product once: what the Low Stock page lists. */
  needsRestock: number;
  /** Selling options sold from stock, for the stock pages, which show options. */
  optionsTotal: number; optionsLow: number; optionsOut: number;
  onSale: number; organic: number;
  stockUnits: number; inventoryValue: number; averageDiscount: number | null; biggestDiscount: number; lowStockBelow: number;
}
type ProductResponse = { product: AdminProduct; message?: string };
type ProductPage = { products: AdminProduct[]; pagination: Pagination };

export function toQuery(params: object) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "" || value === false) continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

/** Shared pagination for storefront discovery and explicitly authorized GreenFarm exports. */
async function allPages(list: (query: ProductQuery) => Promise<ProductPage>, query: ProductQuery) {
  const first = await list({ ...query, page: 1, limit: 48 });
  const rest = await Promise.all(Array.from({ length: first.pagination.totalPages - 1 }, (_, index) => list({ ...query, page: index + 2, limit: 48 })));
  return [first, ...rest].flatMap((result) => result.products);
}

export const productsApi = {
  list: (query: ProductQuery = {}) =>
    apiRequest<ProductPage>(`/products${toQuery(query)}`),
  get: (id: string) => apiRequest<ProductResponse>(`/products/${encodeURIComponent(id)}`),
  offerSummary: () => apiRequest<{ categories: { slug: string; count: number }[]; total: number; maxDiscount: number }>("/products/offers/summary"),
  listManaged: (query: ProductQuery = {}) =>
    apiRequest<ProductPage>(`/products/manage/list${toQuery(query)}`),
  getManaged: (id: string) => apiRequest<ProductResponse>(`/products/manage/detail/${encodeURIComponent(id)}`),
  stats: (lowStockBelow: number) => apiRequest<{ stats: ProductStats }>(`/products/stats${toQuery({ lowStockBelow })}`),
  create: (input: ProductInput) => apiRequest<ProductResponse>("/products", { method: "POST", body: JSON.stringify(input) }),
  update: (id: string, input: Partial<ProductInput>) =>
    apiRequest<ProductResponse>(`/products/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) }),
  remove: (id: string) => apiRequest<{ message: string }>(`/products/${encodeURIComponent(id)}`, { method: "DELETE" }),
  allManaged: (query: ProductQuery = {}) => allPages(productsApi.listManaged, query),
  report: (query: ProductQuery = {}) => allPages(
    page => apiRequest<ProductPage>(`/products/manage/report${toQuery(page)}`), query,
  ),
};
