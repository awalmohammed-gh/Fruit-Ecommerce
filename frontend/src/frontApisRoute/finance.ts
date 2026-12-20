/**
 * GreenFarm's money for platform staff (/api/admin/finance). Module: admin API.
 * Looking needs finance:read; paying sellers and refunds need finance:write; the settings and percentages are the Super
 * Admin's alone. The server checks all of it again, works out every amount and records who did what.
 * Used by the pages under pages/admin/finance.
 */
import { apiRequest } from "./client";
import { toQuery, type Pagination } from "./products";

export interface FinanceRules { taxEnabled: boolean; taxRate: number; riderShare: number; commissionStartsAt: string | null; payoutsOpen: boolean; holdDays: number }
export interface FinanceSettings extends FinanceRules {
  commissionOn: boolean; noticeDays: number; /** The first day ("YYYY-MM-DD") that still gives sellers their notice. */ earliestStart: string; updatedBy: string | null; updatedAt: string | null;
  /** Recent changes, newest first. */
  history: (FinanceRules & { by: string; at: string })[];
}
export interface FinanceOverview {
  days: number; orders: number; collected: number; sellerGoods: number;
  ownGoods: { sold: number; refunded: number }; commission: { taken: number; returned: number };
  delivery: { fees: number; riders: number; refunded: number }; tax: { on: boolean; collected: number; refunded: number };
  income: number; refunds: { count: number; total: number }; paidToSellers: { amount: number; count: number };
  now: { cashWithRiders: number; mobileMoneyToCheck: { amount: number; count: number }; shortages: number;
    sellers: { waiting: number; holding: number; ready: number; corrections: number; late: number; sending: number; total: number } };
  payoutsOpen: boolean; commissionStartsAt: string | null; commissionOn: boolean;
}

interface Rule { rate: number | null; sizes: { variant: string; rate: number }[] }
interface Change { updatedBy: string | null; updatedAt: string | null; history: (Rule & { from?: string; by: string; at: string })[] }
/** `next`: an increase sellers were told about, with the day it starts. */
export interface Rate extends Change { rate: number | null; next: (Rule & { from: string }) | null }
export interface CategoryRate extends Rate { name: string; slug: string; isActive: boolean }
export interface Rates { normal: Rate; categories: CategoryRate[]; max: number; startsAt: string | null; on: boolean; /** The day an increase saved now would start; null when it needs no notice. */ raisesFrom: string | null }
export type RateSource = "size" | "product" | "category" | "normal" | "none";
export interface ProductRate extends Rate {
  _id: string; name: string; image: string; category: string; seller: string;
  sizes: { _id: string; label: string; price: number; own: number | null; now: { rate: number; from: RateSource } }[];
}

interface Part { orders: number; amount: number }
/** payBy: the last moment the agreement allows for sending what is ready. */
export interface SellerBalance { waiting: Part; holding: Part; ready: Part; corrections: number; available: number; payBy: string | null; late: boolean }
export interface AgreementProgress { sellers: number; accepted: number; /** At most 50 that haven't accepted. */ waiting: { _id: string; name: string }[] }
export interface SellerRow { _id: string; name: string; slug: string; status: string; balance: SellerBalance; sending: number; hasDetails: boolean }
export interface Payout {
  _id: string; amount: number; status: "sending" | "paid" | "cancelled"; to: { method: string; provider: string; number: string; name: string; branch?: string };
  orders: { order: string; number: string; sales: number; commission: number; amount: number }[]; corrections: { note: string; amount: number }[];
  reference: string; cancelReason: string; startedBy: string; createdAt: string; finishedBy: string | null; finishedAt: string | null;
  seller?: { _id: string; name: string } | null;
}
export interface UnpaidOrder { _id: string; number: string; paidAt: string; subtotal: number; part: number; net: number; state: "waiting" | "holding" | "ready" }
export interface SellerMoney {
  seller: { _id: string; name: string; slug: string; status: string }; balance: SellerBalance; payoutsOpen: boolean; holdDays: number;
  next: { orders: UnpaidOrder[]; corrections: { _id: string; kind: string; amount: number; note: string; createdAt: string; by: string }[]; amount: number; more: boolean };
  later: UnpaidOrder[];
  details: { method: string; provider: string; number: string; name: string; branch: string; changedAt: string; changedRecently: boolean } | null;
  payouts: Payout[];
}

