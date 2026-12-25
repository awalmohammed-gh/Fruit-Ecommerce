/**
 * OrderPager: "Showing 1–10 of 25 orders", rows per page and the page numbers under a table. Module: pages/admin/orders;
 * also under the listings of the Pre-orders page. Props: pagination (from the server), noun ("order") and its plural when that isn't noun + s, onPage, onRows.
 */
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Select } from "../../../components/admin/Filters";
import type { Pagination } from "../../../frontApisRoute/products";
import { number } from "../lib/format";
import { PAGE_SIZES, pagesShown } from "../lib/orderPage";
import styles from "./orders.module.css";

export default function OrderPager({ pagination: { page, limit, total, totalPages }, noun = "order", many = `${noun}s`, onPage, onRows }: { pagination: Pagination; noun?: string; many?: string; onPage: (page: number) => void; onRows: (rows: string) => void }) {
  if (!total) return null;
  return (
    <nav className={styles.pager} aria-label={`Pages of ${many}`}>
      <span>Showing {number((page - 1) * limit + 1)}–{number(Math.min(page * limit, total))} of {number(total)} {total === 1 ? noun : many}</span>
      <label>Rows per page: <Select label="Rows per page" value={String(limit)} onChange={onRows} options={PAGE_SIZES.map((size) => ({ value: String(size), label: String(size) }))} /></label>
      {totalPages > 1 && <div>
        <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeftIcon aria-hidden="true" /></button>
        {pagesShown(page, totalPages).map((shown, index) => shown === null ? <span key={`gap-${index}`}>…</span>
          : <button key={shown} type="button" aria-label={`Page ${shown}`} aria-current={shown === page ? "page" : undefined} onClick={() => onPage(shown)}>{number(shown)}</button>)}
        <button type="button" aria-label="Next page" disabled={page >= totalPages} onClick={() => onPage(page + 1)}><ChevronRightIcon aria-hidden="true" /></button>
      </div>}
    </nav>
  );
}
