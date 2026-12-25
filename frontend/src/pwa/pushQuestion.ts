/**
 * When to ask someone to turn notifications on. Module: pwa. Used by components/pwa/AppNotices.tsx (whether to ask on
 * this page) and by PushQuestion.tsx and PushSettings.tsx (remembering a "no"). Small and without imports from
 * pwa/push.ts, so the storefront only downloads the push code for someone who is really going to be asked.
 *
 * Only a signed-in account is asked, because every notice belongs to an account. "Not now" is respected for a week, and
 * turning notifications off in the settings for a year. Only a date is kept in this browser, for each kind of account.
 */
import type { Account } from "../frontApisRoute/session";
import { pushRemembered } from "./pushMemory.ts";
import { quietRoute } from "./routes.ts";

/** Who the page belongs to, and so what the notifications would be about. A seller works from a customer account. */
export type PushPlace = "shopping" | "business" | "delivery" | "admin";
export const pushPlace = (pathname: string): PushPlace => /^\/admin(?:\/|$)/i.test(pathname) ? "admin"
  : /^\/delivery-partner(?:\/|$)/i.test(pathname) ? "delivery" : /^\/seller(?:\/|$)/i.test(pathname) ? "business" : "shopping";
export const placeAccount = (place: PushPlace): Account => (place === "admin" ? "admin" : place === "delivery" ? "partner" : "customer");

/** Not where someone is paying, signing in or filling in a form. Of the seller's pages, only the home page asks. */
export const asksHere = (pathname: string) => /^\/seller\/[^/]+\/overview\/?$/i.test(pathname) || !quietRoute(pathname);

export const NOT_NOW_DAYS = 7;
export const TURNED_OFF_DAYS = 365;
const DAY_MS = 86_400_000;
const key = (account: Account) => `greenfarm.push-question.${account}`;

/** Doesn't ask this account again in this browser for `days` days. */
export function askLater(account: Account, days: number, now = Date.now()) {
  try { localStorage.setItem(key(account), String(now + days * DAY_MS)); } catch { /* Storage blocked: it may ask again next visit. */ }
}
/** Whether this account can be asked now: not already on here, and no recent "no". */
export function mayAsk(account: Account, now = Date.now()) {
  if (pushRemembered(account)) return false;
  try { return !(Number(localStorage.getItem(key(account))) > now); } catch { return true; }
}
