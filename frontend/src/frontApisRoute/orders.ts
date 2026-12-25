/**
 * Customer and admin order requests. Phase 11: the public cart quote comes back per seller (groups), and a customer
 * can open or cancel a receipt from the earlier combined checkout (checkout, cancelCheckout).
 * Vendor checkout: orders are placed one seller at a time through frontApisRoute/checkout.ts.
 * Phase 16: My Orders comes a page at a time (mine), with the tab counts and totals worked out by the server.
 */
import { apiRequest } from "./client";
import { toQuery, type Pagination } from "./products";
import type { Order, OrderAddress, OrderStatus } from "../types";
import type { SellerQuote } from "./checkout";
import type { SellerSummary } from "../utils/sellerGroups";
import type { DoorPayment } from "../utils/doorPayment";

/** feeEnabled false: every delivery is free. freeDeliveryEnabled false: no order size makes delivery free. */
export interface PricingConfig { currency: string; freeDeliveryOver: number; deliveryFee: number; taxRate: number; feeEnabled?: boolean; freeDeliveryEnabled?: boolean; /** How a fee is worked out: the same everywhere, by route, or by distance. */ method?: "fixed" | "zone" | "distance" }
export interface CartLine { productId: string; variantId?: string; quantity: number }
export interface QuoteItem { product: string; variant?: string; name: string; image: string; unit: string; price: number; originalPrice: number; quantity: number; stock: number }
/** The last three reasons are about pre-orders: closed, no places left, or more than one customer may take. */
export interface QuoteProblem { productId: string; variantId?: string; name?: string; reason: "unavailable" | "insufficient_stock" | "preorder_closed" | "preorder_full" | "customer_limit"; available: number }
/** One seller's part of a quote: its own items, problems, delivery fee, tax and total. */
export interface QuoteGroup { seller: Pick<SellerSummary, "name" | "slug">; items: QuoteItem[]; problems: QuoteProblem[]; subtotal: number; deliveryFee: number; tax: number; total: number }
export interface Quote { items: QuoteItem[]; problems: QuoteProblem[]; subtotal: number; deliveryFee: number; tax: number; total: number; groups?: QuoteGroup[] }
/** A receipt from the earlier combined checkout as its customer sees it: its number and totals, and one order per seller. */
/**
 * A receipt from the earlier combined checkout. Phase 12: status, paymentStatus and progress are worked out by the
 * server from the seller orders it holds.
 */
export interface Checkout {
  _id: string; number: string; currency: string; paymentMethod: "cash"; subtotal: number; deliveryFee: number; tax: number; total: number;
  createdAt: string; orders: Order[];
  status: ReceiptStatus; paymentStatus: "unpaid" | "partly_paid" | "paid" | "void";
  progress: { total: number; delivered: number; cancelled: number; open: number };
  /**
   * One checkout for several sellers (since 2026-12-22): "now" for goods in stock, "preorder" for pre-ordered goods
   * placed in the same checkout, on a receipt of their own linked to the other one (`linked`).
   */
  kind?: "now" | "preorder";
  linked?: string | null;
  /** How the orders travel: the parts one rider brings together (`together`), or an order on its own. */
  deliveries?: CheckoutDelivery[];
}
/** One delivery of a receipt: its orders, their sellers, the total of those not cancelled and what is still to pay. */
export interface CheckoutDelivery { together: boolean; orders: string[]; sellers: string[]; total: number; due: number }
/** A receipt with the in-stock and pre-order receipts of the same checkout (either may be null). */
export interface CheckoutAnswer { checkout: Checkout; now?: Checkout | null; preorder?: Checkout | null }
export type ReceiptStatus = "in_progress" | "completed" | "partly_completed" | "cancelled";
/** My Orders tabs the server can page through ("all" is no status). */
export type MyOrdersTab = "preorders" | "processing" | "out" | "delivered" | "cancelled";
/** Every order of the customer, counted by the server: how many, per status, and what they spent (cancelled, and pre-orders still waiting, left out). */
export interface MyOrdersSummary { orders: number; byStatus: Partial<Record<OrderStatus, number>>; spent: number }
/** One page of My Orders, newest first. next asks for the following (older) page; the first page also has the summary. */
export interface MyOrdersPage { orders: Order[]; next: string | null; summary?: MyOrdersSummary }

