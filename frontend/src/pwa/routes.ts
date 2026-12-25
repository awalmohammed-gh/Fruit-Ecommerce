// Where the app's own notices (install offer, update available) may appear.

const path = (pathname: string) => pathname.toLowerCase().replace(/\/+$/, "") || "/";

/**
 * Pages where nothing should interrupt: paying, signing in, typing into forms, finishing a delivery.
 * The install offer and update notice wait until the visitor has moved on. The offline notice still shows,
 * because it explains why something there won't work.
 */
const QUIET = [
  /^\/checkout$/, /^\/login$/, /^\/forgot-password$/, /^\/reset-password$/, /^\/account(?:\/|$)/, /^\/my-address$/,
  /^\/admin\/products\/(new|[^/]+\/edit)$/, /^\/admin\/settings$/,
  /^\/delivery-partner\/(login|apply|forgot-password|reset-password)$/, /^\/delivery-partner\/deliveries\/[^/]+$/,
  /^\/sell$/, /^\/seller(?:\/|$)/, /^\/admin\/vendors$/,
];
export const quietRoute = (pathname: string) => QUIET.some((pattern) => pattern.test(path(pathname)));

/**
 * Driver and seller workspace pages, which have tabs at the bottom of small screens. Notices sit above them there.
 * (In the store, notices follow the bottom tabs and a product's buy bar through CSS variables instead.)
 */
export function bottomBarRoute(pathname: string) {
  return /^\/delivery-partner\/(dashboard|deliveries|history|earnings|profile)(\/|$)|^\/seller\/[^/]+\/./.test(path(pathname));
}
