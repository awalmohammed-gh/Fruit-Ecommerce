/**
 * Shared pieces of the basket page's components (Phase 15). Module: components/cart; used by CartLine,
 * CartSellerGroup, CartSummary and pages/Cart.tsx.
 */
import type { useCart } from "../../context/CartContext";
import type { SellerSummary } from "../../utils/sellerGroups";

/** One seller's part of the basket, as CartContext arranges it (server order, server totals). */
export type CartSellerGroupData = ReturnType<typeof useCart>["sellerGroups"][number];
/** One basket line (a product and its quantity, with the server's line total and quantity limit). */
export type CartLineData = CartSellerGroupData["items"][number];

/** Ghana cedis, as everywhere in the storefront. */
export const money = (value: number) =>
  value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

/** The seller's own checkout page: each seller is checked out separately (vendor checkout). */
export const checkoutPath = (seller: SellerSummary) =>
  `/checkout/${encodeURIComponent(seller.slug)}`;
