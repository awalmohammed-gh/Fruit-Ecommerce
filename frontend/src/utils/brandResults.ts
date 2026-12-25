/**
 * A brand's results in plain words and one row for every day, for its private page (pages/promoteBrand/BrandResults.tsx).
 * Module: utils; tested in tests/brand-results.test.ts. Days are Ghana days, which are UTC days all year.
 */
import type { AdvertTotals, ResultsView } from "../frontApisRoute/brands";

const DAY = 86_400_000;
const midnight = (at: string) => Date.parse(`${at.slice(0, 10)}T00:00:00Z`);
const say = (time: number, options: Intl.DateTimeFormatOptions) => new Date(time).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });
const count = (value: number) => value.toLocaleString("en-GH");
export const times = (value: number) => `${count(value)} time${value === 1 ? "" : "s"}`;

/** `today`: this day isn't over yet and the advert still runs, so its numbers can grow. */
export interface ResultDay extends AdvertTotals { key: string; weekday: string; date: string; name: string; today: boolean }

/**
 * Every day from the start until now (or the end), also the ones nobody saw it: the server sends only days with a view
 * or a click. A counted day outside these is kept too, so the days always add up to the totals.
 */
export function everyDay({ startsAt, endsAt, asOf, results: { days } }: Pick<ResultsView, "startsAt" | "endsAt" | "asOf" | "results">): ResultDay[] {
  const now = Date.parse(asOf), today = midnight(asOf);
  if (Date.parse(startsAt) > now && !days.length) return [];
  const counted = new Map(days.map((row) => [midnight(row.day), row]));
  // An advert that ends at midnight didn't run on the day that begins then.
  const end = Math.min(now, Date.parse(endsAt) - 1), lastRun = midnight(new Date(end).toISOString());
  const first = Math.min(midnight(startsAt), ...counted.keys()), last = Math.max(lastRun, ...counted.keys());
  return Array.from({ length: Math.round((last - first) / DAY) + 1 }, (_, index) => {
    const at = first + index * DAY, row = counted.get(at);
    return {
      key: new Date(at).toISOString().slice(0, 10), weekday: say(at, { weekday: "short" }), date: say(at, { day: "numeric", month: "short" }),
      name: say(at, { weekday: "long", day: "numeric", month: "long" }), today: at === today && now < Date.parse(endsAt), views: row?.views ?? 0, clicks: row?.clicks ?? 0,
    };
  });
}

/** The day it was seen most (the first of them when two are equal), or null before anyone saw it. */
export const bestDay = (days: ResultDay[]) => days.reduce<ResultDay | null>((best, day) => day.views > (best?.views ?? 0) ? day : best, null);

/** Which day of the advert it is, how many it has, and how many are left. */
export function progress({ startsAt, endsAt, asOf }: Pick<ResultsView, "startsAt" | "endsAt" | "asOf">) {
  const from = Date.parse(startsAt), until = Date.parse(endsAt), now = Date.parse(asOf);
  const total = Math.max(1, Math.round((until - from) / DAY));
  return { total, day: Math.min(total, Math.max(0, Math.floor((now - from) / DAY) + 1)), left: Math.max(0, Math.min(total, Math.ceil((until - now) / DAY))) };
}

/** How it is doing, in sentences anyone can read. Only what was counted: no promises and no "good" or "bad". */
export function verdict({ state, results: { total: { views, clicks } } }: Pick<ResultsView, "state" | "results">) {
  const over = state === "ended" || state === "cancelled";
  if (!views) return over ? "Nobody was counted while it was shown." : "Nobody has been counted yet. The numbers appear here as soon as shoppers see it.";
  const seen = over ? `Shoppers saw your advert ${times(views)}` : `Shoppers have seen your advert ${times(views)}`;
  if (!clicks) return `${seen}. ${over ? "Nobody opened it." : "Nobody has opened it yet."}`;
  const every = Math.round(views / clicks);
  return `${seen} and opened it ${times(clicks)}.${every > 1 ? ` That is about 1 in every ${count(every)}.` : ""}`;
}
