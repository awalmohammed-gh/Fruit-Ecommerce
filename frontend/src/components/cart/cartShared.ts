/**
 * Shared pieces of the basket page's components (Phase 15). Module: components/cart; used by CartLine,
 * CartSellerGroup, CartSummary and pages/Cart.tsx.
 */
import type { useCart } from "../../context/CartContext";
import { checkoutPath, type SaleMode } from "../../utils/preorders";
import type { SellerSummary } from "../../utils/sellerGroups";

/** One seller's part of the basket, as CartContext arranges it (server order, server totals). */
export type CartSellerGroupData = ReturnType<typeof useCart>["sellerGroups"][number];
/** One basket line (a product and its quantity, with the server's line total and quantity limit). */
export type CartLineData = CartSellerGroupData["items"][number];

/** Ghana cedis, as everywhere in the storefront. */
export const money = (value: number) =>
  value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

/** The one checkout for the whole basket (since 2026-12-22): every seller receives its own order from it. */
export const CHECKOUT_PATH = "/checkout";
/** A group's own checkout page (links to one seller's checkout still work; the basket uses CHECKOUT_PATH). */
export const groupCheckoutPath = (group: { seller: SellerSummary; mode: SaleMode }) => checkoutPath(group.seller.slug, group.mode);
/** A group's button: "Checkout Lake Farm", or "Order from Lake Farm" for a pre-order. */
export const groupCheckoutLabel = (group: { seller: SellerSummary; mode: SaleMode }) =>
  (group.mode === "preorder" ? `Order from ${group.seller.name}` : `Checkout ${group.seller.name}`);
/** Identifies a group: a seller can have one for goods in stock and one for pre-orders. */
export const groupKey = (group: { seller: SellerSummary; mode: SaleMode }) => `${group.seller.slug}:${group.mode}`;
