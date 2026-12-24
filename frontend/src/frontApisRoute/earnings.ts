/**
 * A seller's own money (/api/vendors/:slug). Module: seller API. Used by pages/seller/SellerEarnings.tsx and the product form.
 * commission needs catalog:read, earnings needs earnings:read, and only the owner may save where the money goes, with
 * their password, or ask for the money that is ready (withdraw). The server scopes everything to the business and never sends the account number back in full.
 */
import type { CommissionInfo } from "../utils/sellerCommission";
import { apiRequest } from "./client";

/** Where an order's money is: on its way to GreenFarm, in the waiting days, ready, in the payment being sent now, or paid. */
export type MoneyState = "waiting" | "holding" | "ready" | "sending" | "paid";
interface Part { orders: number; amount: number }
export interface PayoutDetails { method: "mobile-money" | "bank"; provider: string; number: string; name: string; branch: string; changedAt: string; /** Changed so lately that nothing can be withdrawn to it yet. */ isNew: boolean }
export interface SellerPayment {
  _id: string; amount: number; status: "sending" | "paid"; to: string; reference: string; at: string;
  orders: { _id: string; number: string; sales: number; commission: number; receive: number }[]; corrections: { note: string; amount: number }[];
}
export interface WithdrawalState {
  /** Everything that is ready, and the smallest amount that can be asked for. */
  amount: number; minimum: number;
  request: { amount: number; at: string } | null; /** Staff have started a payment. */ sending: boolean;
  refused: { amount: number; reason: string; at: string } | null;
  /** Why the owner can't ask now, in plain words; null when they can. */
  whyNot: string | null;
}
interface Shares { orders: number; sales: number; commission: number; earned: number }
export type EarningsUnit = "day" | "week" | "month";
export interface EarningsChart { unit: EarningsUnit; totals: Shares; /** start is included, end is not. */ columns: (Shares & { start: string; end: string })[] }
export interface EarningsOrder {
  _id: string; number: string; at: string; sales: number; commission: number; receive: number;
  /** null: paid at the GreenFarm counter. */ method: "cash" | "mobile-money" | null;
  /** null until GreenFarm has opened payments. */ state: MoneyState | null;
}
export interface EarningsOrders { orders: EarningsOrder[]; page: number; size: number; total: number; pages: number }
/** Leave a field empty for everything. */
export interface EarningsOrderFilter { days: string; state: string }
export interface SellerEarnings {
  /** GreenFarm has opened payments: states, balances and payments are shown. */
  open: boolean; holdDays: number; paymentDays: number; percentage: { on: boolean; startsAt: string | null };
  totals: Shares;
  /** The last 30 days, the 30 before, and each of the last 30 days. */
  recent: { sales: number; before: number; daily: number[] };
  payments: { paid: number; sending: number; paidCount: number; failedCount: number };
  balance: { waiting: Part; holding: Part; ready: Part; corrections: number; available: number; payBy: string | null; late: boolean } | null;
  /** Only once payments are open. */
  withdrawal: WithdrawalState | null;
  // "boost": the seller paid for a Product Boost from money GreenFarm holds (always below zero).
  corrections: { _id: string; kind: "refund" | "correction" | "boost"; amount: number; note: string; createdAt: string }[];
  payouts: SellerPayment[]; details: PayoutDetails | null; canChangeDetails: boolean; networks: { key: string; label: string }[];
}
export interface PayoutDetailsInput { method: "mobile-money" | "bank"; network?: string; bank?: string; branch?: string; number: string; name: string; password: string }

const workspace = (slug: string) => `/vendors/${encodeURIComponent(slug)}`;
export const earningsApi = {
  commission: (slug: string, product?: string) => apiRequest<CommissionInfo>(`${workspace(slug)}/commission${product ? `?product=${encodeURIComponent(product)}` : ""}`),
  earnings: (slug: string) => apiRequest<SellerEarnings>(`${workspace(slug)}/earnings`),
  chart: (slug: string, period: { days: string } | { from: string; to: string }) => apiRequest<EarningsChart>(`${workspace(slug)}/earnings/chart?${new URLSearchParams(period)}`),
  orders: (slug: string, { days, state }: EarningsOrderFilter, page: number, size: number) =>
    apiRequest<EarningsOrders>(`${workspace(slug)}/earnings/orders?${new URLSearchParams({ page: String(page), size: String(size), ...(days && { days }), ...(state && { state }) })}`),
  saveDetails: (slug: string, input: PayoutDetailsInput) => apiRequest<{ message: string; details: PayoutDetails }>(`${workspace(slug)}/payout-details`, { method: "PUT", body: JSON.stringify(input) }),
  withdraw: (slug: string, input: { expected: number; password: string }) => apiRequest<{ message: string }>(`${workspace(slug)}/withdrawal`, { method: "POST", body: JSON.stringify(input) }),
  stopWithdrawal: (slug: string) => apiRequest<{ message: string }>(`${workspace(slug)}/withdrawal`, { method: "DELETE" }),
};
