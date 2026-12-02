import type { Product } from "../types";

// Discounts come from the server; this only narrows and orders the list on the Deals page.
export function filterDeals(deals: Product[], category: string, sort: string) {
  const result = deals.filter((product) => !category || product.category === category);
  if (sort === "saving") result.sort((a, b) => (b.originalPrice - b.price) - (a.originalPrice - a.price));
  else if (sort === "price") result.sort((a, b) => a.price - b.price);
  else result.sort((a, b) => b.discount - a.discount);
  return result;
}

export const DEALS_PAGE_SIZE = 8;

/** Clamp stale shared links after a category or its stock changes; never mutate the sorted offers. */
export function paginateDeals(deals: Product[], requestedPage: string | null) {
  const requested = Number(requestedPage);
  const totalPages = Math.max(1, Math.ceil(deals.length / DEALS_PAGE_SIZE));
  const page = Math.min(totalPages, Number.isSafeInteger(requested) && requested > 0 ? requested : 1);
  const offset = (page - 1) * DEALS_PAGE_SIZE;
  return {
    page, totalPages,
    products: deals.slice(offset, offset + DEALS_PAGE_SIZE),
    start: deals.length ? offset + 1 : 0,
    end: Math.min(offset + DEALS_PAGE_SIZE, deals.length),
  };
}
