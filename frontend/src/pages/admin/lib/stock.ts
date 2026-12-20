/**
 * Stock states for the admin: stockState(stock, threshold) is "in", "low" or "out", and stockLabel words each one.
 * Module: pages/admin/lib; used by StockBadge and the stock pages.
 * Pre-orders: an option on pre-order, or marked unavailable, isn't sold from stock. It is never "low" or "out of stock",
 * so nobody is asked to restock it here; goods that come are recorded on the Pre-orders page.
 */
import { activeOptions, soldFromStock, type Sold } from "../../../utils/sellingOptions.ts";
import type { ProductVariant } from "../../../types";

export type StockState = "in" | "low" | "out";

export function stockState(stock: number, threshold: number): StockState {
  if (stock <= 0) return "out";
  return stock < threshold ? "low" : "in";
}

/** The stock state of a whole product, for highlighting it in a list: "out" when nothing can be sold, "low" when any option is. */
export function productStockState(product: Sold, threshold: number): StockState {
  const stocks = activeOptions(product).filter(soldFromStock).map((option) => option.stock);
  if (!stocks.length) return "in";
  return stocks.every((stock) => stock <= 0) ? "out" : Math.min(...stocks) < threshold ? "low" : "in";
}

const VIEWS = ["in", "low", "out", "restock"];
/** Whether an option's stock belongs in a list filtered to "in", "low", "out" or "restock" (anything else: all of them). */
export const stockFilter = (view: string, threshold: number) => ({ stock, availability }: Pick<ProductVariant, "stock" | "availability">) =>
  !VIEWS.includes(view) ? true : !soldFromStock({ availability }) ? false : view === "in" ? stock > 0 : view === "out" ? stock <= 0 : view === "low" ? stock > 0 && stock < threshold : stock < threshold;

export const stockLabel: Record<StockState, string> = { in: "In stock", low: "Low stock", out: "Out of stock" };
/** An option's status in words, for exports: its stock state, or how else it is sold. */
export const optionStatus = (option: Pick<ProductVariant, "stock" | "availability">, threshold: number) =>
  (soldFromStock(option) ? stockState(option.stock, threshold) : option.availability!);
