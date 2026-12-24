/**
 * The rider's Earnings page (pages/delivery/DeliveryEarnings.tsx): its periods, the chart's bars and their words.
 * Module: utils. No requests. Days are Ghana days (UTC), as on the server (backend/services/riderHistory.ts).
 * - EARNING_PERIODS, earningPeriodFrom: the period buttons; an unknown word is the last 7 days.
 * - earningRange: a period's first and last day, and the days just before it to compare with.
 * - earningBars: one bar per day, or per month for 12 months, the empty ones too, oldest first.
 * - comparison: how much more or less than the days before, in words.
 * - orderCount: "1 order", "3 orders".
 * - chartTop: a round number at or above the tallest bar, for the chart's scale.
 */
import type { HistoryTotals } from "../frontApisRoute/delivery.ts";
import { dayName, type DayRange } from "./riderHistory.ts";

export const EARNING_PERIODS = [
  { key: "", label: "7 days", before: "the 7 days before" },
  { key: "30-days", label: "30 days", before: "the 30 days before" },
  { key: "12-months", label: "12 months", before: "the 12 months before" },
] as const;
export type EarningPeriod = (typeof EARNING_PERIODS)[number]["key"];
export const earningPeriodFrom = (word: string | null): EarningPeriod => EARNING_PERIODS.find(({ key }) => key === word)?.key ?? "";

const DAY = 86_400_000;
const dateOf = (at: number) => new Date(at).toISOString().slice(0, 10);
/** The first day of the month `months` before the month of `at`. */
const monthStart = (at: number, months: number) => Date.UTC(new Date(at).getUTCFullYear(), new Date(at).getUTCMonth() - months, 1);

export function earningRange(period: EarningPeriod, now = Date.now()): { now: Required<DayRange>; before: Required<DayRange> } {
  if (period === "12-months") {
    const start = monthStart(now, 11);
    return { now: { from: dateOf(start), to: dateOf(now) }, before: { from: dateOf(monthStart(now, 23)), to: dateOf(start - DAY) } };
  }
  const days = period === "30-days" ? 30 : 7;
  return {
    now: { from: dateOf(now - (days - 1) * DAY), to: dateOf(now) },
    before: { from: dateOf(now - (2 * days - 1) * DAY), to: dateOf(now - days * DAY) },
  };
}

/** One day or month of the chart: `name` in full, `short` for under the bar. */
export interface EarningBar extends Required<DayRange> { name: string; short: string; delivered: number; earned: number }

const words = (date: string, options: Intl.DateTimeFormatOptions) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });
export function earningBars(period: EarningPeriod, days: HistoryTotals["days"], now = Date.now()): EarningBar[] {
  const bars: EarningBar[] = [];
  if (period === "12-months") {
    for (let months = 11; months >= 0; months--) {
      const from = dateOf(monthStart(now, months)), to = months ? dateOf(monthStart(now, months - 1) - DAY) : dateOf(now);
      bars.push({ from, to, name: words(from, { month: "long", year: "numeric" }), short: words(from, { month: "short" }), delivered: 0, earned: 0 });
    }
  } else {
    const count = period === "30-days" ? 30 : 7;
    for (let ago = count - 1; ago >= 0; ago--) {
      const date = dateOf(now - ago * DAY);
      bars.push({ from: date, to: date, name: dayName(date, now), short: words(date, count === 7 ? { weekday: "short" } : { day: "numeric" }), delivered: 0, earned: 0 });
    }
  }
  for (const day of days) {
    const bar = bars.find(({ from, to }) => day.date >= from && day.date <= to);
    if (!bar) continue;
    bar.delivered += day.delivered;
    bar.earned = Math.round((bar.earned + day.earned) * 100) / 100;
  }
  return bars;
}

/** Null when there is nothing to compare with. */
export function comparison(earned: number, before: number): { way: "up" | "down" | "same"; amount: number } | null {
  if (!before) return null;
  const amount = Math.round((earned - before) * 100) / 100;
  return { way: amount > 0 ? "up" : amount < 0 ? "down" : "same", amount: Math.abs(amount) };
}

export const orderCount = (count: number) => `${count} ${count === 1 ? "order" : "orders"}`;

export function chartTop(highest: number) {
  if (highest <= 0) return 10;
  const size = 10 ** Math.floor(Math.log10(highest));
  return (([1, 2, 4, 5, 10].find((step) => step * size >= highest) ?? 10) * size);
}
