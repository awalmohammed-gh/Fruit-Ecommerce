/**
 * PreordersTable: one row per selling option on pre-order. Module: pages/admin/preorders. Parent: AdminPreorders.tsx.
 * Each row has a checkbox (for Bulk Actions), the product, its seller, how much of it is reserved, the price, the last day
 * to order, the expected arrival, the status, View, and a menu of what this person may do (actionsFor, from the page).
 * On a narrower panel the two dates share a column, and on tablets and phones every listing is a card (preorders.module.css).
 */
import { CalendarClockIcon, CalendarDaysIcon, EyeIcon, StoreIcon, TriangleAlertIcon, TruckIcon } from "lucide-react";
import ActionMenu, { type MenuAction } from "../../../components/admin/ActionMenu";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import Thumb from "../../../components/admin/Thumb";
import type { ListingStatus, PlatformPreorderOption } from "../../../frontApisRoute/preorders";
import { money, number } from "../lib/format";
import { day, dayRange, percentTaken, rowKey, statusText } from "../lib/preorderPage";
import shared from "../orders/orders.module.css";
import styles from "./preorders.module.css";

const TONE: Record<ListingStatus, string> = { open: "done", waiting: "working", late: "waiting", closed: "plain" };

export function StatusPill({ option }: { option: PlatformPreorderOption }) {
  const { label, reason } = statusText(option);
  return (
    <div className={styles.status}>
      <span className={shared.pill} data-tone={TONE[option.status]}>{option.status === "late" ? <TriangleAlertIcon aria-hidden="true" /> : <i aria-hidden="true" />}{label}</span>
      {reason && <small>{reason}</small>}
    </div>
  );
}

/** "64 / 200" over a bar, with the percentage beside it. */
export function Reservations({ option }: { option: PlatformPreorderOption }) {
  const taken = percentTaken(option);
  return (
    <div className={styles.taken}>
      <b>{number(option.reserved)} / {number(option.limit)}</b>
      <span className={styles.bar} aria-hidden="true"><i style={{ width: `${taken}%` }} /></span>
      <span className={styles.percent}>{taken}%</span>
    </div>
  );
}

export function SellerCell({ seller }: { seller: PlatformPreorderOption["seller"] }) {
  if (!seller) return <span className={shared.quiet}>Seller removed</span>;
  return (
    <div className={shared.vendor} data-own={seller.own ? "" : undefined}>
      <span aria-hidden="true"><StoreIcon /></span>
      <div className={shared.lines}><b>{seller.name}</b><em className={seller.own ? undefined : styles.vendorTag}>{seller.own ? "Own Product" : "Vendor"}</em></div>
    </div>
  );
}

interface Props {
  rows: PlatformPreorderOption[] | null; loading: boolean; error: string | null; onRetry: () => void; filtered: boolean;
  chosen: PlatformPreorderOption[]; onChoose: (keys: string[]) => void;
  onView: (option: PlatformPreorderOption) => void; actionsFor: (option: PlatformPreorderOption) => MenuAction[];
}

export default function PreordersTable({ rows, loading, error, onRetry, filtered, chosen, onChoose, onView, actionsFor }: Props) {
  const keys = chosen.map(rowKey), every = !!rows?.length && chosen.length === rows.length;
  const title = (option: PlatformPreorderOption) => `${option.name}, ${option.label}`;
  const columns: Column<PlatformPreorderOption>[] = [
    {
      key: "choose", header: "Choose",
      heading: <input type="checkbox" className={shared.check} aria-label="Choose every listing on this page" checked={every} disabled={!rows?.length}
        ref={(box) => { if (box) box.indeterminate = !every && chosen.length > 0; }} onChange={() => onChoose(every ? [] : rows!.map(rowKey))} />,
      render: (option) => <input type="checkbox" className={shared.check} aria-label={`Choose ${title(option)}`} checked={keys.includes(rowKey(option))}
        onChange={() => onChoose(keys.includes(rowKey(option)) ? keys.filter((key) => key !== rowKey(option)) : [...keys, rowKey(option)])} />,
    },
    {
      key: "product", header: "Product", primary: true, render: (option) => (
        <div className={styles.product}>
          <Thumb src={option.image} size={48} />
          <div className={shared.lines}><button type="button" className={styles.name} onClick={() => onView(option)}>{option.name}</button><span>{option.label}</span></div>
        </div>
      ),
    },
    { key: "seller", header: "Seller", render: ({ seller }) => <SellerCell seller={seller} /> },
    { key: "reservations", header: "Reservations", render: (option) => <Reservations option={option} /> },
    { key: "price", header: "Price", render: (option) => <strong className={shared.total}>{money(option.price)}</strong> },
    { key: "deadline", header: "Order Deadline", render: (option) => <span className={styles.when}><CalendarDaysIcon aria-hidden="true" /><span><small>Order by </small>{day(option.closesAt)}</span></span> },
    {
      key: "arrival", header: "Expected Arrival", render: (option) => (
        <span className={styles.when}><TruckIcon aria-hidden="true" /><span><small>Arrives </small>{dayRange(option.expectedFrom, option.expectedTo)}<small className={styles.orderBy}>Order by {day(option.closesAt)}</small></span></span>
      ),
    },
    { key: "status", header: "Status", render: (option) => <StatusPill option={option} /> },
    {
      key: "actions", header: "Actions", render: (option) => (
        <div className={shared.actions}>
          <button type="button" className={styles.view} aria-label={`View ${title(option)}`} onClick={() => onView(option)}><EyeIcon aria-hidden="true" /><span>View</span></button>
          <ActionMenu className={shared.square} label={`More actions for ${title(option)}`} actions={actionsFor(option)} />
        </div>
      ),
    },
  ];
  return (
    <DataTable label="Listings on pre-order" className={styles.table} stack={false} columns={columns} rows={rows} rowKey={rowKey} loading={loading} error={error} onRetry={onRetry}
      empty={filtered ? { icon: CalendarClockIcon, title: "No listings match", text: "Try another tab, or clear the filters." }
        : { icon: CalendarClockIcon, title: "Nothing on pre-order", text: "Products that take orders before their goods arrive appear here." }} />
  );
}
