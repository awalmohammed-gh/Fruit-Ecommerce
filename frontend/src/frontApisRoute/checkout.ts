/**
 * Vendor checkout requests (/api/checkout/:vendorSlug). Module: storefront API.
 *
 * quote: the seller's items from the customer's server cart, priced by the server, with the delivery fee to the
 * chosen address. place: places that seller's order. Both go through apiRequest (client.ts), so the HTTP-only
 * session cookie and the request-verification header are sent as for every other call.
 * The browser sends only the address, delivery instructions, the total it showed (compared by the server, never
 * charged) and an Idempotency-Key: the same key and request again returns the first order instead of a second one.
 * Pre-orders: mode "preorder" quotes and places the seller's pre-ordered lines instead of those in stock. The quote then says
 * when the goods are expected, with `terms`, a key for the dates shown: placing sends it back, and if the dates changed
 * meanwhile the server places nothing and answers with the new ones.
 * Used by pages/Checkout.tsx.
 *
 * One checkout for several sellers (since 2026-12-22, used by pages/OneCheckout.tsx): quoteAll prices the whole basket
 * (GET /api/checkout/quote), every seller's part with its delivery fee, the deliveries (parts collected in one region
 * travel together with one rider) and pre-ordered goods; placeAll places it once (POST /api/checkout/orders): every
 * seller gets its own order. The same rules hold: only the address, instructions, the total shown and the pre-order
 * dates accepted are sent, with an Idempotency-Key; prices, sellers and fees are the server's.
 */
import { apiRequest } from "./client";
import { toQuery } from "./products";
import type { Order } from "../types";
import type { Checkout, QuoteItem, QuoteProblem } from "./orders";
import type { ExpectedDates, SaleMode } from "../utils/preorders";

/** One seller's checkout quote, as the server priced it. */
export interface SellerQuote {
  seller: { name: string; slug: string; logo: string };
  items: (QuoteItem & { lineTotal: number; preorder?: ExpectedDates & { note?: string } })[];
  /** Pre-orders only: when the whole order is expected (it comes together), and the key for the dates shown. */
  preorder?: ExpectedDates & { terms: string };
  problems: QuoteProblem[];
  subtotal: number; deliveryFee: number; tax: number; total: number;
  currency: string;
  paymentMethod: "cash";
  /** Whether GreenFarm delivers this seller's orders to the chosen address; null before one is chosen. */
  delivery: { available: boolean; region: string } | null;
}

export interface PlaceSellerOrder { addressId: string; deliveryInstructions: string; expectedTotal: number; mode?: SaleMode; acceptedTerms?: boolean; expectedTerms?: string }

const sellerPath = (slug: string) => `/checkout/${encodeURIComponent(slug)}`;

/** One seller's part of the one checkout: goods in stock, or pre-ordered goods (with when they are expected). */
export interface OnePart {
  seller: { name: string; slug: string; logo: string };
  kind: SaleMode;
  /** Which of the quote's deliveries brings this part. */
  delivery: number;
  items: (QuoteItem & { lineTotal: number; preorder?: ExpectedDates & { note?: string } })[];
  subtotal: number; deliveryFee: number; tax: number; total: number;
  expected?: ExpectedDates;
}
/** The whole basket priced by the server for one checkout. */
export interface OneQuote {
  parts: OnePart[];
  /** together: one rider collects these sellers' parts and brings them at once; fee: the delivery fees added up. */
  deliveries: { kind: SaleMode; together: boolean; sellers: string[]; fee: number }[];
  problems: QuoteProblem[];
  /** The goods in stock and the pre-orders, each added up; null when there are none. */
  now: { subtotal: number; deliveryFee: number; tax: number; total: number } | null;
  preorder: { subtotal: number; deliveryFee: number; tax: number; total: number } | null;
  total: number;
  currency: string;
  paymentMethod: "cash";
  /** Delivery to the chosen address; `unavailable` names the sellers GreenFarm can't deliver from there. Null before one is chosen. */
  delivery: { region: string; available: boolean; unavailable: string[] } | null;
  /** The key for the pre-order dates shown; null without pre-orders. */
  terms: string | null;
}
export interface PlaceAll { addressId: string; deliveryInstructions: string; expectedTotal: number; acceptedTerms?: boolean; expectedTerms?: string }

export const checkoutApi = {
  quote: (slug: string, addressId?: string, mode: SaleMode = "now") =>
    apiRequest<{ quote: SellerQuote }>(`${sellerPath(slug)}/quote${toQuery({ addressId, mode: mode === "preorder" ? mode : undefined })}`),
  // checkoutKey identifies this checkout attempt: sending it again (double click, retry) returns the same order.
  place: (slug: string, input: PlaceSellerOrder, checkoutKey: string) =>
    apiRequest<{ order: Order; message: string }>(`${sellerPath(slug)}/orders`, {
      method: "POST", body: JSON.stringify(input), headers: { "Idempotency-Key": checkoutKey },
    }),
  /** The whole basket, priced for one checkout to the chosen address. */
  quoteAll: (addressId?: string) => apiRequest<{ quote: OneQuote }>(`/checkout/quote${toQuery({ addressId })}`),
  /** Places the whole basket at once: `checkout` is the receipt, `now` and `preorder` its two halves (either may be null). */
  placeAll: (input: PlaceAll, checkoutKey: string) =>
    apiRequest<{ message: string; checkout: Checkout; now: Checkout | null; preorder: Checkout | null }>("/checkout/orders", {
      method: "POST", body: JSON.stringify(input), headers: { "Idempotency-Key": checkoutKey },
    }),
};
