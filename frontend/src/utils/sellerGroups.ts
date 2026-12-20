/**
 * Seller grouping for the multi-vendor cart, checkout and order pages (Phase 11).
 *
 * Module: cart and checkout (pure helpers, no React, no requests; reusable). The server decides which seller each
 * product belongs to and prices every seller's part; these helpers only arrange what it sent for display:
 * - groupCartItems: cart lines under their sellers, in the server's order, with the server's per-seller totals. Goods
 *   in stock and pre-orders from one seller are two groups: they are two orders with their own checkout.
 * - groupOrders: a customer's orders under the checkout they were placed in (parentOrderId).
 * - sellerName, isGreenFarmOrder, checkoutNumber: labels for seller orders and checkouts.
 * - checkoutStartPath: where /checkout without a seller goes (vendor checkout is one seller at a time).
 * - receiptSummary: the label and colour for a receipt's overall status, which the server works out (Phase 12).
 * Security: display only. Totals shown here come from the server; nothing computed here is sent back as a price.
 */
import { GREENFARM_SLUG } from "./orderLimits.ts";
import { checkoutPath, type SaleMode } from "./preorders.ts";
import type { Checkout } from "../frontApisRoute/orders.ts";

export interface SellerSummary { name: string; slug: string; verified?: boolean }
export interface SellerTotals { subtotal: number; deliveryFee: number; tax: number; total: number }
/** One seller's part of the cart, as GET /api/cart sends it. Without a mode (an older answer) it is all bought now. */
export interface CartGroup extends SellerTotals { seller: SellerSummary; mode?: SaleMode; productIds: string[] }

/** The GreenFarm store, for lines and orders that carry no seller details (saved before Phase 11). */
export const GREENFARM: SellerSummary = { name: "GreenFarm", slug: GREENFARM_SLUG };

/**
 * Cart lines grouped by seller. With the server's groups, they set the order and the totals; a line they don't
 * cover (a stale screen) still shows, under its product's seller, with no totals until the cart is reloaded.
 */
export function groupCartItems<T extends { product: { _id: string; seller?: SellerSummary }; mode?: SaleMode }>(items: T[], groups: CartGroup[] = []) {
  // A product can be on several lines: one for each selling option chosen.
  const byId = new Map<string, T[]>();
  for (const item of items) byId.set(item.product._id, [...(byId.get(item.product._id) ?? []), item]);
  // By line, not product: one size may be bought now while another is pre-ordered.
  const placed = new Set<T>();
  const modeOf = (item: T) => item.mode ?? "now";
  const result: { seller: SellerSummary; mode: SaleMode; items: T[]; totals: SellerTotals | null }[] = [];
  for (const group of groups) {
    const mode = group.mode ?? "now";
    const lines = [...new Set(group.productIds)].flatMap((id) => byId.get(id) ?? []).filter((item) => modeOf(item) === mode);
    if (!lines.length) continue;
    lines.forEach((item) => placed.add(item));
    const { seller, subtotal, deliveryFee, tax, total } = group;
    result.push({ seller, mode, items: lines, totals: { subtotal, deliveryFee, tax, total } });
  }
  for (const item of items) {
    if (placed.has(item)) continue;
    const seller = item.product.seller ?? GREENFARM;
    const existing = result.find((group) => group.seller.slug === seller.slug && group.mode === modeOf(item) && group.totals === null);
    if (existing) existing.items.push(item);
    else result.push({ seller, mode: modeOf(item), items: [item], totals: null });
  }
  return result;
}

interface SellerOrder { _id: string; parentOrderId?: string | null; vendorSnapshot?: { name: string; slug: string } | null }

/** Who sold an order. Orders placed before Phase 11 have no seller details and are GreenFarm's. */
export const sellerName = (order: Pick<SellerOrder, "vendorSnapshot">) => order.vendorSnapshot?.name ?? GREENFARM.name;
/** Whether GreenFarm sold the order itself (the only orders a customer's own rider may collect). */
export const isGreenFarmOrder = (order: Pick<SellerOrder, "vendorSnapshot">) => !order.vendorSnapshot || order.vendorSnapshot.slug === GREENFARM_SLUG;
/**
 * Where /checkout without a seller goes: the seller an older ?seller= link names, the basket's only seller, or the
 * basket, where each seller has its own Checkout button (also when the basket is empty).
 */
export function checkoutStartPath(groups: { seller: { slug: string }; mode?: SaleMode }[], named: string | null) {
  if (named) return checkoutPath(named);
  return groups.length === 1 ? checkoutPath(groups[0]!.seller.slug, groups[0]!.mode) : "/cart";
}

/** The short reference for a whole checkout, made the same way the server makes it. */
export const checkoutNumber = (id: string) => id.slice(-8).toUpperCase();

/**
 * Orders grouped by the checkout they were placed in, keeping the list's order (the first order of each checkout
 * decides where it appears). Orders placed before Phase 11 have no checkout and stand alone.
 */
export function groupOrders<T extends SellerOrder>(orders: T[]) {
  const groups: { checkoutId: string | null; orders: T[] }[] = [];
  const byCheckout = new Map<string, { checkoutId: string | null; orders: T[] }>();
  for (const order of orders) {
    const id = order.parentOrderId ?? null;
    const existing = id ? byCheckout.get(id) : undefined;
    if (existing) { existing.orders.push(order); continue; }
    const group = { checkoutId: id, orders: [order] };
    if (id) byCheckout.set(id, group);
    groups.push(group);
  }
  return groups;
}

const RECEIPT_STYLE: Record<Checkout["status"], { label: string; className: string }> = {
  in_progress: { label: "In progress", className: "bg-indigo-100 text-indigo-700" },
  completed: { label: "Completed", className: "bg-green-100 text-green-700" },
  partly_completed: { label: "Partly completed", className: "bg-amber-100 text-amber-800" },
  cancelled: { label: "Cancelled", className: "bg-red-100 text-red-700" },
};

/**
 * How a receipt's overall status reads (Phase 12): the server's status as a label and badge colour, and its progress
 * as a sentence, e.g. "1 of 2 delivered · 1 cancelled". Display only; the server works the status out.
 */
export function receiptSummary(checkout: Pick<Checkout, "status" | "progress">) {
  const { total, delivered, cancelled } = checkout.progress;
  const parts = [`${delivered} of ${total} delivered`, ...(cancelled ? [`${cancelled} cancelled`] : [])];
  return { ...RECEIPT_STYLE[checkout.status], progress: parts.join(" · ") };
}
