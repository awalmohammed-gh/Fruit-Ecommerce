/**
 * The rules of the admin Pre-orders page: its filters in the address, what each card and status says, dates in short,
 * and which of the chosen listings can be stopped or opened. Module: pages/admin/lib. Pure functions, no requests.
 * Used by pages/admin/AdminPreorders.tsx and pages/admin/preorders. Tests: frontend/tests/preorder-page.test.ts.
 */
import type { ListingStatus, PlatformPreorderOption, PlatformPreorders, PreorderDates } from "../../../frontApisRoute/preorders";
import { changeOf } from "./dashboard.ts";
import { PAGE_SIZES } from "./orderPage.ts";

export const TABS: { value: ListingStatus | ""; label: string }[] = [
  { value: "", label: "All Listings" }, { value: "open", label: "Open" }, { value: "waiting", label: "Waiting for Stock" },
  { value: "late", label: "Late" }, { value: "closed", label: "Closed" },
];
export const DATES: { value: PreorderDates | ""; label: string }[] = [
  { value: "", label: "All Dates" }, { value: "arrive-7", label: "Arriving in 7 days" }, { value: "arrive-30", label: "Arriving in 30 days" },
  { value: "arrive-90", label: "Arriving in 90 days" }, { value: "close-7", label: "Ordering closes in 7 days" },
];

const oneOf = <T extends string>(value: string | null, options: { value: T }[]) => options.find((option) => option.value === value)?.value ?? ("" as T);

/** The page's filters, read from the address, so a filtered list can be linked to. A value nobody offers is ignored. */
export function filtersFrom(params: URLSearchParams, pageSize: number) {
  const own = params.get("view") === "own", vendor = params.get("vendor") ?? "", rows = Number(params.get("rows"));
  return {
    owner: own ? "own" as const : "" as const,
    // "overdue" is the word in links from before the redesign.
    state: params.get("state") === "overdue" ? "late" as const : oneOf(params.get("state"), TABS),
    q: params.get("q") ?? "",
    dates: oneOf(params.get("dates"), DATES),
    vendor: !own && /^[0-9a-f]{24}$/.test(vendor) ? vendor : "",
    category: params.get("category") ?? "",
    page: Math.max(1, Math.floor(Number(params.get("page"))) || 1),
    limit: PAGE_SIZES.includes(rows) ? rows : pageSize,
  };
}
export type PreorderFilters = ReturnType<typeof filtersFrom>;

export const rowKey = ({ productId, variantId }: Pick<PlatformPreorderOption, "productId" | "variantId">) => `${productId}:${variantId}`;
/** The ID the page shows for a listing; the search box finds it. */
export const listingId = ({ variantId }: Pick<PlatformPreorderOption, "variantId">) => `#${variantId.slice(-8).toUpperCase()}`;

const say = (value: string, options: Intl.DateTimeFormatOptions) => new Date(value).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });
/** "23 Dec 2026". Days are whole days in Ghana, which is UTC. */
export const day = (value: string) => say(value, { day: "2-digit", month: "short", year: "numeric" });
/** "23 – 24 Dec 2026", "28 Dec – 03 Jan 2027", or one day. */
export function dayRange(from: string, to?: string | null) {
  if (!to || day(from) === day(to)) return day(from);
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  return `${say(from, { day: "2-digit", ...(!sameMonth && { month: "short" }) })} – ${day(to)}`;
}

/** How full a pre-order is, in whole percent. Anything taken shows at least 1, and only a full one shows 100. */
export function percentTaken({ reserved, limit }: Pick<PlatformPreorderOption, "reserved" | "limit">) {
  if (!reserved || !limit) return 0;
  return reserved >= limit ? 100 : Math.min(99, Math.max(1, Math.round((reserved / limit) * 100)));
}

/** The badge's word, and under it why customers can't pre-order when the word alone doesn't say it. */
export function statusText({ status, state, opensAt, seller }: Pick<PlatformPreorderOption, "status" | "state" | "opensAt" | "seller">): { label: string; reason: string } {
  const label = { open: "Open", waiting: "Waiting for Stock", late: "Late", closed: "Closed" }[status];
  const reason = {
    open: "", closed: "", full: status === "late" ? "" : "Fully reserved", upcoming: opensAt ? `Opens ${say(opensAt, { day: "numeric", month: "short" })}` : "Opens later",
    paused: seller?.own ? "Stopped by GreenFarm" : "Stopped by the seller", stopped: "Seller stopped by GreenFarm", hidden: "Not on sale in the shop",
  }[state];
  return { label, reason };
}

export type CardTone = "orders" | "value" | "waiting" | "late";
export interface PreorderCard { tone: CardTone; label: string; value: number; line: number[]; /** What the line shows, for a pointer resting on the card. */ about: string; note: string; change?: number | null; alert?: boolean }

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString("en")} ${count === 1 ? one : many}`;

/** The four cards. The percentages compare pre-orders placed in the last seven days with the seven before. */
export function preorderCards({ orders, value, waiting, overdue, delayed, lines }: PlatformPreorders["figures"]): PreorderCard[] {
  const week = (line: number[]) => ({ now: sum(line.slice(7)), before: sum(line.slice(0, 7)) });
  const compared = (line: number[], alone: string) => {
    const { now, before } = week(line), change = changeOf(now, before);
    return { change, note: change !== null && before ? "vs week before" : now ? alone : "None placed in 14 days" };
  };
  const moved = delayed ? `${plural(delayed, "order")} moved to a later date` : "";
  return [
    { tone: "orders", label: "Customer Orders (Reservations)", value: orders, line: lines.orders, about: "Pre-orders placed per day, last 14 days", ...compared(lines.orders, `${week(lines.orders).now} new in 7 days`) },
    { tone: "value", label: "Reserved Value", value, line: lines.value, about: "Worth of the pre-orders placed per day, last 14 days", ...compared(lines.value, "With delivery, not sales yet") },
    { tone: "waiting", label: "Waiting for Stock", value: waiting, line: lines.arriving, about: "Goods customers wait for, by expected day, next 14 days", note: waiting ? "Goods still to come" : "No goods owed" },
    { tone: "late", label: "Delayed Arrivals", value: overdue, line: lines.late, about: "Listings late on each of the last 14 days", note: overdue ? "Needs attention" : moved || "Everything is on time", alert: overdue > 0 },
  ];
}

/** Whether a GreenFarm listing's new pre-orders can be stopped now, or opened again. Sellers decide about their own. */
export const canStop = ({ seller, paused, status }: Pick<PlatformPreorderOption, "seller" | "paused" | "status">) => !!seller?.own && !paused && status === "open";
export const canReopen = ({ seller, paused }: Pick<PlatformPreorderOption, "seller" | "paused">) => !!seller?.own && paused;

/** Chosen listings by product: one request changes every chosen size of a product. */
export function byProduct<T extends { productId: string }>(options: T[]) {
  const groups = new Map<string, T[]>();
  for (const option of options) groups.set(option.productId, [...(groups.get(option.productId) ?? []), option]);
  return [...groups.entries()];
}
