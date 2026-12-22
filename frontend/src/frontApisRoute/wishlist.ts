/** The wishlist (backend routes/wishlistRoutes.ts, /api/wishlist). Every call is for the signed-in customer only. */
import type { Product } from "../types";
import { apiRequest } from "./client";

const path = (id: string) => `/wishlist/${encodeURIComponent(id)}`;

export const wishlistApi = {
  /** The saved products the shop still shows, newest first: for the hearts and the count. */
  ids: () => apiRequest<{ ids: string[] }>("/wishlist"),
  products: () => apiRequest<{ products: Product[] }>("/wishlist/products"),
  save: (id: string) => apiRequest<{ saved: boolean }>(path(id), { method: "PUT" }),
  remove: (id: string) => apiRequest<{ saved: boolean }>(path(id), { method: "DELETE" }),
};
