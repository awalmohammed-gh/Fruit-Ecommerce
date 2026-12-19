/**
 * Address helpers for one seller's shop page (/vendors/:vendorSlug), shared by pages/VendorStore.tsx and the shop's
 * components in components/vendor (Phase 15). Tabs, filters and page numbers all live in the address, so a shop view
 * can be shared or reloaded as it is.
 * Vendors page redesign: pageList also numbers the vendor directory's pages (components/vendor/VendorPagination).
 */

/** Numbers in Ghana's format (product and review counts). */
export const count = new Intl.NumberFormat("en-GH");

/** The shop address with its query; `jump` scrolls to the shop's content (used by page links). */
export function storeHref(path: string, params: URLSearchParams, jump = false) {
  const query = params.toString();
  return `${path}${query ? `?${query}` : ""}${jump ? "#vendor-shop-content" : ""}`;
}

/** A copy of the query with one value set, or removed when empty. */
export function setShopViewParam(params: URLSearchParams, key: string, value: string) {
  const next = new URLSearchParams(params);
  if (value) next.set(key, value);
  else next.delete(key);
  return next;
}

/**
 * The page numbers to show, with null for a gap. Up to seven pages are all listed; beyond that the first and last
 * pages, and the current page with its neighbours, so the row stays short on phones.
 */
export function pageList(page: number, pages: number): (number | null)[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, index) => index + 1);
  let from = Math.max(2, Math.min(page - 1, pages - 4));
  let to = Math.min(pages - 1, Math.max(page + 1, 5));
  // A gap would hide a single page; show that page instead.
  if (from === 3) from = 2;
  if (to === pages - 2) to = pages - 1;
  const middle = Array.from({ length: to - from + 1 }, (_, index) => from + index);
  return [1, ...(from > 2 ? [null] : []), ...middle, ...(to < pages - 1 ? [null] : []), pages];
}
