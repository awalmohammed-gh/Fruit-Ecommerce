/**
 * The admin dashboard's small rules: the period it shows, what its red strip lists and the shape of a trend line.
 * Module: admin (pure helpers, no React, no requests). Used by pages/admin/AdminDashboard.tsx and pages/admin/dashboard.
 */
import type { PlatformOverview } from "../../../frontApisRoute/platformAdmin";

/** The periods on offer; the server accepts the same ones (backend services/overviewTrends.ts PERIOD_DAYS). */
export const PERIODS = [
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
  { days: 365, label: "Last 12 months" },
];
export const DEFAULT_DAYS = 30;

/** The period in the address (?days=), or the usual one for anything else. */
export function periodFrom(value: string | null) {
  const days = Number(value);
  return PERIODS.some((period) => period.days === days) ? days : DEFAULT_DAYS;
}
export const periodLabel = (days: number) => PERIODS.find((period) => period.days === days)?.label ?? `Last ${days} days`;

/** "23 Nov – 23 Dec 2026", in Ghana's time (UTC). The first year shows only when it is another one. */
export function periodRange(days: number, now = new Date()) {
  const from = new Date(now.getTime() - days * 86_400_000), sameYear = from.getUTCFullYear() === now.getUTCFullYear();
  const say = (value: Date, year: boolean) => value.toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", ...(year && { year: "numeric" }) });
  return `${say(from, !sameYear)} – ${say(now, true)}`;
}

/** Percentage against the period before: 0 when both are empty, null when there was nothing before to compare with. */
export function changeOf(current: number, previous: number) {
  if (!previous) return current ? null : 0;
  return Math.round(((current - previous) / previous) * 100);
}

export type UrgentKey = "waiting" | "failed" | "stock" | "applications";
/**
 * What the Action Center strip counts, in its order. An item the operator may not see is left out, never shown as 0.
 * @param toRestock GreenFarm's own products that are low or out of stock; null when not allowed or not loaded yet.
 */
export function urgentItems(overview: PlatformOverview | undefined, toRestock: number | null): { key: UrgentKey; count: number }[] {
  const { delivery, sellers } = overview ?? {};
  return [
    ...(delivery ? [{ key: "waiting" as const, count: delivery.waiting }] : []),
    ...(toRestock === null ? [] : [{ key: "stock" as const, count: toRestock }]),
    ...(sellers ? [{ key: "applications" as const, count: sellers.pendingApplications }] : []),
    ...(delivery ? [{ key: "failed" as const, count: delivery.failedWaiting }] : []),
  ];
}

/** A trend line as SVG paths in a 100 × 30 box: the line, and the filled area under it. Shape only, so it starts at the lowest point. */
export function trendPaths(line: number[]) {
  const low = Math.min(...line), span = Math.max(...line) - low;
  const points = line.map((value, index) => [
    (index / (line.length - 1)) * 100,
    span ? 26 - ((value - low) / span) * 22 : 24,
  ] as const);
  const at = (value: number) => Number(value.toFixed(2));
  // Each step bends halfway between its two points, so the line is smooth and never overshoots a value.
  const path = points.map(([x, y], index) => {
    const before = points[index - 1];
    if (!before) return `M${at(x)} ${at(y)}`;
    const middle = at((before[0] + x) / 2);
    return `C${middle} ${at(before[1])} ${middle} ${at(y)} ${at(x)} ${at(y)}`;
  }).join("");
  return { line: path, area: `${path}L100 30L0 30Z` };
}
