/** The store's search box: suggestions while typing (GET /api/search/suggestions, public). Prices and stock are current. */
import { apiRequest } from "./client";
import type { Product } from "../types";

export type SuggestedProduct = Pick<Product, "_id" | "name" | "slug" | "image" | "price" | "unit" | "priceVaries" | "stock" | "unitStock" | "preorder">;
export interface Suggestions {
  products: SuggestedProduct[];
  categories: { slug: string; name: string }[];
  stores: { slug: string; name: string; logo: string }[];
}

export const searchApi = {
  suggestions: (text: string) => apiRequest<Suggestions>(`/search/suggestions?q=${encodeURIComponent(text)}`),
};
