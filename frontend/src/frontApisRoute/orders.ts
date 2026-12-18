/**
 * Customer and admin order requests. Phase 11: quotes come back per seller (groups), a checkout answers with its
 * receipt and every seller order (checkout), and a customer can open or cancel a whole checkout.
 */
import { apiRequest } from "./client";
import { toQuery, type Pagination } from "./products";
import type { Order, OrderStatus } from "../types";
import type { SellerSummary } from "../utils/sellerGroups";

export interface PricingConfig { currency: string; freeDeliveryOver: number; deliveryFee: number; taxRate: number }
export interface CartLine { productId: string; quantity: number }
export interface QuoteItem { product: string; name: string; image: string; unit: string; price: number; originalPrice: number; quantity: number; stock: number }
export interface QuoteProblem { productId: string; name?: string; reason: "unavailable" | "insufficient_stock"; available: number }
/** One seller's part of a quote: its own items, problems, delivery fee, tax and total. */
export interface QuoteGroup { seller: Pick<SellerSummary, "name" | "slug">; items: QuoteItem[]; problems: QuoteProblem[]; subtotal: number; deliveryFee: number; tax: number; total: number }
export interface Quote { items: QuoteItem[]; problems: QuoteProblem[]; subtotal: number; deliveryFee: number; tax: number; total: number; groups?: QuoteGroup[] }
/** A whole checkout as its customer sees it: the receipt's number and totals, and one order per seller. */
export interface Checkout { _id: string; number: string; currency: string; paymentMethod: "cash"; subtotal: number; deliveryFee: number; tax: number; total: number; createdAt: string; orders: Order[] }

// Customer orders.
export const ordersApi = {
  pricing: () => apiRequest<{ pricing: PricingConfig }>("/orders/pricing"),
  quote: (items: CartLine[]) => {
    const body = JSON.stringify({ items });
    return apiRequest<{ quote: Quote }>("/orders/quote", { method: "POST", body }, body);
  },
  // checkoutKey identifies this checkout attempt: sending it again (double click, retry) returns the same order.
  create: (input: { addressId: string; paymentMethod: "cash"; items: CartLine[]; deliveryInstructions?: string }, checkoutKey: string) =>
    apiRequest<{ order: Order; checkout: Checkout | null; message: string }>("/orders", { method: "POST", body: JSON.stringify(input), headers: { "Idempotency-Key": checkoutKey } }),
  // One checkout with every seller order in it, and cancelling every part that can still be cancelled.
  checkout: (id: string) => apiRequest<{ checkout: Checkout }>(`/orders/checkouts/${encodeURIComponent(id)}`),
  cancelCheckout: (id: string) => apiRequest<{ checkout: Checkout; message: string }>(`/orders/checkouts/${encodeURIComponent(id)}/cancel`, { method: "POST" }),
  mine: () => apiRequest<{ orders: Order[] }>("/orders"),
  get: (id: string) => apiRequest<{ order: Order }>(`/orders/${encodeURIComponent(id)}`),
  cancel: (id: string) => apiRequest<{ order: Order; message: string }>(`/orders/${encodeURIComponent(id)}/cancel`, { method: "POST" }),
  // The customer's own rider collects the order (or a different rider does); GreenFarm is told who is coming.
  choosePickup: (id: string, rider: { riderName: string; riderPhone: string }) =>
    apiRequest<{ order: Order; message: string }>(`/orders/${encodeURIComponent(id)}/pickup`, { method: "PUT", body: JSON.stringify(rider) }),
  // Back to delivery by a GreenFarm rider.
  cancelPickup: (id: string) => apiRequest<{ order: Order; message: string }>(`/orders/${encodeURIComponent(id)}/pickup`, { method: "DELETE" }),
};

export type OrderStage = "pending" | "processing" | "completed" | "cancelled";
export interface AdminOrderQuery { stage?: OrderStage | ""; q?: string; payment?: "paid" | "unpaid" | ""; page?: number; limit?: number }
export interface PeriodFigure { revenue: number; orders: number }
export interface OrderSummary {
  orders: number;
  byStatus: Record<OrderStatus, number>;
  stages: Record<OrderStage, number>;
  allTime: PeriodFigure;
  periods: Record<"today" | "yesterday" | "thisWeek" | "lastWeek" | "thisMonth" | "lastMonth", PeriodFigure>;
}
export type Granularity = "daily" | "weekly" | "monthly";
export interface RevenueBucketResponse { start: string; end: string; revenue: number; orders: number }
export interface ProductRevenue { product: string; name: string; image: string; unit: string; units: number; revenue: number; stock: number | null }

// Admin order management and reporting.
export const adminOrdersApi = {
  list: (query: AdminOrderQuery = {}) =>
    apiRequest<{ orders: Order[]; counts: Record<OrderStage | "all", number>; pagination: Pagination }>(`/admin/orders${toQuery(query)}`),
  get: (id: string) => apiRequest<{ order: Order }>(`/admin/orders/${encodeURIComponent(id)}`),
  setStatus: (id: string, status: OrderStatus) =>
    apiRequest<{ order: Order; message: string }>(`/admin/orders/${encodeURIComponent(id)}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
  // Assigns or reassigns the delivery; earlier attempts are kept on the order.
  assign: (id: string, partnerId: string, notes = "") =>
    apiRequest<{ order: Order; message: string }>(`/admin/orders/${encodeURIComponent(id)}/partner`, { method: "PATCH", body: JSON.stringify({ partnerId, notes }) }),
  // Tells the customer no rider is free yet; they can then wait or send their own rider.
  noRider: (id: string, note = "") =>
    apiRequest<{ order: Order; message: string }>(`/admin/orders/${encodeURIComponent(id)}/no-rider`, { method: "POST", body: JSON.stringify({ note }) }),
  // Hands the order to the customer's own rider, who gives the pickup code from the customer's order page.
  handOver: (id: string, code: string) =>
    apiRequest<{ order: Order; message: string }>(`/admin/orders/${encodeURIComponent(id)}/handover`, { method: "POST", body: JSON.stringify({ code }) }),
  summary: () => apiRequest<{ summary: OrderSummary }>("/admin/orders/summary"),
  revenue: (granularity: Granularity) => apiRequest<{ buckets: RevenueBucketResponse[] }>(`/admin/orders/revenue${toQuery({ granularity })}`),
  productRevenue: () => apiRequest<{ products: ProductRevenue[] }>("/admin/orders/products"),
  all: async (query: Omit<AdminOrderQuery, "page" | "limit"> = {}) => {
    const orders: Order[] = [];
    for (let page = 1; ; page++) {
      const result = await adminOrdersApi.list({ ...query, page, limit: 50 });
      orders.push(...result.orders);
      if (page >= result.pagination.totalPages) return orders;
    }
  },
};
