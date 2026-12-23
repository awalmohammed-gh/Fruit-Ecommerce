/**
 * A seller's own boosts: the time left on a running one, whether shoppers can see it now, and buying it again.
 * Module: promotions; pure functions, used by pages/seller/SellerBoosts.tsx, RunningBoosts.tsx and BoostHistory.tsx
 * (tests/boost-history.test.ts). Only what the server sent is used: no views, clicks or sales, which nobody counts yet.
 */
import type { BoostPackage, ProductBoost, SellerBoosts } from "../frontApisRoute/boosts";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** The server lists at most this many of the seller's products in stock: past it, a missing one proves nothing. */
const LISTED = 200;
const words = (value: number, noun: string) => `${value} ${noun}${value === 1 ? "" : "s"}`;

/** "5 days, 3 hours left", "3 hours left", "Less than an hour left", or "Ending now" once the time is up. Never rounded up. */
export function timeLeft(endsAt: string, now: number): string {
  const left = new Date(endsAt).getTime() - now;
  if (left <= 0) return "Ending now";
  const days = Math.floor(left / DAY), hours = Math.floor((left % DAY) / HOUR);
  const parts = [...(days ? [words(days, "day")] : []), ...(hours ? [words(hours, "hour")] : [])];
  return parts.length ? `${parts.join(", ")} left` : "Less than an hour left";
}

/** How much of the paid time has passed, from 0 to 100. */
export function timeUsed(startsAt: string, endsAt: string, now: number): number {
  const start = new Date(startsAt).getTime(), length = new Date(endsAt).getTime() - start;
  return length > 0 ? Math.round(Math.min(1, Math.max(0, (now - start) / length)) * 100) : 100;
}

const inStock = (data: Pick<SellerBoosts, "products">, boost: Pick<ProductBoost, "product">) => data.products.find((product) => product._id === boost.product);
const missing = (data: Pick<SellerBoosts, "products">, boost: Pick<ProductBoost, "product">) => !inStock(data, boost) && data.products.length < LISTED;

type Shown = Pick<SellerBoosts, "onHome" | "products" | "store">;
/** Why shoppers can't see a running boost now, or not everywhere, or "" when they can. */
export function notShownNow(data: Shown, boost: Pick<ProductBoost, "kind" | "product">): string {
  if (boost.kind === "store" && !data.store.hasProducts) return "Not shown now: your store has no live product in stock.";
  if (boost.kind === "product" && missing(data, boost)) return "Not shown now: this product is out of stock or not live.";
  return data.onHome[boost.kind] ? "" : `GreenFarm has hidden this row on the home page for now. ${boost.kind === "store" ? "The Vendors page still shows your store." : "Its category and searches still show it."}`;
}

/** What "Boost Again" does for a boost that is over. */
export interface Again {
  /** The same plan, when it is still on sale; null: the seller chooses another. */
  packageId: string | null;
  /** The product to fill in (product boosts). */
  productId?: string;
  /** Why it can't be bought again now, in a few words, or "". */
  reason: string;
}

/** Whether the row offers buying again: a boost that ended or was never paid. One stopped by GreenFarm doesn't: the seller reads why first. */
export const canRepeat = (boost: Pick<ProductBoost, "status">) => ["ended", "failed", "cancelled"].includes(boost.status);

/**
 * Finds the same plan and product for a new purchase, at today's price. Boosts bought before 2026-12-23 don't say which
 * plan it was, so those are matched by name and days.
 * @param blocked why this kind can't be bought at all now (boostBlocked), or "".
 */
export function boostAgain(data: Pick<SellerBoosts, "packages" | "storePackages" | "products">, boost: Pick<ProductBoost, "kind" | "product" | "package">, blocked: string): Again {
  const plans: BoostPackage[] = boost.kind === "store" ? data.storePackages : data.packages;
  const bought = boost.package;
  const plan = plans.find((entry) => (bought.packageId ? entry._id === bought.packageId : entry.name === bought.name && entry.days === bought.days));
  const again = { packageId: plan?._id ?? null };
  if (boost.kind === "store") return { ...again, reason: blocked || !plans.length ? "Not available now" : "" };
  const product = inStock(data, boost);
  // The product's own reason first: it says more than "not available".
  const reason = product?.boosted ? "Already boosted" : missing(data, boost) ? "Out of stock or not live" : blocked || !plans.length ? "Not available now" : "";
  return { ...again, ...(product && { productId: product._id }), reason };
}

/** Running boosts, and paid ones GreenFarm is checking: shown as cards. Requests still waiting have their own panel; the rest is history. */
export function splitBoosts(boosts: ProductBoost[]) {
  const now = (boost: ProductBoost) => boost.status === "active" || boost.status === "problem";
  return { current: boosts.filter(now), past: boosts.filter((boost) => !now(boost) && boost.status !== "awaiting-payment") };
}

/** "You paid GH₵40.00 last time." when today's price or days differ from the boost being repeated, else "". */
export function changedSince(plan: Pick<BoostPackage, "price" | "days">, last: { price: number; days: number } | undefined, money: (value: number) => string): string {
  if (!last || (last.price === plan.price && last.days === plan.days)) return "";
  return `Last time it was ${money(last.price)} for ${words(last.days, "day")}. Today it is ${money(plan.price)} for ${words(plan.days, "day")}.`;
}