/** A mobile money payment on the order page: none open, still open, paid, or closed in one of these ways. */
export type MomoState = "none" | "pending" | "paid" | "failed" | "cancelled" | "paid-twice" | "problem";

// Customer orders.
export const ordersApi = {
  pricing: () => apiRequest<{ pricing: PricingConfig; payments?: { mobileMoney: boolean } }>("/orders/pricing"),
  quote: (items: CartLine[]) => {
    const body = JSON.stringify({ items });
    return apiRequest<{ quote: Quote }>("/orders/quote", { method: "POST", body }, body);
  },
  // A receipt from the earlier combined checkout with every seller order in it, and cancelling every part that can still be cancelled.
  checkout: (id: string) => apiRequest<CheckoutAnswer>(`/orders/checkouts/${encodeURIComponent(id)}`),
  cancelCheckout: (id: string) => apiRequest<{ checkout: Checkout; message: string }>(`/orders/checkouts/${encodeURIComponent(id)}/cancel`, { method: "POST" }),
  // A page of the customer's orders (20), optionally one tab; before is the previous page's next.
  mine: (params: { status?: MyOrdersTab; before?: string } = {}) => apiRequest<MyOrdersPage>(`/orders${toQuery(params)}`),
  get: (id: string) => apiRequest<{ order: Order }>(`/orders/${encodeURIComponent(id)}`),
  cancel: (id: string) => apiRequest<{ order: Order; message: string }>(`/orders/${encodeURIComponent(id)}/cancel`, { method: "POST" }),
  // Customers pay at the door: this only asks whether the mobile money request the rider sent has been approved.
  momoCheck: (id: string) => apiRequest<{ state: MomoState; message: string }>(`/orders/${encodeURIComponent(id)}/momo/check`, { method: "POST" }),
  // The customer's own rider collects the order (or a different rider does); GreenFarm is told who is coming.
  choosePickup: (id: string, rider: { riderName: string; riderPhone: string }) =>
    apiRequest<{ order: Order; message: string }>(`/orders/${encodeURIComponent(id)}/pickup`, { method: "PUT", body: JSON.stringify(rider) }),
  // Back to delivery by a GreenFarm rider.
  cancelPickup: (id: string) => apiRequest<{ order: Order; message: string }>(`/orders/${encodeURIComponent(id)}/pickup`, { method: "DELETE" }),
};

export type OrderStage = "preorders" | "pending" | "processing" | "completed" | "cancelled";
/** The admin Orders page's tabs: orders on the road have their own, and "unconfirmed" is the part of Pending nobody has confirmed. */
export type OrderTab = OrderStage | "out" | "unconfirmed";
/** Where an order's delivery stands, for the filter ("own-rider": the customer's own rider collects it). */
export type DeliveryFilter = "unassigned" | "assigned" | "out" | "delivered" | "own-rider";
// Phase 14: vendor narrows the list to one seller's orders. days: placed in the last 7, 30, 90 or 365.
export interface AdminOrderQuery {
  stage?: OrderTab | ""; q?: string; payment?: "paid" | "unpaid" | ""; delivery?: DeliveryFilter | ""; days?: string; page?: number; limit?: number; vendor?: string;
}
/** The figures above the Orders list (backend/services/orderList.ts). Lines have one point a day for 14 days. */
export interface OrdersOverview {
  byStatus: Record<OrderStatus, number>;
  lines: Record<OrderTab | "all", number[]>;
  unconfirmed: { count: number; oldest: { _id: string; number: string; createdAt: string } | null; cancelledAfterHours: number };
  sellers: { _id: string; name: string }[];
}
/** A customer's account as staff see it when they order for them. */
export interface PhoneCustomer { _id: string; fullName: string; email: string; phone: string; addresses: (OrderAddress & { _id: string; isDefault: boolean })[] }
export interface NewOrder {
  customer: string; seller: string; items: CartLine[]; addressId?: string; address?: OrderAddress; deliveryInstructions: string;
  /** The total shown; the server compares it and never charges it. */
  expectedTotal: number;
}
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
/** One row per product and selling option. */
export interface ProductRevenue { product: string; variant?: string | null; name: string; image: string; unit: string; units: number; revenue: number; stock: number | null }

