/**
 * The rules of the admin Orders page: its filters in the address, what each card and delivery cell says, which orders of
 * a selection can take a step, and the page numbers to show. Module: pages/admin/lib. Pure functions, no requests.
 * Used by pages/admin/AdminOrders.tsx and pages/admin/orders. Tests: frontend/tests/order-page.test.ts.
 */
import type { AdminOrderQuery, DeliveryFilter, OrdersOverview, OrderTab } from "../../../frontApisRoute/orders";
import type { Order, OrderStatus } from "../../../types";
import { shortExpected } from "../../../utils/preorders.ts";
import { changeOf } from "./dashboard.ts";
import { READY_FOR_DELIVERY } from "./orders.ts";

/** GreenFarm's own store (backend config/vendorOwnership.ts GREENFARM_VENDOR_ID). */
export const GREENFARM_VENDOR_ID = "000000000000000000000001";

export const TABS: { value: OrderTab | ""; label: string }[] = [
  { value: "", label: "All Orders" }, { value: "pending", label: "Pending" }, { value: "processing", label: "Processing" },
  { value: "out", label: "Out for Delivery" }, { value: "completed", label: "Completed" }, { value: "cancelled", label: "Cancelled" },
  { value: "preorders", label: "Pre-orders" },
];
export const PAYMENTS = [{ value: "", label: "All" }, { value: "paid", label: "Paid" }, { value: "unpaid", label: "Unpaid" }];
export const DELIVERIES: { value: DeliveryFilter | ""; label: string }[] = [
  { value: "", label: "All" }, { value: "unassigned", label: "Needs a rider" }, { value: "assigned", label: "Rider assigned" },
  { value: "out", label: "With a rider" }, { value: "delivered", label: "Delivered" }, { value: "own-rider", label: "Customer's rider" },
];
export const DATES = [
  { value: "", label: "All time" }, { value: "7", label: "Last 7 days" }, { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" }, { value: "365", label: "Last 12 months" },
];
export const PAGE_SIZES = [10, 20, 50, 100];

const oneOf = <T extends string>(value: string | null, options: { value: T }[]) => options.find((option) => option.value === value)?.value ?? ("" as T);

/**
 * The page's filters, read from the address, so a filtered list can be linked to and survives a refresh. A value nobody
 * offers is ignored. ?store=greenfarm is the older name for GreenFarm's own orders (the sidebar's badge uses it).
 */
export function filtersFrom(params: URLSearchParams, pageSize: number) {
  const vendor = params.get("store") === "greenfarm" ? GREENFARM_VENDOR_ID : params.get("vendor") ?? "";
  const rows = Number(params.get("rows"));
  return {
    stage: params.get("stage") === "unconfirmed" ? "unconfirmed" as const : oneOf(params.get("stage"), TABS),
    q: params.get("q") ?? "",
    payment: oneOf(params.get("payment"), PAYMENTS) as "paid" | "unpaid" | "",
    delivery: oneOf(params.get("delivery"), DELIVERIES),
    days: oneOf(params.get("days"), DATES),
    vendor: /^[0-9a-f]{24}$/.test(vendor) ? vendor : "",
    page: Math.max(1, Math.floor(Number(params.get("page"))) || 1),
    limit: PAGE_SIZES.includes(rows) ? rows : pageSize,
  } satisfies AdminOrderQuery;
}

export type CardTone = "all" | "pending" | "processing" | "out" | "completed" | "cancelled";
export interface OrderCard { tone: CardTone; label: string; stage: OrderTab | ""; value: number; line: number[]; note: string; /** Percentage against the seven days before; null when there is nothing to compare. */ change?: number | null }

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** The six cards. Each line is the number of orders placed per day for two weeks, by the stage they are in now. */
export function orderCards({ byStatus, lines }: OrdersOverview): OrderCard[] {
  const count = (...statuses: OrderStatus[]) => sum(statuses.map((status) => byStatus[status]));
  const all = sum(Object.values(byStatus)), week = sum(lines.all.slice(7)), before = sum(lines.all.slice(0, 7));
  const share = (value: number) => `${all ? Math.round((value / all) * 100) : 0}% of all orders`;
  const change = changeOf(week, before);
  return [
    { tone: "all", label: "Total Orders", stage: "", value: all, line: lines.all, change, note: change === null ? `${week} new in 7 days` : week || before ? "vs week before" : "none in the last 14 days" },
    { tone: "pending", label: "Pending", stage: "pending", value: count("Order Placed", "Confirmed"), line: lines.pending, note: `${count("Order Placed")} to confirm, ${count("Confirmed")} to pack` },
    { tone: "processing", label: "Processing", stage: "processing", value: count("Packed", "Assigned"), line: lines.processing, note: `${count("Packed")} packed, ${count("Assigned")} assigned` },
    { tone: "out", label: "Out for Delivery", stage: "out", value: count("Out for Delivery"), line: lines.out, note: "On the way now" },
    { tone: "completed", label: "Completed", stage: "completed", value: count("Delivered"), line: lines.completed, note: share(count("Delivered")) },
    { tone: "cancelled", label: "Cancelled", stage: "cancelled", value: count("Cancelled"), line: lines.cancelled, note: share(count("Cancelled")) },
  ];
}

export type DeliveryLook = "none" | "waiting" | "packing" | "assigned" | "moving" | "done" | "problem";
/** What the Delivery column says: a short state, and under it who has the order or when it arrived. */
export function deliveryText(order: Pick<Order, "status" | "fulfilment" | "pickup" | "deliveryPartner" | "deliveryStatus" | "riderNotice" | "preorder" | "statusHistory">, when: (date: string) => string): { look: DeliveryLook; title: string; detail: string } {
  const { status, deliveryPartner: rider } = order;
  const finished = [...order.statusHistory].reverse().find((entry) => entry.status === "Delivered")?.timestamp;
  if (status === "Cancelled") return { look: "none", title: "", detail: "" };
  if (order.fulfilment === "pickup") return status === "Delivered"
    ? { look: "done", title: "Collected", detail: finished ? when(finished) : order.pickup?.riderName ?? "" }
    : { look: "assigned", title: "Customer's rider", detail: order.pickup?.riderName ?? "" };
  if (status === "Delivered") return { look: "done", title: "Delivered", detail: finished ? when(finished) : "" };
  if (status === "Out for Delivery") return { look: "moving", title: "With rider", detail: rider?.fullName ?? "" };
  if (rider) return { look: "assigned", title: "Assigned", detail: rider.fullName };
  if (status === "Pre-ordered") return { look: "none", title: "", detail: order.preorder ? `Expected ${shortExpected(order.preorder)}` : "Waiting for goods" };
  if (order.deliveryStatus === "Failed Delivery" || order.deliveryStatus === "Declined")
    return { look: "problem", title: order.deliveryStatus === "Declined" ? "Rider declined" : "Delivery failed", detail: "Needs another rider" };
  if (status === "Order Placed") return { look: "waiting", title: "Not assigned", detail: "Confirm it first" };
  return { look: status === "Packed" ? "waiting" : "packing", title: status === "Packed" ? "Needs a rider" : "Preparing", detail: order.riderNotice ? "Customer told: no rider yet" : "" };
}

/** Whether Delivery can give this order to a rider now (the server checks again). */
export const canGetRider = (order: Pick<Order, "status" | "fulfilment">) => order.fulfilment !== "pickup" && READY_FOR_DELIVERY.includes(order.status);

/** The steps staff can take with orders, from the server's own list for each one (statusOptions). */
export const STEPS = [
  { status: "Confirmed", one: "Confirm order", many: "Confirm", done: "confirmed" },
  { status: "Packed", one: "Mark as packed", many: "Mark as packed", done: "marked as packed" },
  { status: "Cancelled", one: "Cancel order", many: "Cancel", done: "cancelled" },
] as const satisfies { status: OrderStatus; one: string; many: string; done: string }[];
export type OrderStep = (typeof STEPS)[number];
export const canTake = (order: Pick<Order, "status" | "statusOptions">, status: OrderStatus) => order.status !== status && !!order.statusOptions?.includes(status);

/** Cuts a list into pieces of at most `size`. */
export const inPieces = <T>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, index) => list.slice(index * size, (index + 1) * size));

/** The page numbers to show: the first, the last and those around the open one; null stands for a gap. */
export function pagesShown(page: number, total: number): (number | null)[] {
  const near = Array.from({ length: total }, (_, index) => index + 1).filter((number) => number === 1 || number === total || Math.abs(number - page) <= 1);
  return near.flatMap((number, index) => {
    const gap = number - (near[index - 1] ?? 0);
    // A gap of one page shows that page: "…" would take as much room.
    return gap === 2 ? [number - 1, number] : gap > 2 ? [null, number] : [number];
  });
}
