/**
 * Recently Viewed (home page redesign, 2026-12-22). Module: storefront discovery.
 * A guest's list lives only in their own browser (localStorage, RECENT_KEY): at most RECENT_LIMIT product IDs with
 * the time each was opened, newest first. Nothing about the product is stored: the home row asks the server for the
 * current card (price, stock) each time. A signed-in customer's list is kept on the server instead (POST /api/home/
 * recent); on their first view after signing in, the browser's list is sent along and then removed from the browser.
 * Used by pages/ProductPage.tsx (recordView), components/landing/RecentlyViewed.tsx and the search box (loadRecent).
 */
import { apiRequest } from "../frontApisRoute/client";
import { homeApi } from "../frontApisRoute/home";
import { parseRecent, productId, RECENT_LIMIT, withView, type Seen } from "./recentList";

export const RECENT_KEY = "greenfarm.recently-viewed";

// Bumped on every change, so the home row knows to load again when the shopper comes back to it.
let version = 0;
export const recentVersion = () => version;

export function readRecent(): Seen[] {
  try { return parseRecent(window.localStorage.getItem(RECENT_KEY)); } catch { return []; }
}
function save(list: Seen[]) {
  version++;
  try {
    if (list.length) window.localStorage.setItem(RECENT_KEY, JSON.stringify(list));
    else window.localStorage.removeItem(RECENT_KEY);
  } catch { /* Browser storage may be disabled or full: the row simply stays empty. */ }
}

/** Sends the browser's list to the signed-in customer's account once, then forgets it here. */
export async function mergeGuestList(extra: string[] = []) {
  const ids = [...new Set([...extra, ...readRecent().map((entry) => entry.id)])].slice(0, RECENT_LIMIT);
  if (!ids.length) return;
  await apiRequest<void>("/home/recent", { method: "POST", body: JSON.stringify({ ids }) });
  version++;
  if (readRecent().length) save([]);
}

/** The list as current product cards, newest first: the account's when signed in, otherwise this browser's. */
export async function loadRecent(signedIn: boolean) {
  if (!signedIn) return homeApi.products(readRecent().map((entry) => entry.id));
  await mergeGuestList().catch(() => undefined); // the account's list still shows if this fails
  return homeApi.recent();
}

/** Records that a product page was opened: on the account when signed in, otherwise in this browser. */
export async function recordView(id: string, signedIn: boolean) {
  if (!productId.test(id)) return;
  if (signedIn) return mergeGuestList([id]);
  save(withView(readRecent(), id, Date.now()));
}

/** "Clear": empties the list (the account's too, when signed in). */
export async function clearRecent(signedIn: boolean) {
  save([]);
  if (signedIn) await apiRequest<void>("/home/recent", { method: "DELETE" });
}
