// Where a customer goes after signing in: back to the page that sent them to /login.
// The destination comes from router state, so it is checked before use: it must be a page on this site,
// and never a sign-in or password page or the admin / delivery partner areas.
const NOT_FOR_CUSTOMERS = ["/login", "/forgot-password", "/reset-password", "/admin", "/delivery-partner", "/delivery"];
// The driver application pages are part of the store, open to everyone.
const STORE_DRIVER_PAGES = /^\/delivery-partner\/(?:apply|status)\/?$/;

/** Where a shopper goes when no page sent them to sign in, e.g. after opening /login directly. */
export const CUSTOMER_HOME = "/";

/**
 * The page to come back to after signing in, for the router state (`from`) of a link to a sign-in page: the page the
 * link is on. Between the sign-in and password pages, it is the page that was waiting already.
 */
export function signInReturnPath({ pathname, search, hash, state }: { pathname: string; search: string; hash: string; state: unknown }): string {
  const waiting = (state as { from?: unknown } | null)?.from;
  return typeof waiting === "string" ? waiting : pathname + search + hash;
}

export function customerDestination(requested: unknown): string | null {
  if (typeof requested !== "string" || !requested.startsWith("/") || requested.includes("\\")) return null;
  let url: URL;
  try { url = new URL(requested, window.location.origin); } catch { return null; }
  // "//evil.com" and similar resolve to another origin.
  if (url.origin !== window.location.origin) return null;
  const path = url.pathname.toLowerCase();
  if (!STORE_DRIVER_PAGES.test(path) && NOT_FOR_CUSTOMERS.some((area) => path === area || path.startsWith(area + "/"))) return null;
  return url.pathname + url.search + url.hash;
}
