/**
 * Pre-orders as shoppers read them: the expected date in words, what a product card says, and how many can be taken.
 *
 * Module: shared pure helpers (no React, no requests). Used by the product cards, the product page, the basket, checkout,
 * My Orders and the Pre-orders pages of sellers and GreenFarm.
 * The wording mirrors backend models/preorderOptions.ts (expectedText), so a screen, a notice and an email say the same.
 * A date is always an estimate: "expected around", never "delivered on". The server decides whether a pre-order is open,
 * what it costs and how many are left; nothing here is sent back as a price or a promise.
 */
import type { PreorderInfo, Product } from "../types";
import { hasChoices } from "./sellingOptions.ts";

/** "now": goods in stock. "preorder": goods still to come. The two are checked out separately. */
export type SaleMode = "now" | "preorder";

// Dates are whole days stored in UTC, which is Ghana's time all year.
const day = (value: string, year = true) => new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "long", ...(year && { year: "numeric" }), timeZone: "UTC" });
/** "12 January 2027". */
export const longDay = (value: string) => day(value);
/** "12 Jan", for small spaces. */
export const shortDay = (value: string) => new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

// The seller's limits, as in backend config/preorderPolicy.ts, which enforces them.
export const MAX_PREORDER_DAYS = 180;
export const MAX_PREORDER_LIMIT = 100_000;
export const MAX_PREORDER_NOTE = 300;
/** Today as "YYYY-MM-DD" in Ghana time (UTC), as date fields write it; and a day some days later. */
export const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export interface ExpectedDates { expectedFrom: string; expectedTo?: string | null | undefined }
/** "around 12 January 2027", or "between 12 January and 20 January 2027". */
export function expectedText({ expectedFrom, expectedTo }: ExpectedDates) {
  if (!expectedTo || expectedTo === expectedFrom) return `around ${day(expectedFrom)}`;
  const sameYear = new Date(expectedFrom).getUTCFullYear() === new Date(expectedTo).getUTCFullYear();
  return `between ${day(expectedFrom, !sameYear)} and ${day(expectedTo)}`;
}
/** The same, short: "around 12 Jan" or "12 Jan to 20 Jan". */
export const shortExpected = ({ expectedFrom, expectedTo }: ExpectedDates) =>
  (!expectedTo || expectedTo === expectedFrom ? `around ${shortDay(expectedFrom)}` : `${shortDay(expectedFrom)} to ${shortDay(expectedTo)}`);

/** The most one shopper can pre-order now; none while it isn't open. */
export const preorderLimit = (preorder: Pick<PreorderInfo, "state" | "perCustomer" | "placesLeft">) =>
  (preorder.state === "open" ? Math.min(preorder.perCustomer, preorder.placesLeft ?? preorder.perCustomer) : 0);

/** Why a pre-order can't be placed right now; nothing while it is open. */
export function preorderClosedText(preorder: Pick<PreorderInfo, "state" | "opensAt">) {
  if (preorder.state === "open") return null;
  if (preorder.state === "full") return "Fully pre-ordered";
  if (preorder.state === "upcoming") return preorder.opensAt ? `Pre-orders open ${shortDay(preorder.opensAt)}` : "Pre-orders open soon";
  return "Pre-orders closed";
}

/**
 * How a product card reads: whether it can be bought or pre-ordered, its badge and its button. For a pre-order both say
 * "Order" and the card names no date; the button opens the product's page, which says when the goods are expected and
 * what a pre-order means before anything goes in the basket (components/product/PreorderTerms.tsx).
 */
export interface CardState {
  available: boolean;
  /** Neither in stock nor open for pre-orders: the picture is greyed out. */
  muted: boolean;
  badge: string | null;
  /** The button opens the product's page instead of adding to the basket: there is something to choose or to read. */
  link: "Choose option" | "Order" | null;
  /** The disabled button's words when there is nothing to do. */
  blocked: string;
}
export function cardState(product: Pick<Product, "stock" | "preorder" | "optionCount">): CardState {
  const available = product.stock > 0;
  // The server sends `preorder` with a card only when nothing is in stock.
  const preorder = available ? undefined : product.preorder;
  const open = preorder?.state === "open";
  const closed = preorder ? preorderClosedText(preorder) : null;
  return {
    available, muted: !available && !open,
    badge: available ? null : open ? "Order" : closed ?? "Out of stock",
    link: available ? (hasChoices(product) ? "Choose option" : null) : open ? "Order" : null,
    blocked: closed ?? "Out of stock",
  };
}

/** A seller's checkout page. Pre-orders have their own, because they are a separate order. */
export const checkoutPath = (slug: string, mode: SaleMode = "now") => `/checkout/${encodeURIComponent(slug)}${mode === "preorder" ? "?mode=preorder" : ""}`;
