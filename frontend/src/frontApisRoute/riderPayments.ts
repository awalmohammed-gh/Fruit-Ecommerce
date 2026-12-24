/**
 * Rider cash and mobile money for platform staff (/api/admin/delivery). Module: admin API.
 * cash: what every rider still holds, with the settings. rider: one rider's orders to hand in. handIn: the office counted
 * them. shortages and settle: cash missing from hand-ins, until it is repaid or let go. mobileMoney and check: payments riders recorded, checked against GreenFarm's statement. saveSettings: the cash
 * limit and GreenFarm's mobile money number. The server needs delivery:read to look and delivery:write to change, and
 * records who did what. Used by pages/admin/AdminRiderCash.tsx.
 */
import { apiRequest } from "./client";
import { toQuery, type Pagination } from "./products";

export interface RiderCash { _id: string; fullName: string; phone: string; region: string; amount: number; orders: number; since: string }
export interface HeldOrder { _id: string; number: string; amount: number; at: string }
type Person = { _id: string; fullName: string; phone: string } | null;
export interface HandIn { _id: string; partner: Person; orders: { number: string; amount: number }[]; expected: number; counted: number; difference: number; reason: string; by: string; createdAt: string }
/** Cash missing from a hand-in: left is what is still missing, entries what brought it down. */
export interface Shortage {
  _id: string; partner: Person; amount: number; left: number; reason: string; createdAt: string;
  entries: { kind: "repaid" | "let-go"; amount: number; note: string; by: string; at: string }[];
}
export type MomoState = "pending" | "confirmed" | "problem";
export interface MomoPayment { _id: string; number: string; customer: string; amount: number; reference: string; at: string; rider: Person; check: { state: MomoState; note: string; by?: string; at?: string } }
/** An empty momoNumber: mobile money isn't offered. */
export interface RiderPaymentInput { cashLimit: number; momoNetwork: string; momoNumber: string; momoName: string }
export interface RiderPaymentSettings extends RiderPaymentInput {
  /** Sent back with a save, so an old page can't undo a newer change. null: never saved. */
  version: number | null;
  networks: { key: string; label: string }[]; updatedBy: string | null; updatedAt: string | null;
  /** Recent changes, newest first. */
  history: (RiderPaymentInput & { by: string; at: string })[];
}

const send = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
const id = encodeURIComponent;

export const riderPaymentsApi = {
  cash: () => apiRequest<{ riders: RiderCash[]; total: number; momo: { toCheck: number; problems: number }; shortages: { riders: number; left: number }; settings: RiderPaymentSettings }>("/admin/delivery/cash"),
  rider: (partner: string) => apiRequest<{ orders: HeldOrder[]; held: { amount: number; orders: number } }>(`/admin/delivery/cash/${id(partner)}`),
  handIn: (partner: string, body: { orders: string[]; counted: number; reason: string }) =>
    apiRequest<{ message: string; handIn: HandIn }>(`/admin/delivery/cash/${id(partner)}/hand-in`, send("POST", body)),
  handIns: (page: number) => apiRequest<{ handIns: HandIn[]; pagination: Pagination }>(`/admin/delivery/hand-ins${toQuery({ page })}`),
  shortages: (state: "open" | "settled", page: number) => apiRequest<{ shortages: Shortage[]; pagination: Pagination }>(`/admin/delivery/shortages${toQuery({ state, page })}`),
  /** left: what was missing on screen, so the same repayment sent again is refused. */
  settle: (shortage: string, body: { kind: "repaid" | "let-go"; amount: number; left: number; note: string }) => apiRequest<{ message: string }>(`/admin/delivery/shortages/${id(shortage)}/settle`, send("POST", body)),
  mobileMoney: (state: MomoState, page: number) => apiRequest<{ payments: MomoPayment[]; pagination: Pagination }>(`/admin/delivery/mobile-money${toQuery({ state, page })}`),
  check: (order: string, result: "confirmed" | "problem" | "cash", note = "") =>
    apiRequest<{ message: string }>(`/admin/delivery/mobile-money/${id(order)}`, send("PATCH", { result, note })),
  saveSettings: (input: RiderPaymentInput & { version: number | null }) => apiRequest<{ message: string; settings: RiderPaymentSettings }>("/admin/delivery/payment-settings", send("PUT", input)),
};
