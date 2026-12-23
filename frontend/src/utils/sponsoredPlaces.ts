/**
 * Which paid boosts belong above a product list (a category page, one part of it, or a search) and above the vendors.
 * Module: storefront; pure functions (tests/sponsored-places.test.ts). Used by pages/Product.tsx and VendorDirectory.tsx.
 * BOOSTS_V2.md, step 5 and "Product pages, vendor searches and no repeats".
 */
import { catalogFilterKeys } from "./catalogFilters.ts";

/** What the server finds them by, the same way as the list below (GET /api/home/sponsored). */
export interface SponsoredWhere { category?: string; subcategory?: string; type?: string; q?: string }

/** Part of where the shopper is, not a filter they chose on the list. */
const PLACE = new Set(["subcategory", "type"]);

/**
 * Null where there is no row: all products, a search without words, a later page, or a list the shopper filtered or
 * sorted (they asked for exactly that).
 * @param params the address's own query; category: the category of /category/:slug, "" elsewhere.
 */
export function sponsoredWhere(params: URLSearchParams, { category, search }: { category: string; search: boolean }): SponsoredWhere | null {
  const page = params.get("page");
  if ((page && page !== "1") || params.get("sort") || catalogFilterKeys.some((key) => !PLACE.has(key) && params.get(key))) return null;
  const q = params.get("q")?.trim().slice(0, 100) ?? "";
  if (search ? !q : !category || q) return null;
  const subcategory = params.get("subcategory")?.slice(0, 60), type = params.get("type")?.slice(0, 60);
  return { ...(search ? { q } : { category }), ...(subcategory && { subcategory }), ...(type && { type }) };
}

/** The words to find paid stores by on the Vendors page ("" without a search), or null where they don't belong: a later page, or a list the shopper filtered or sorted. */
export const sponsoredStoresFor = ({ q, category, location, minRating, sort, page }: { q: string; category: string; location: string; minRating: string; sort: string; page: number }) =>
  (category || location || minRating || sort || page !== 1 ? null : q);
