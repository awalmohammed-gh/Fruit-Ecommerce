/**
 * Stock states for the admin: stockState(stock, threshold) is "in", "low" or "out", and stockLabel words each one.
 * Module: pages/admin/lib; used by StockBadge and the stock pages.
 */
export type StockState = "in" | "low" | "out";

export function stockState(stock: number, threshold: number): StockState {
  if (stock <= 0) return "out";
  return stock < threshold ? "low" : "in";
}

/** Whether an option's stock belongs in a list filtered to "in", "low", "out" or "restock" (anything else: all of them). */
export const stockFilter = (view: string, threshold: number) => ({ stock }: { stock: number }) =>
  view === "in" ? stock > 0 : view === "out" ? stock <= 0 : view === "low" ? stock > 0 && stock < threshold : view === "restock" ? stock < threshold : true;

export const stockLabel: Record<StockState, string> = { in: "In stock", low: "Low stock", out: "Out of stock" };
