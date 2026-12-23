/** The store's search box: suggestions while typing (GET /api/search/suggestions) and the paid spots before it
 * (GET /api/search/sponsored). Both public. Prices and stock are current. */
import { apiRequest } from "./client";
import type { Product } from "../types";

export type SuggestedProduct = Pick<Product, "_id" | "name" | "slug" | "image" | "price" | "unit" | "priceVaries" | "stock" | "unitStock" | "preorder" | "seller">;
export interface SuggestedStore { slug: string; name: string; logo: string }
/** A paid spot: a product or a store with a running boost. Always shown as Sponsored. */
export type PaidSpot = { kind: "product"; product: SuggestedProduct } | { kind: "store"; store: SuggestedStore };
export interface Suggestions {
  /** Not repeated in the lists below. */
  sponsored: PaidSpot[];
  products: SuggestedProduct[];
  categories: { slug: string; name: string }[];
  stores: SuggestedStore[];
}

export const searchApi = {
  suggestions: (text: string) => apiRequest<Suggestions>(`/search/suggestions?q=${encodeURIComponent(text)}`),
  sponsored: () => apiRequest<{ sponsored: PaidSpot[] }>("/search/sponsored"),
};