// Admin order management and reporting.
export const adminOrdersApi = {
  list: (query: AdminOrderQuery = {}) =>
    apiRequest<{ orders: Order[]; counts: Record<OrderTab | "all", number>; pagination: Pagination }>(`/admin/orders${toQuery(query)}`),
  overview: () => apiRequest<{ overview: OrdersOverview }>("/admin/orders/overview"),
  // The same change for several orders (at most 20 a request); each keeps its own rules, so some can be refused.
  setStatuses: (ids: string[], status: OrderStatus) =>
    apiRequest<{ changed: string[]; refused: { id: string; reason: string }[] }>("/admin/orders/status", { method: "PATCH", body: JSON.stringify({ ids, status }) }),
  // An order for a customer who phones: their account by its whole email or phone number, the server's prices, the order.
  findCustomer: (contact: string) => apiRequest<{ customers: PhoneCustomer[] }>(`/admin/orders/new/customer${toQuery({ contact })}`),
  quoteNew: (seller: string, items: CartLine[], region: string, city: string) =>
    apiRequest<{ quote: SellerQuote }>("/admin/orders/new/quote", { method: "POST", body: JSON.stringify({ seller, items, region, city }) }),
  // key identifies this order: sending it again (a double click, a retry) returns the same one.
  placeNew: (order: NewOrder, key: string) =>
    apiRequest<{ order: Order; message: string }>("/admin/orders", { method: "POST", body: JSON.stringify(order), headers: { "Idempotency-Key": key } }),
  get: (id: string) => apiRequest<{ order: Order }>(`/admin/orders/${encodeURIComponent(id)}`),
  setStatus: (id: string, status: OrderStatus) =>
    apiRequest<{ order: Order; message: string }>(`/admin/orders/${encodeURIComponent(id)}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
  // Assigns or reassigns the delivery; earlier attempts are kept on the order. cashLimitReason: why a rider at the cash
  // limit gets it anyway (the server refuses them without one).
  assign: (id: string, partnerId: string, notes = "", cashLimitReason = "") =>
    apiRequest<{ order: Order; message: string }>(`/admin/orders/${encodeURIComponent(id)}/partner`, { method: "PATCH", body: JSON.stringify({ partnerId, notes, cashLimitReason }) }),
  // Tells the customer no rider is free yet; they can then wait or send their own rider.
  noRider: (id: string, note = "") =>
    apiRequest<{ order: Order; message: string }>(`/admin/orders/${encodeURIComponent(id)}/no-rider`, { method: "POST", body: JSON.stringify({ note }) }),
  // Hands the order to the customer's own rider, who gives the pickup code from the customer's order page.
  handOver: (id: string, code: string) =>
    apiRequest<{ order: Order; message: string }>(`/admin/orders/${encodeURIComponent(id)}/handover`, { method: "POST", body: JSON.stringify({ code }) }),
  // Finishes a delivery when the customer can't give the rider their code; staff phone them first. Needs delivery:write.
  // No payment: only for an order already paid by mobile money through Paystack.
  complete: (id: string, body: { reason: string; itemsChecked: true; payment?: DoorPayment }) =>
    apiRequest<{ order: Order; message: string }>(`/admin/orders/${encodeURIComponent(id)}/complete`, { method: "POST", body: JSON.stringify(body) }),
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
