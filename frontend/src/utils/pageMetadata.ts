/**
 * What the browser tab and search engines are told about an address, before the server is asked. Module: utils; used by
 * components/seo/SeoManager.tsx. Plain functions, tested in tests/audit-step-7.test.ts.
 * Private pages have a fixed title and never need the server. A new customer page needs a line here and in PRIVATE in
 * backend/services/seo.ts, or its tab says "Page not found".
 */
import { catalogFilterKeys } from "./catalogFilters.ts";
import { settingsSections } from "./customerAccountRoutes.ts";

const privatePages: [RegExp, string][] = [
  [/^\/login$/, "Sign in"], [/^\/forgot-password$/, "Forgot password"], [/^\/reset-password$/, "Reset password"], [/^\/cart$/, "Your cart"], [/^\/checkout(?:\/[^/]+)?$/, "Checkout"],
  [/^\/account$/, "My account"], [/^\/my-orders(?:\/.*)?$/, "My orders"], [/^\/my-address$/, "Saved addresses"], [/^\/following$/, "Stores you follow"], [/^\/recently-viewed$/, "Recently viewed"], [/^\/wishlist$/, "Your wishlist"], [/^\/notifications$/, "Notifications"],
  ...settingsSections.map(({ key, label }): [RegExp, string] => [new RegExp(`^/account/${key}$`), label]),
  [/^\/admin(?:\/.*)?$/, "GreenFarm Management"], [/^\/delivery(?:-partner)?(?:\/.*)?$/, "Delivery partner"],
];

/** A private page's title; undefined for a page the server describes. */
export const privateTitle = (path: string) =>
  path === "/delivery-partner/apply" ? undefined : privatePages.find(([pattern]) => pattern.test(path))?.[1];

/** What narrows or reorders a product list. Tracking codes on a shared link (fbclid, utm_source) are not among them. */
const listFilters: ReadonlySet<string> = new Set([...catalogFilterKeys, "sort", "q"]);

/** The address the server is asked about: only the parts that change the page's description, so filters share one answer. */
export function metadataPath(path: string, search: string) {
  const query = new URLSearchParams(search);
  const relevant = new URLSearchParams();
  if (path === "/search") {
    const term = query.get("q")?.trim();
    if (term) relevant.set("q", term);
  } else if (path === "/products" || path.startsWith("/category/")) {
    const page = query.get("page");
    const category = path === "/products" ? query.get("category") : null;
    if (page && page !== "1") relevant.set("page", page);
    if (category) relevant.set("category", category);
    if ([...query.keys()].some((key) => listFilters.has(key) && !(key === "category" && category))) relevant.set("filtered", "1");
  }
  return relevant.size ? `${path}?${relevant}` : path;
}
