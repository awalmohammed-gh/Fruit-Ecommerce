/**
 * Address helpers for one seller's shop page (/vendors/:vendorSlug), shared by pages/VendorStore.tsx and the shop's
 * components in components/vendor (Phase 15). Tabs, filters and page numbers all live in the address, so a shop view
 * can be shared or reloaded as it is.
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
