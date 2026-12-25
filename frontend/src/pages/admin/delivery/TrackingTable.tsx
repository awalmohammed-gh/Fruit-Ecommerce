/**
 * TrackingTable: the deliveries on Delivery Assignments (All Deliveries, Assigned, ... Delivered): who has each order,
 * from where to where, the money and how far it is. Module: pages/admin/delivery. Staff who may give orders to riders
 * can give one that is still open to another rider.
 */
import { EyeIcon, PhoneIcon, RepeatIcon, RouteIcon } from "lucide-react";
import ActionMenu, { type MenuAction } from "../../../components/admin/ActionMenu";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import type { Assignment } from "../../../frontApisRoute/delivery";
import { deliveryStatusLabel } from "../../../utils/delivery";
import { timeAgo } from "../../../utils/actionCenter";
import { canReassign, DELIVERY_LOOK, initials } from "../lib/deliveryPage";
import { date } from "../lib/format";
import { AmountCell, OrderCell, PlaceCell, StatusPill } from "./cells";
import { call, copyNumber } from "./rowActions";
import list from "../orders/orders.module.css";
import styles from "./delivery.module.css";

interface Props {
  rows: Assignment[] | null; loading: boolean; error: string | null; onRetry: () => void; empty: { title: string; text: string };
  canGive: boolean; onView: (id: string) => void; onReassign: (row: Assignment) => void;
}

export default function TrackingTable({ rows, loading, error, onRetry, empty, canGive, onView, onReassign }: Props) {
  const actions = (row: Assignment): MenuAction[] => [
    { label: "View delivery", icon: EyeIcon, onSelect: () => onView(row._id) },
    ...(canGive && canReassign(row) ? [{ label: "Give to another rider", icon: RepeatIcon, onSelect: () => onReassign(row) }] : []),
    ...(row.deliveryPartner ? [call("Call the rider", row.deliveryPartner.phone)] : []),
    ...(row.order ? [copyNumber(row.order.number)] : []),
  ];
  const columns: Column<Assignment>[] = [
    { key: "order", header: "Order Details", primary: true, render: (row) => row.order
      ? <OrderCell number={row.order.number} at={row.order.createdAt} customer={row.order.customer.name} trip={row.order.trip} onOpen={() => onView(row._id)} /> : "Order no longer exists" },
    { key: "rider", header: "Rider", render: ({ deliveryPartner: rider }) => rider ? (
      <div className={styles.rider}><span className={styles.face} aria-hidden="true">{initials(rider.fullName)}</span>
        <div className={list.lines}><b>{rider.fullName}</b><span className={styles.customer}><PhoneIcon aria-hidden="true" />{rider.phone}</span></div></div>) : "Unknown rider" },
    { key: "to", header: "Delivery To", render: (row) => row.order && <PlaceCell to={row.order.shippingAddress} /> },
    { key: "amount", header: "Amount", render: (row) => row.order && <AmountCell {...row.order} /> },
    { key: "status", header: "Status", render: (row) => (
      <div className={list.lines}><StatusPill look={DELIVERY_LOOK[row.status]}>{deliveryStatusLabel(row.status)}</StatusPill>
        <span title={date(row.updatedAt, true)}>{row.failureReason || timeAgo(row.updatedAt)}</span></div>) },
    { key: "actions", header: "Action", render: (row) => (
      <div className={list.actions}>
        {canGive && canReassign(row) && <button type="button" className={styles.assign} data-quiet="" data-long="" onClick={() => onReassign(row)} title="Reassign" aria-label={`Give order #${row.order!.number} to another rider`}><RepeatIcon aria-hidden="true" />Reassign</button>}
        <button type="button" className={list.square} aria-label={`View delivery of order #${row.order?.number ?? ""}`} onClick={() => onView(row._id)}><EyeIcon aria-hidden="true" /></button>
        <ActionMenu className={list.square} label={`More actions for order #${row.order?.number ?? ""}`} actions={actions(row)} />
      </div>) },
  ];
  return <DataTable label="Deliveries" className={styles.table} stack={false} columns={columns} rows={rows} rowKey={(row) => row._id} loading={loading} error={error} onRetry={onRetry}
    rowTone={(row) => (DELIVERY_LOOK[row.status] === "stopped" ? "danger" : undefined)} empty={{ icon: RouteIcon, ...empty }} />;
}
