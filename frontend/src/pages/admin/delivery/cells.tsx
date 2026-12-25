/**
 * The cells both tables of Delivery Assignments share: the order, where it is collected, where it goes, the money and
 * the status. Module: pages/admin/delivery (WaitingTable, TrackingTable, GiveOrders).
 */
import { MapPinIcon, StoreIcon, UserRoundIcon } from "lucide-react";
import type { OrderAddress, PickupPoint } from "../../../types";
import { date, money } from "../lib/format";
import { paymentNote } from "../lib/deliveryPage";
import list from "../orders/orders.module.css";
import styles from "./delivery.module.css";

export function OrderCell({ number, at, customer, trip, onOpen }: { number: string; at?: string | undefined; customer: string; trip?: string | null | undefined; onOpen: () => void }) {
  return (
    <div className={list.lines}>
      <button type="button" className={`${list.number} ${styles.number}`} onClick={onOpen}>#{number}</button>
      {at && <span>{date(at, true)}</span>}
      <span className={styles.customer}><UserRoundIcon aria-hidden="true" />{customer}</span>
      {trip && <em className={styles.trip} title="The customer bought from several sellers. One rider collects every part and brings them together.">Goes with other parts</em>}
    </div>
  );
}

/** GreenFarm's own orders leave the main store; a seller's are collected at the seller's. */
export function PickupCell({ from }: { from: PickupPoint | null | undefined }) {
  return (
    <div className={styles.place} data-seller={from ? "" : undefined}>
      <StoreIcon aria-hidden="true" />
      <div className={list.lines}><b>{from?.name ?? "GreenFarm"}</b><span>{from ? [from.city, from.region].filter(Boolean).join(", ") || "Vendor store" : "Main store"}</span></div>
    </div>
  );
}

export function PlaceCell({ to }: { to: Pick<OrderAddress, "city" | "region"> }) {
  return <div className={styles.place}><MapPinIcon aria-hidden="true" /><div className={list.lines}><b>{to.city}</b><span>{to.region}</span></div></div>;
}

export function AmountCell(order: { total: number; isPaid: boolean; payment?: { method: string } | null | undefined }) {
  const { label, paid } = paymentNote({ isPaid: order.isPaid, payment: order.payment ?? null });
  return <div className={list.lines}><strong className={list.total}>{money(order.total)}</strong><em className={styles.chip} data-paid={paid || undefined}>{label}</em></div>;
}

export function StatusPill({ look, children }: { look: string; children: string }) {
  return <span className={list.pill} data-tone={look}><i aria-hidden="true" />{children}</span>;
}
