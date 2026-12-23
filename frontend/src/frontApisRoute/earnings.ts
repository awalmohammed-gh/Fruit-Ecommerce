/**
 * A seller's own money (/api/vendors/:slug). Module: seller API. Used by pages/seller/SellerEarnings.tsx and the product form.
 * commission needs catalog:read, earnings needs earnings:read, and only the owner may save where the money goes, with
 * their password. The server scopes everything to the business and never sends the account number back in full.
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
export interface SellerEarnings {
  /** GreenFarm has opened payments: states, balances and payments are shown. */
  open: boolean; holdDays: number; paymentDays: number; percentage: { on: boolean; startsAt: string | null };
  totals: { orders: number; sales: number; commission: number; earned: number };
  balance: { waiting: Part; holding: Part; ready: Part; corrections: number; available: number; payBy: string | null; late: boolean } | null;
  orders: { _id: string; number: string; at: string; sales: number; commission: number; receive: number; state?: MoneyState }[];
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
};
