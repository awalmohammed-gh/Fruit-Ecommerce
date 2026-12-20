/**
 * Order helpers for the admin dashboard: status lists that mirror the API's rules for which buttons to show, the
 * stage grouping used by the order tabs, and chart labels for the revenue buckets.
 * Module: admin orders (pure helpers, no React, no requests; reused by the order pages and dashboard).
 * Phase 12: the statuses staff may pick for an order come from the server (order.statusOptions), so no copy of the
 * status rules lives here. These lists only decide what to show; the server checks every change.
 * Pre-orders: "Pre-ordered" is a stage of its own, before an order can be confirmed, packed or given a rider.
 */
import type { OrderStatus } from "../../../types";
import type { Granularity, OrderStage, RevenueBucketResponse } from "../../../frontApisRoute/orders";

export type { Granularity, OrderStage };
export const ORDER_STATUSES: OrderStatus[] = ["Pre-ordered", "Order Placed", "Confirmed", "Packed", "Assigned", "Out for Delivery", "Delivered", "Cancelled"];
// The statuses staff may choose come from the server with each order (statusOptions, Phase 12).
// Same rule as the API: a partner can be assigned once the order is confirmed.
export const READY_FOR_DELIVERY: OrderStatus[] = ["Confirmed", "Packed", "Assigned", "Out for Delivery"];
// Same rules as the API: before any GreenFarm rider has the order, management can tell the customer none is free yet;
// the customer's own rider can collect once the order is confirmed.
export const BEFORE_RIDER: OrderStatus[] = ["Order Placed", "Confirmed", "Packed"];
export const READY_FOR_COLLECTION: OrderStatus[] = ["Confirmed", "Packed"];
export const STAGE_LABEL: Record<OrderStage, string> = { preorders: "Pre-ordered", pending: "Pending", processing: "Processing", completed: "Completed", cancelled: "Cancelled" };

// Same grouping the API uses for its stage filter and counts.
export function orderStage(status: string): OrderStage {
  if (status === "Delivered" || status === "Collected") return "completed";
  if (status === "Cancelled") return "cancelled";
  if (status === "Pre-ordered") return "preorders";
  if (status === "Order Placed" || status === "Confirmed") return "pending";
  return "processing";
}

export interface RevenueBucket { label: string; detail: string; start: Date; end: Date; value: number }
const short = (value: Date, options: Intl.DateTimeFormatOptions) => value.toLocaleDateString("en-GB", { timeZone: "UTC", ...options });

/** Adds chart labels to the server's revenue buckets. Periods are calendar days/weeks/months in UTC (Ghana time). */
export function labelBuckets(buckets: RevenueBucketResponse[], granularity: Granularity): RevenueBucket[] {
  return buckets.map((bucket) => {
    const start = new Date(bucket.start);
    const label = granularity === "monthly" ? short(start, { month: "short" }) : short(start, { day: "numeric", month: "short" });
    const detail = granularity === "daily" ? short(start, { weekday: "long", day: "numeric", month: "long" })
      : granularity === "weekly" ? `Week of ${short(start, { day: "numeric", month: "long" })}`
      : short(start, { month: "long", year: "numeric" });
    return { label, detail, start, end: new Date(bucket.end), value: bucket.revenue };
  });
}
