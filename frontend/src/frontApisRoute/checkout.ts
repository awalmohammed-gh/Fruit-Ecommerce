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
 */
import { apiRequest } from "./client";
import { toQuery } from "./products";
import type { Order } from "../types";
import type { QuoteItem, QuoteProblem } from "./orders";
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

export const checkoutApi = {
  quote: (slug: string, addressId?: string, mode: SaleMode = "now") =>
    apiRequest<{ quote: SellerQuote }>(`${sellerPath(slug)}/quote${toQuery({ addressId, mode: mode === "preorder" ? mode : undefined })}`),
  // checkoutKey identifies this checkout attempt: sending it again (double click, retry) returns the same order.
  place: (slug: string, input: PlaceSellerOrder, checkoutKey: string) =>
    apiRequest<{ order: Order; message: string }>(`${sellerPath(slug)}/orders`, {
      method: "POST", body: JSON.stringify(input), headers: { "Idempotency-Key": checkoutKey },
    }),
};
