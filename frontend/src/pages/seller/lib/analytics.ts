/**
 * Seller analytics helpers (Phase 9): groups the server's day-by-day sales into the chart's bars.
 *
 * Module: pages/seller. Pure functions with type-only imports, so tests/seller-navigation.test.ts can run them under
 * Node. Used by: SellerAnalytics, which adds the chart labels with the admin labelBuckets.
 *
 * Security: display only; the figures come from GET /api/vendors/:slug/analytics, scoped by the server.
 */
import type { SellerAnalytics, SellerAnalyticsDays } from "../../../frontApisRoute/vendors";
import type { RevenueBucketResponse } from "../../../frontApisRoute/orders";

const DAY = 86_400_000;

/**
 * The chart's bars: one per day, or one per week of up to 7 days (oldest first) for the 90-day view, which would
 * otherwise draw 90 thin bars. Days are UTC dates, which is Ghana time.
 * @param daily the server's series, one entry per day, oldest first
 * @param days the period length; 90 groups by week
 * @returns buckets with start/end (ISO), revenue (gross sales, rounded to pesewas) and orders
 */
export function salesBuckets(daily: SellerAnalytics["daily"], days: SellerAnalyticsDays): RevenueBucketResponse[] {
  const size = days === 90 ? 7 : 1;
  const buckets: RevenueBucketResponse[] = [];
  for (let index = 0; index < daily.length; index += size) {
    const group = daily.slice(index, index + size);
    const start = new Date(`${group[0].date}T00:00:00Z`);
    buckets.push({
      start: start.toISOString(),
      end: new Date(start.getTime() + group.length * DAY).toISOString(),
      revenue: Math.round(group.reduce((sum, day) => sum + day.sales, 0) * 100) / 100,
      orders: group.reduce((sum, day) => sum + day.orders, 0),
    });
  }
  return buckets;
}
