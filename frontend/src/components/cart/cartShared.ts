/**
 * Shared pieces of the basket page's components (Phase 15). Module: components/cart; used by CartLine, CartSummary,
 * pages/Cart.tsx and the small basket window (components/common/CartModal.tsx).
 */
import type { CartItem } from "../../types";
import { stockLabel, type StockLabel } from "../../utils/stockLabel.ts";
import { shortExpected } from "../../utils/preorders.ts";

/** Ghana cedis, as everywhere in the storefront. */
export const money = (value: number) =>
  value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

/** The one checkout for the whole basket (since 2026-12-22): every seller receives its own order from it. */
export const CHECKOUT_PATH = "/checkout";

/** What the basket saves on its offer prices. */
export const savingsOf = (items: Pick<CartItem, "product" | "quantity">[]) =>
  items.reduce((total, { product, quantity }) => total + Math.max(0, product.originalPrice - product.price) * quantity, 0);

/**
 * The words under a product in the basket: when a pre-order is expected, why a line can't be bought any more, or its
 * stock ("In stock", "Only 3 left" from `lowAt` down; the full number isn't needed once it is in the basket).
 */
export function lineStatus({ product, mode, maxQuantity }: Pick<CartItem, "product" | "mode" | "maxQuantity">, lowAt: number): StockLabel {
  if (maxQuantity === 0) return { state: "out", text: mode === "preorder" ? "Can't be pre-ordered any more. Remove it to check out." : "Out of stock. Remove it to check out." };
  if (mode === "preorder") return { state: "preorder", text: product.preorder ? `Pre-order, expected ${shortExpected(product.preorder)}` : "Pre-order" };
  const stock = stockLabel(product.stock, lowAt);
  return stock.state === "in" ? { state: "in", text: "In stock" } : stock;
}
