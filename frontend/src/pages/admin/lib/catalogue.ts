/**
 * Small rules of the admin Catalogue pages, without React, so tests can check them. Module: pages/admin/lib.
 * meterOf (how full a stock bar is), toLimit (how many are missing), waiting (how long a listing waits for GreenFarm),
 * lastRealPage (where to go when the page asked for doesn't exist any more), and groupRows (option rows by product).
 */
import type { OptionRow } from "../../../utils/sellingOptions";

/** The low-stock limit sits a third of the way along a stock bar, so "just enough" and "plenty" look different. */
const FULL = 3;
/** How much of the bar is filled, 0 to 100. Anything left at all shows a sliver, so 1 never looks like 0. */
export function meterOf(stock: number, limit: number): number {
  if (stock <= 0) return 0;
  return Math.min(100, Math.max(4, Math.round((stock / (Math.max(1, limit) * FULL)) * 100)));
}

/** How many more units bring an option back to the low-stock limit. */
export const toLimit = (stock: number, limit: number) => Math.max(0, limit - Math.max(0, stock));

/** A listing that waits this many days for GreenFarm is shown as late. */
const LATE_DAYS = 2;
export function waiting(since: string, now = Date.now()): { text: string; late: boolean } {
  const days = Math.max(0, Math.floor((now - new Date(since).getTime()) / 86_400_000));
  return { text: days === 0 ? "Came in today" : `Waiting ${days} ${days === 1 ? "day" : "days"}`, late: days >= LATE_DAYS };
}

/** The last page there is, when the page asked for is past it (the last row of a page was deleted, or a filter changed). */
export const lastRealPage = (pagination: { page: number; totalPages: number } | undefined): number | null =>
  pagination && pagination.page > pagination.totalPages ? pagination.totalPages : null;

/** Option rows gathered under their product, in the list's order. */
export function groupRows<T extends { _id: string }>(rows: OptionRow<T>[]): { product: T; rows: OptionRow<T>[] }[] {
  const groups = new Map<string, { product: T; rows: OptionRow<T>[] }>();
  for (const row of rows) {
    const group = groups.get(row.product._id);
    if (group) group.rows.push(row); else groups.set(row.product._id, { product: row.product, rows: [row] });
  }
  return [...groups.values()];
}
