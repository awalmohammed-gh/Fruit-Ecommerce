/**
 * Vendor checkout requests (/api/checkout/:vendorSlug). Module: storefront API.
 *
 * quote: the seller's items from the customer's server cart, priced by the server, with the delivery fee to the
 * chosen address. place: places that seller's order. Both go through apiRequest (client.ts), so the HTTP-only
 * session cookie and the request-verification header are sent as for every other call.
 * The browser sends only the address, delivery instructions, the total it showed (compared by the server, never
 * charged) and an Idempotency-Key: the same key and request again returns the first order instead of a second one.
 * Used by pages/Checkout.tsx.
 */
import { apiRequest } from "./client";
import type { Order } from "../types";
import type { QuoteItem, QuoteProblem } from "./orders";

/** One seller's checkout quote, as the server priced it. */
export interface SellerQuote {
  seller: { name: string; slug: string; logo: string };
  items: (QuoteItem & { lineTotal: number })[];
  problems: QuoteProblem[];
  subtotal: number; deliveryFee: number; tax: number; total: number;
  currency: string;
  paymentMethod: "cash";
  /** Whether GreenFarm delivers this seller's orders to the chosen address; null before one is chosen. */
  delivery: { available: boolean; region: string } | null;
}

export interface PlaceSellerOrder { addressId: string; deliveryInstructions: string; expectedTotal: number }

const sellerPath = (slug: string) => `/checkout/${encodeURIComponent(slug)}`;

export const checkoutApi = {
  quote: (slug: string, addressId?: string) =>
    apiRequest<{ quote: SellerQuote }>(`${sellerPath(slug)}/quote${addressId ? `?addressId=${encodeURIComponent(addressId)}` : ""}`),
  // checkoutKey identifies this checkout attempt: sending it again (double click, retry) returns the same order.
  place: (slug: string, input: PlaceSellerOrder, checkoutKey: string) =>
    apiRequest<{ order: Order; message: string }>(`${sellerPath(slug)}/orders`, {
      method: "POST", body: JSON.stringify(input), headers: { "Idempotency-Key": checkoutKey },
    }),
};
