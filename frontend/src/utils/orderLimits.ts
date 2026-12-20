/**
 * Order limits and quantity rules shared by the cart, product cards, the product page and checkout.
 * Module: cart and checkout (pure helpers, no React). Mirrors backend config/orderLimits.ts, which enforces them.
 * Phase 11: independent sellers' public stock only says whether a listing is in stock (1) or not (0), so the most a
 * shopper may pick for one is the per-order limit until the server's cart says otherwise (CartItem.maxQuantity,
 * the real figure, capped at the limit). The server caps every add either way.
 * Pre-orders: a product on pre-order has no stock; its limit is the seller's per customer (utils/preorders.ts).
 */
import type { Product } from "../types";
import { preorderLimit } from "./preorders.ts";

// Units of one product a single order may contain. Mirrors backend config/orderLimits.ts, which enforces it.
export const MAX_PER_PRODUCT = 20;

/** The slug of GreenFarm's own store: its listings show their exact stock. */
export const GREENFARM_SLUG = "greenfarm";

/** Whether a listing's stock figure is exact: GreenFarm's own (and listings without seller details) are. */
export const exactStock = (product: Pick<Product, "seller">) => !product.seller || product.seller.slug === GREENFARM_SLUG;

/**
 * The most of `product` a shopper can put in one order: what's in stock, up to the per-order limit. Pass the cart
 * line when there is one: its maxQuantity comes from the server and is the real figure for every seller.
 */
export const maxQuantity = (product: Pick<Product, "stock" | "seller" | "preorder">, line?: { maxQuantity?: number } | null) => {
  if (typeof line?.maxQuantity === "number") return line.maxQuantity;
  if (product.preorder && product.stock <= 0) return preorderLimit(product.preorder);
  if (!exactStock(product)) return product.stock > 0 ? MAX_PER_PRODUCT : 0;
  return Math.max(0, Math.min(product.stock, MAX_PER_PRODUCT));
};

/** A random ID for one checkout attempt, so sending the same order twice still creates only one. */
export function newCheckoutKey() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
