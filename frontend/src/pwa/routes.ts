// Where the app's own notices (install offer, update available) may appear.

const path = (pathname: string) => pathname.toLowerCase().replace(/\/+$/, "") || "/";

/**
 * Pages where nothing should interrupt: paying, signing in, typing into forms, finishing a delivery.
 * The install offer and update notice wait until the visitor has moved on. The offline notice still shows,
 * because it explains why something there won't work.
 */
const QUIET = [
  /^\/checkout$/, /^\/login$/, /^\/forgot-password$/, /^\/reset-password$/, /^\/account$/, /^\/my-address$/,
  /^\/admin\/login$/, /^\/admin\/products\/(new|[^/]+\/edit)$/, /^\/admin\/settings$/,
  /^\/delivery-partner\/(login|apply)$/, /^\/delivery-partner\/deliveries\/[^/]+$/,
];
export const quietRoute = (pathname: string) => QUIET.some((pattern) => pattern.test(path(pathname)));

/**
 * Pages with their own bar fixed to the bottom of small screens (the driver workspace tabs, a product's buy bar).
 * Notices sit above it there instead of covering it.
 */
export function bottomBarRoute(pathname: string) {
  const current = path(pathname);
  return /^\/delivery-partner\/(dashboard|deliveries|history|profile)(\/|$)/.test(current) || /^\/products\/[^/]+$/.test(current);
}
