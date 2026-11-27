import type { ProductQuery } from "../frontApisRoute/products";

export const CATALOG_PAGE_SIZE = 15;
export const catalogFilterKeys = ["category", "minPrice", "maxPrice", "organic", "stock", "inStock"] as const;
const sorts = new Set(["newest", "rating", "price_asc", "price_desc", "name"]);
const price = (value: string | null) => value !== null && value.trim() !== "" && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : undefined;

export function catalogQuery(params: URLSearchParams): ProductQuery {
  const stock = params.get("stock");
  const page = Number(params.get("page"));
  return {
    category: params.get("category") || undefined,
    minPrice: price(params.get("minPrice")),
    maxPrice: price(params.get("maxPrice")),
    organic: params.get("organic") === "true" ? "true" : undefined,
    stock: stock === "all" ? undefined : stock === "in" || stock === "out" ? stock : params.get("inStock") === "true" ? "in" : undefined,
    sort: sorts.has(params.get("sort") || "") ? params.get("sort")! : "newest",
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    limit: CATALOG_PAGE_SIZE,
    view: "card",
  };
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
  return next;
}
