/**
 * Reads and writes catalogue filters in the URL. Feature: marketplace discovery.
 * catalogQuery() turns URL params into a safe ProductQuery: invalid pages, prices, ratings and sorts fall back to
 * defaults, and text is length-limited. changeCatalogFilter() changes one filter and returns to page 1.
 * invalidCatalogBudget() detects a minimum price above the maximum. vendorListingQuery() and hasListingFilters() serve
 * the seller profile page, where the vendor always comes from the route, never from the URL's query.
 * browseQuery() and catalogKey() build a catalogue address's request and its memory key, and catalogTarget() reads a
 * link's address: the products page and hooks/useCatalogPrefetch.ts share them, so a list loaded ahead is the one the
 * page asks for.
 * Used by pages/Product.tsx, pages/MarketplaceVendors.tsx and components/card/CatalogFilters.tsx. Plain functions with no React, so they
 * are unit tested in tests/catalog-filters.test.ts.
 */
import type { ProductQuery } from "../frontApisRoute/products";

export const CATALOG_PAGE_SIZE = 15;
export const catalogFilterKeys = ["category", "subcategory", "type", "minPrice", "maxPrice", "organic", "stock", "inStock", "availability", "vendor", "location", "minRating", "onSale"] as const;
const sorts = new Set(["newest", "rating", "price_asc", "price_desc", "name", "discount"]);
const price = (value: string | null) => value !== null && value.trim() !== "" && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : undefined;

export function catalogQuery(params: URLSearchParams): ProductQuery {
  const stock = params.get("stock");
  const page = Number(params.get("page"));
  const rating = Number(params.get("minRating"));
  return {
    q: params.get("q")?.trim().slice(0, 100) || undefined,
    vendor: params.get("vendor") || undefined,
    location: params.get("location")?.trim().slice(0, 120) || undefined,
    minRating: rating > 0 && rating <= 5 ? rating : undefined,
    onSale: params.get("onSale") === "true" || undefined,
    category: params.get("category") || undefined,
    subcategory: params.get("subcategory")?.slice(0, 60) || undefined,
    type: params.get("type")?.slice(0, 60) || undefined,
    minPrice: price(params.get("minPrice")),
    maxPrice: price(params.get("maxPrice")),
    organic: params.get("organic") === "true" ? "true" : undefined,
    stock: stock === "all" ? undefined : stock === "in" || stock === "out" ? stock : params.get("inStock") === "true" ? "in" : undefined,
    // Products that can be pre-ordered now.
    availability: params.get("availability") === "preorder" ? "preorder" : undefined,
    sort: sorts.has(params.get("sort") || "") ? params.get("sort")! : "newest",
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    limit: CATALOG_PAGE_SIZE,
    view: "card",
  };
}

/**
 * The product request a catalogue address makes: its filters, the category of /category/:slug, and the sort: the
 * address's own, else "rating" for search, else the signed-in customer's saved sort.
 */
export function browseQuery(searchParams: URLSearchParams, options: { slug?: string | undefined; search?: boolean; savedSort?: string | undefined }) {
  const params = new URLSearchParams(searchParams);
  if (options.slug) params.set("category", options.slug);
  if (!params.has("sort")) {
    if (options.search) params.set("sort", "rating");
    else if (options.savedSort) params.set("sort", options.savedSort);
  }
  return { params, query: catalogQuery(params) };
}

/** The memory key of a product request (utils/catalogCache.ts). */
export const catalogKey = (query: ProductQuery) => `catalog:${JSON.stringify(query)}`;

/** Where a link leads in the catalogue: /products with its filters, or /category/:slug; null for any other address. */
export function catalogTarget(href: string, origin: string): { params: URLSearchParams; slug?: string } | null {
  let url: URL;
  try { url = new URL(href, origin); } catch { return null; }
  if (url.origin !== origin) return null;
  if (url.pathname === "/products") return { params: url.searchParams };
  const match = /^\/category\/([^/]+)\/?$/.exec(url.pathname);
  if (!match) return null;
  try { return { params: url.searchParams, slug: decodeURIComponent(match[1]!) }; } catch { return null; }
}

export function invalidCatalogBudget(params: URLSearchParams) {
  const min = price(params.get("minPrice"));
  const max = price(params.get("maxPrice"));
  return min !== undefined && max !== undefined && min > max;
}

export function changeCatalogFilter(params: URLSearchParams, key: string, value: string) {
  const next = new URLSearchParams(params);
  if (value) next.set(key, value); else next.delete(key);
  if (key !== "page") next.delete("page");
  if (key === "stock") next.delete("inStock");
  // A subcategory or product type belongs to one category.
  if (key === "category") { next.delete("subcategory"); next.delete("type"); }
  return next;
}

/**
 * The product query for one seller's profile page (/vendors/:slug). Reuses catalogQuery for the URL filters, then
 * pins the vendor to the profile's own slug and drops the location filter, so a crafted link such as
 * /vendors/a?vendor=b can never show another seller's products under seller A's name.
 * @param params the profile page's URL search params.
 * @param vendorSlug the slug from the route, i.e. the seller whose profile is open.
 */
export function vendorListingQuery(params: URLSearchParams, vendorSlug: string): ProductQuery {
  return { ...catalogQuery(params), vendor: vendorSlug, location: undefined };
}

/** True when the URL narrows the listing (search text or any filter), so an empty result means "nothing matches". */
export function hasListingFilters(params: URLSearchParams) {
  return params.has("q") || catalogFilterKeys.some(key => key !== "vendor" && key !== "location" && params.has(key));
}
