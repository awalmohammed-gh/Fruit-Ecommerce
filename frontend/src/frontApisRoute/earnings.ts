/**
 * A seller's own money (/api/vendors/:slug). Module: seller API. Used by pages/seller/SellerEarnings.tsx and the product form.
 * commission needs catalog:read, earnings needs earnings:read, and only the owner may save where the money goes, with
 * their password, or ask for the money that is ready (withdraw). The server scopes everything to the business and never sends the account number back in full.
 */
import type { CommissionInfo } from "../utils/sellerCommission";
import { apiRequest } from "./client";

export type MoneyState = "waiting" | "holding" | "ready";
interface Part { orders: number; amount: number }
export interface PayoutDetails { method: "mobile-money" | "bank"; provider: string; number: string; name: string; branch: string; changedAt: string }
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
export interface SellerEarnings {
  /** GreenFarm has opened payments: states, balances and payments are shown. */
  open: boolean; holdDays: number; paymentDays: number; percentage: { on: boolean; startsAt: string | null };
  totals: { orders: number; sales: number; commission: number; earned: number };
  balance: { waiting: Part; holding: Part; ready: Part; corrections: number; available: number; payBy: string | null; late: boolean } | null;
  orders: { _id: string; number: string; at: string; sales: number; commission: number; receive: number; state?: MoneyState }[];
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
  saveDetails: (slug: string, input: PayoutDetailsInput) => apiRequest<{ message: string; details: PayoutDetails }>(`${workspace(slug)}/payout-details`, { method: "PUT", body: JSON.stringify(input) }),
  withdraw: (slug: string, input: { expected: number; password: string }) => apiRequest<{ message: string }>(`${workspace(slug)}/withdrawal`, { method: "POST", body: JSON.stringify(input) }),
  stopWithdrawal: (slug: string) => apiRequest<{ message: string }>(`${workspace(slug)}/withdrawal`, { method: "DELETE" }),
};
