/**
 * DataTable: the shared table for admin and seller workspace pages, with loading skeletons, error and empty states,
 * row tones (warning/danger) and a stacked layout on small screens.
 * Module: components/admin (reused by pages/admin/* and pages/seller/*).
 * Props: label (accessible name), columns, rows (null while loading), rowKey, loading, error, onRetry, empty
 * (empty-state copy), rowTone, tall, skeletonRows, className, stack. A column marked optional is left out on tablets.
 * Hooks: useOptionalAdminPreferences, so the admin's "compact" density applies inside the admin area and the
 * seller workspace (which has no admin preferences) gets the default density.
 * No API calls; the parent page fetches the rows. Display only: it enforces no permissions.
 */
import { useOptionalAdminPreferences } from "../../context/AdminPreferencesContext";
import type { ReactNode } from "react";
import { EmptyState, ErrorState } from "./States";
import type { LucideIcon } from "lucide-react";
import ui from "./ui.module.css";

export interface Column<T> {
  key: string;
  /** Column heading; also the label shown beside the value when rows stack on phones. */
  header: string;
  /** Drawn in the heading instead of the words, e.g. a "select all" checkbox. */
  heading?: ReactNode;
  render: (row: T) => ReactNode;
  align?: "right";
  /** The identifying cell (product, customer…) heads each stacked card on phones. */
  primary?: boolean;
  /** Nice to have: left out on tablet-width screens (768 to 1279 pixels) when the table is short of room. Phones (stacked
   * cards) and wide screens still show it. */
  optional?: boolean;
}

interface DataTableProps<T> {
  label: string;
  columns: Column<T>[];
  rows: T[] | null;
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  empty: { icon?: LucideIcon; title: string; text?: ReactNode; action?: ReactNode };
  rowTone?: (row: T) => "warning" | "danger" | undefined;
  /** Caps the height so long lists scroll under a sticky header. */
  tall?: boolean;
  skeletonRows?: number;
  /** Extra class on the scroll wrapper, for a page that lays out its own table (cells carry data-col with their column key). */
  className?: string;
  /** Stack rows into label/value cards on phones (default). Off when the page's className handles small screens itself. */
  stack?: boolean;
}

export default function DataTable<T>({
  label, columns, rows, rowKey, loading = false, error, onRetry, empty, rowTone, tall, skeletonRows = 6, className = "", stack = true,
}: DataTableProps<T>) {
  // The seller workspace reuses this table without admin preferences; it gets the default density.
  const compact = useOptionalAdminPreferences()?.preferences.tableDensity === "compact";
  const span = columns.length;
  const alignClass = (column: Column<T>) => (column.align === "right" ? ui.alignRight : undefined);

  let body: ReactNode;
  if (error && !rows?.length) {
    body = <tr><td colSpan={span}><ErrorState message={error} onRetry={onRetry} /></td></tr>;
  } else if (!rows) {
    body = Array.from({ length: skeletonRows }, (_, index) => (
      <tr key={index} aria-hidden="true">
        {columns.map((column) => <td key={column.key} data-label="" data-col={column.key} data-optional={column.optional || undefined}><span className={ui.skeletonCell} style={{ width: column.primary ? "70%" : "55%" }} /></td>)}
      </tr>
    ));
  } else if (!rows.length) {
    body = <tr><td colSpan={span} data-label=""><EmptyState {...empty} /></td></tr>;
  } else {
    body = rows.map((row) => {
      const tone = rowTone?.(row);
      return (
        <tr key={rowKey(row)} className={tone === "danger" ? ui.rowDanger : tone === "warning" ? ui.rowWarning : undefined}>
          {columns.map((column) => (
            <td key={column.key} className={alignClass(column)} data-label={column.header} data-primary={column.primary || undefined} data-col={column.key} data-optional={column.optional || undefined}>
              {column.render(row)}
            </td>
          ))}
        </tr>
      );
    });
  }

  return (
    <div className={`${ui.tableWrap} ${tall ? ui.tableTall : ""} ${loading && rows ? ui.refetching : ""} ${className}`} role="region" aria-label={label} aria-busy={loading} tabIndex={tall ? 0 : undefined}>
      {error && !!rows?.length && <div style={{ padding: "12px 20px 0" }}><ErrorState message={error} onRetry={onRetry} /></div>}
      <table className={`${ui.table} ${stack ? ui.stack : ""} ${compact ? ui.compactTable : ""}`}>
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr>{columns.map((column) => <th key={column.key} scope="col" className={alignClass(column)} data-col={column.key} data-optional={column.optional || undefined}>{column.heading ?? column.header}</th>)}</tr>
        </thead>
        <tbody>{body}</tbody>
      </table>
    </div>
  );
}
