/**
 * What the Revenue page works out from the server's figures: the change against the period before, the sources from most
 * to least money, who the money received belongs to, and the filters kept in the address. Module: pages/admin/lib.
 * Used by pages/admin/revenue/*. Plain functions without requests, tested in tests/revenue-page.test.ts.
 */
import type { Income, IncomePaymentQuery, IncomeSource, IncomeUnit, PaymentFilter, PaymentStatus, Settlement } from "../../../frontApisRoute/finance";
import { periodFrom } from "./dashboard.ts";
import { SOURCE_INFO } from "./incomeSources.ts";
import { PAGE_SIZES } from "./orderPage.ts";

const SOURCES = Object.keys(SOURCE_INFO) as IncomeSource[];

const round = (value: number) => Math.round(value * 100) / 100;

export interface Change { way: "up" | "down" | "same"; text: string }
/** "+12.4%" against the figure before. Null when there was nothing (or less than nothing) before: a percentage of that says nothing. */
export function changeAgainst(current: number, previous: number): Change | null {
  if (previous <= 0) return current === previous ? { way: "same", text: "0%" } : null;
  const percent = Math.round(((current - previous) / previous) * 1000) / 10;
  return { way: percent > 0 ? "up" : percent < 0 ? "down" : "same", text: `${percent > 0 ? "+" : ""}${percent.toLocaleString("en-GB")}%` };
}

export const UNITS: { value: IncomeUnit; label: string }[] = [{ value: "day", label: "Daily" }, { value: "week", label: "Weekly" }, { value: "month", label: "Monthly" }];
/** The columns a period opens with, as the server chooses them. */
export const usualUnit = (days: number): IncomeUnit => (days <= 31 ? "day" : days <= 92 ? "week" : "month");
/** A year of days is more columns than fit; the server refuses it too. */
export const unitFits = (unit: IncomeUnit, days: number) => unit !== "day" || days <= 90;

/** Which axis dates to write, counting back from the last column: about seven, so they never touch. */
export const labelEvery = (columns: number) => Math.max(1, Math.ceil(columns / 7));

/** Every source with its share of the income, from most to least; sources with the same amount keep their usual order. */
export function sourceRows({ sources, income }: Pick<Income, "sources" | "income">) {
  return [...sources].sort((a, b) => b.amount - a.amount || SOURCES.indexOf(a.key) - SOURCES.indexOf(b.key))
    .map((source) => ({ ...source, share: income.gross > 0 ? (source.amount / income.gross) * 100 : 0 }));
}

export type Owner = "greenfarm" | "sellers" | "riders" | "tax";
export interface MoneyShare { owner: Owner; name: string; amount: number; share: number; /** Where its piece of the ring starts, in percent. */ start: number }
/**
 * Who the money received belongs to. The amounts add up to the total. The sellers' part can be below zero, when they
 * paid for boosts from older earnings: then it has no piece of the ring. Riders are listed only when they earned something.
 */
export function moneyShares({ received }: Pick<Income, "received">): MoneyShare[] {
  const parts: { owner: Owner; name: string }[] = [
    { owner: "greenfarm", name: "GreenFarm's income" }, { owner: "sellers", name: "Sellers' money" },
    ...(received.riders ? [{ owner: "riders" as const, name: "Riders' part" }] : []), { owner: "tax", name: "Tax" },
  ];
  const whole = parts.reduce((sum, { owner }) => sum + Math.max(0, received[owner]), 0);
  let start = 0;
  return parts.map((part) => {
    const share = whole ? (Math.max(0, received[part.owner]) / whole) * 100 : 0;
    const placed = { ...part, amount: received[part.owner], share, start };
    start += share;
    return placed;
  });
}

const LINE_POINTS = 10;
/** A card's small line: neighbouring columns added together, so thirty single days read as a trend, not as spikes. */
function trendLine(values: number[]) {
  const size = Math.ceil(values.length / LINE_POINTS);
  return Array.from({ length: Math.ceil(values.length / size) }, (_, index) => round(values.slice(index * size, (index + 1) * size).reduce((sum, value) => sum + value, 0)));
}
/** The four cards' figures, each with its line over the period. */
export function headlineFigures({ income, received, previous, buckets }: Income) {
  return {
    income: { value: income.net, before: previous.income, line: trendLine(buckets.map((bucket) => Object.values(bucket.values).reduce((sum, value) => sum + value, 0) - bucket.refunds)) },
    collected: { value: received.total, before: previous.received, line: trendLine(buckets.map((bucket) => bucket.received)) },
    sellers: { value: received.sellers, before: previous.sellers, line: trendLine(buckets.map((bucket) => bucket.sellers)) },
    tax: { value: received.tax, before: previous.tax, line: trendLine(buckets.map((bucket) => bucket.tax)) },
  };
}

export const PAYMENT_FILTERS: { value: PaymentFilter; label: string }[] = [
  { value: "paid", label: "Paid" }, { value: "refunded", label: "Refunded" }, { value: "settled", label: "Settled" }, { value: "waiting", label: "Not settled yet" },
];
export const STATUS_TEXT: Record<PaymentStatus, string> = { paid: "Paid", "part-refunded": "Part refunded", refunded: "Refunded" };
export const SETTLEMENT_TEXT: Record<Settlement, { label: string; tone: "done" | "waiting" | "problem"; means: string }> = {
  settled: { label: "Settled", tone: "done", means: "GreenFarm has this money." },
  "with-rider": { label: "With rider", tone: "waiting", means: "The rider holds the cash and hasn't handed it in yet." },
  "to-check": { label: "To check", tone: "waiting", means: "Mobile money the office hasn't confirmed yet." },
  "not-found": { label: "Not found", tone: "problem", means: "The office could not find this mobile money payment." },
};

export const DEFAULT_ROWS = 10;
/** The page's choices, read from the address, so a refresh, a link or the Back button keeps them. Anything not offered is ignored. */
export function revenueFilters(params: URLSearchParams): IncomePaymentQuery {
  const rows = Number(params.get("rows"));
  return {
    days: periodFrom(params.get("days")),
    source: SOURCES.find((source) => source === params.get("source")) ?? "",
    filter: PAYMENT_FILTERS.find((filter) => filter.value === params.get("status"))?.value ?? "",
    q: params.get("q") ?? "",
    page: Math.max(1, Math.floor(Number(params.get("page"))) || 1),
    limit: PAGE_SIZES.includes(rows) ? rows : DEFAULT_ROWS,
  };
}