export interface RefundLine { line: number; name: string; unit: string; price: number; quantity: number; left: number }
export interface RefundableOrder {
  order: { _id: string; number: string; customer: string; paidAt: string | null; total: number; seller: string | null; tax: number; deliveryFee: number; deliveryRefunded: boolean; refunded: number; method: "cash" | "mobile-money" };
  lines: RefundLine[]; past: { _id: string; total: number; reason: string; createdAt: string; by: string }[]; problem: string | null;
}
export interface RefundChoice { order: string; items: { line: number; quantity: number }[]; deliveryFee: boolean; paidBy: "seller" | "greenfarm" }
export interface RefundSums { goods: number; tax: number; deliveryFee: number; total: number; commission: number }
export interface Refund extends RefundSums {
  _id: string; number: string; items: { name: string; quantity: number }[]; paidBy: "seller" | "greenfarm"; method: "cash" | "mobile-money"; reference?: string; reason: string; by: string; createdAt: string;
}

const send = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
const id = encodeURIComponent;
const base = "/admin/finance";

export const financeApi = {
  overview: (days: number) => apiRequest<FinanceOverview>(`${base}/overview${toQuery({ days })}`),
  settings: () => apiRequest<{ settings: FinanceSettings }>(`${base}/settings`),
  saveSettings: (input: FinanceRules) => apiRequest<{ message: string; settings: FinanceSettings }>(`${base}/settings`, send("PUT", input)),
  agreements: () => apiRequest<AgreementProgress>(`${base}/agreements`),
  remindAgreements: () => apiRequest<{ message: string }>(`${base}/agreements/remind`, send("POST", {})),
  rates: () => apiRequest<Rates>(`${base}/rates`),
  products: (query: { search?: string; own?: boolean; page?: number }) =>
    apiRequest<{ products: ProductRate[]; pagination: Pagination }>(`${base}/rates/products${toQuery({ search: query.search, own: query.own ? "true" : undefined, page: query.page })}`),
  /** `path`: "normal", "category/<slug>" or "product/<id>". A null rate takes the percentage away. */
  saveRate: (path: string, input: { rate: number | null; sizes?: { variant: string; rate: number }[] }) => apiRequest<{ message: string }>(`${base}/rates/${path}`, send("PUT", input)),
  sellers: () => apiRequest<{ sellers: SellerRow[]; payoutsOpen: boolean; holdDays: number; paymentDays: number }>(`${base}/sellers`),
  seller: (seller: string) => apiRequest<SellerMoney>(`${base}/sellers/${id(seller)}`),
  pay: (seller: string, input: { expected: number; detailsAt: string }) => apiRequest<{ message: string; payout: Payout }>(`${base}/sellers/${id(seller)}/payouts`, send("POST", input)),
  markPaid: (payout: string, reference: string) => apiRequest<{ message: string }>(`${base}/payouts/${id(payout)}/paid`, send("POST", { reference })),
  cancelPayout: (payout: string, reason: string) => apiRequest<{ message: string }>(`${base}/payouts/${id(payout)}/cancel`, send("POST", { reason })),
  correct: (seller: string, input: { amount: number; reason: string }) => apiRequest<{ message: string }>(`${base}/sellers/${id(seller)}/corrections`, send("POST", input)),
  payouts: (page: number) => apiRequest<{ payouts: Payout[]; pagination: Pagination }>(`${base}/payouts${toQuery({ page })}`),
  refunds: (page: number) => apiRequest<{ refunds: Refund[]; pagination: Pagination }>(`${base}/refunds${toQuery({ page })}`),
  refundable: (number: string) => apiRequest<RefundableOrder>(`${base}/refunds/order/${id(number)}`),
  refundSums: (input: RefundChoice) => apiRequest<{ sums: RefundSums }>(`${base}/refunds/sums`, send("POST", input)),
  refund: (input: RefundChoice & { method: "cash" | "mobile-money"; reference: string; reason: string; expected: number }) => apiRequest<{ message: string }>(`${base}/refunds`, send("POST", input)),
};
