/**
 * What a product card or option says about stock (2026-12-22 homepage redesign). Every seller's real stock is
 * public: the number the seller entered, less what orders have taken. Pass the stock of one option, never the total
 * of several sizes (cards use the listing's `unitStock`, the stock of the option whose price they show).
 * The words carry the meaning on their own; the colour (`state`) only repeats it.
 */
import type { PreorderInfo } from "../types";
import { preorderClosedText } from "./preorders.ts";

export type StockState = "in" | "low" | "out" | "preorder" | "closed";
export interface StockLabel { state: StockState; text: string }

/**
 * "18 in stock" above `lowAt`, "Only 3 left" from 1 to `lowAt`, otherwise the pre-order's state when the option has
 * one (pre-order places are never shown as stock), and "Out of stock" when it has none.
 */
export function stockLabel(stock: number, lowAt: number, preorder?: Pick<PreorderInfo, "state" | "opensAt"> | null): StockLabel {
  if (stock > lowAt) return { state: "in", text: `${stock} in stock` };
  if (stock > 0) return { state: "low", text: `Only ${stock} left` };
  if (preorder?.state === "open") return { state: "preorder", text: "Available for pre-order" };
  if (preorder) return { state: "closed", text: preorderClosedText(preorder) ?? "Out of stock" };
  return { state: "out", text: "Out of stock" };
}
