/**
 * Pre-orders for the people who sell: what customers are waiting for, recording goods that came and changing the
 * expected date. Module: pre-orders; used by components/admin/PreorderBoard.tsx and the two Pre-orders pages.
 *
 * sellerPreorders(slug) works on one business; ownPreorders on GreenFarm's own products; adminPreorders lists every
 * seller's and stops or allows a seller's new pre-orders. Placing and cancelling a pre-order use the ordinary checkout
 * and order calls.
 * Security: the server checks the membership or the admin permission and the owner of every product. The board shows a
 * customer's first name and delivery area, never contact details; the platform list names no customers.
 */
import { apiRequest } from "./client";
import { toQuery, type Pagination } from "./products";
import type { PreorderInfo } from "../types";

/** One option on pre-order. reserved: pre-ordered so far; allocated: given to orders; held: set aside; waiting: still to come. */
export interface PreorderOption {
  productId: string; variantId: string; name: string; label: string; slug?: string; image: string; price: number;
  state: PreorderInfo["state"] | "paused";
  /** The last expected day is over and customers are still waiting. */
  overdue: boolean;
  expectedFrom: string; expectedTo?: string | null; opensAt?: string | null; closesAt: string;
  limit: number; perCustomer: number; note?: string | null; paused: boolean;
  reserved: number; allocated: number; held: number; waiting: number; placesLeft: number;
  /** What the goods still waited for are worth. */
  value: number;
}
export interface PreorderWaitingOrder {
  _id: string; number: string; createdAt: string; subtotal: number; expectedFrom?: string; expectedTo?: string | null;
  customer: { firstName: string }; deliveryArea: string;
  items: { variant?: string; name: string; unit: string; quantity: number; ready: boolean }[];
}
export interface PreorderBoardData {
  options: PreorderOption[];
  /** The first 100, oldest first: the order in which they are supplied. */
  orders: PreorderWaitingOrder[];
  totals: { orders: number; value: number };
  /** GreenFarm stopped this seller's new pre-orders. */
  suspended: { reason: string; at: string } | null;
}
type BoardChange = Promise<PreorderBoardData & { message: string }>;
type OptionRef = Pick<PreorderOption, "productId" | "variantId">;
export interface PreorderClient {
  list: () => Promise<PreorderBoardData>;
  /** key identifies this arrival: sending it again (double click, retry) never counts the goods twice. */
  arrival: (option: OptionRef, quantity: number, key: string) => BoardChange;
  /** Dates are "YYYY-MM-DD". Every waiting customer is told, with the reason. */
  changeDate: (option: OptionRef, change: { expectedFrom: string; expectedTo: string | null; reason: string }) => BoardChange;
}

function client(root: string, list = root): PreorderClient {
  const option = ({ productId, variantId }: OptionRef) => `${root}/${encodeURIComponent(productId)}/${encodeURIComponent(variantId)}`;
  return {
    list: () => apiRequest<PreorderBoardData>(list),
    arrival: (ref, quantity, key) => apiRequest(`${option(ref)}/arrivals`, { method: "POST", body: JSON.stringify({ quantity }), headers: { "Idempotency-Key": key } }),
    changeDate: (ref, change) => apiRequest(`${option(ref)}/date`, { method: "PATCH", body: JSON.stringify(change) }),
  };
}
export const sellerPreorders = (slug: string) => client(`/vendors/${encodeURIComponent(slug)}/preorders`);
export const ownPreorders = client("/admin/preorders", "/admin/preorders/own");

/** "" is every option on pre-order. */
export type PreorderFilter = "" | "waiting" | "overdue" | "open";
export interface PlatformPreorderOption extends PreorderOption {
  seller: { _id: string; name: string; slug: string; suspended: boolean; own: boolean } | null;
}
export interface PlatformPreorders {
  options: PlatformPreorderOption[];
  figures: { orders: number; value: number; delayed: number; overdue: number };
  pagination: Pagination;
}
export interface PreordersSuspended { reason: string; at: string }
export const adminPreorders = {
  all: (query: { vendor?: string; state?: PreorderFilter; page?: number }) => apiRequest<PlatformPreorders>(`/admin/preorders${toQuery(query)}`),
  /** Stops (or allows) a seller's new pre-orders, with the reason they are given. Those already placed go on. */
  suspend: (vendorId: string, suspended: boolean, reason: string) =>
    apiRequest<{ message: string; preordersSuspended: PreordersSuspended | null }>(
      `/admin/vendors/${encodeURIComponent(vendorId)}/preorders`, { method: "PATCH", body: JSON.stringify({ suspended, reason }) }),
};
