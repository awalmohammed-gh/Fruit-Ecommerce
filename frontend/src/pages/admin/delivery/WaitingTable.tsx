/**
 * WaitingTable: the orders without a rider on Delivery Assignments (Needs a Rider, Failed / Issues). Module:
 * pages/admin/delivery. An order that came back from a rider has a red edge and says who tried and why. Staff who may
 * give orders to riders get a checkbox per row and Assign; an order the customer's own rider collects says Hand over
 * instead, because it needs that rider's code. Everyone can open the order.
 */
import { EyeIcon, HistoryIcon, PackageCheckIcon, TruckIcon, UserPlusIcon } from "lucide-react";
import ActionMenu, { type MenuAction } from "../../../components/admin/ActionMenu";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import type { WaitingOrder } from "../../../frontApisRoute/delivery";
import { failedBefore, waitingState } from "../lib/deliveryPage";
import { AmountCell, OrderCell, PickupCell, PlaceCell, StatusPill } from "./cells";
import { call, copyNumber } from "./rowActions";
import list from "../orders/orders.module.css";
import styles from "./delivery.module.css";

interface Props {
  rows: WaitingOrder[] | null; loading: boolean; error: string | null; onRetry: () => void; empty: { title: string; text: string };
  canGive: boolean; chosen: string[]; onChoose: (ids: string[]) => void;
  onView: (order: WaitingOrder) => void; onAssign: (order: WaitingOrder) => void; onAttempt: (deliveryId: string) => void;
}

export default function WaitingTable({ rows, loading, error, onRetry, empty, canGive, chosen, onChoose, onView, onAssign, onAttempt }: Props) {
  const able = rows?.filter((order) => order.fulfilment !== "pickup").map((order) => order._id) ?? [];
  const every = !!able.length && able.every((id) => chosen.includes(id));
  const actions = (order: WaitingOrder): MenuAction[] => [
    { label: "View order", icon: EyeIcon, onSelect: () => onView(order) },
    ...(order.lastAttempt ? [{ label: "What went wrong", icon: HistoryIcon, onSelect: () => onAttempt(order.lastAttempt!._id) }] : []),
    ...(order.shippingAddress.phone || order.customer.phone ? [call("Call the customer", order.shippingAddress.phone || order.customer.phone)] : []),
    copyNumber(order.number),
  ];

  const columns: Column<WaitingOrder>[] = [
    ...(canGive ? [{
      key: "choose", header: "Choose",
      heading: <input type="checkbox" className={list.check} aria-label="Choose every order on this page" checked={every} disabled={!able.length}
        ref={(box: HTMLInputElement | null) => { if (box) box.indeterminate = !every && chosen.length > 0; }} onChange={() => onChoose(every ? [] : able)} />,
      render: (order: WaitingOrder) => order.fulfilment !== "pickup" && <input type="checkbox" className={list.check} aria-label={`Choose order #${order.number}`} checked={chosen.includes(order._id)}
        onChange={() => onChoose(chosen.includes(order._id) ? chosen.filter((id) => id !== order._id) : [...chosen, order._id])} />,
    }] : []),
    { key: "order", header: "Order Details", primary: true, render: (order) => <OrderCell number={order.number} at={order.createdAt} customer={order.customer.name} trip={order.trip} onOpen={() => onView(order)} /> },
    { key: "from", header: "Collect From", render: (order) => <PickupCell from={order.pickupFrom} /> },
    { key: "to", header: "Delivery To", render: (order) => <PlaceCell to={order.shippingAddress} /> },
    { key: "amount", header: "Amount", render: (order) => <AmountCell {...order} /> },
    {
      key: "status", header: "Status", render: (order) => {
        const { label, look } = waitingState(order);
        return <div className={list.lines}><StatusPill look={look}>{label}</StatusPill>
          {order.fulfilment === "pickup" ? <span>{order.pickup?.riderName}</span> : order.lastAttempt ? <span title={`${order.lastAttempt.rider}: ${order.lastAttempt.reason}`}>{order.lastAttempt.reason || order.lastAttempt.rider}</span>
            : order.riderNotice && <span>Customer told: no rider yet</span>}</div>;
      },
    },
    {
      key: "actions", header: "Action", render: (order) => (
        <div className={list.actions}>
          {canGive && (order.fulfilment === "pickup"
            ? <button type="button" className={styles.assign} data-long="" onClick={() => onView(order)} title="Hand over" aria-label={`Hand over order #${order.number}`}><PackageCheckIcon aria-hidden="true" />Hand over</button>
            : <button type="button" className={styles.assign} onClick={() => onAssign(order)} aria-label={`Assign a rider to order #${order.number}`}><UserPlusIcon aria-hidden="true" />Assign</button>)}
          <button type="button" className={list.square} aria-label={`View order #${order.number}`} onClick={() => onView(order)}><EyeIcon aria-hidden="true" /></button>
          <ActionMenu className={list.square} label={`More actions for order #${order.number}`} actions={actions(order)} />
        </div>
      ),
    },
  ];
  return <DataTable label="Orders that need a rider" className={styles.table} stack={false} columns={columns} rows={rows} rowKey={(order) => order._id} loading={loading} error={error} onRetry={onRetry}
    rowTone={(order) => (failedBefore(order) ? "danger" : undefined)} empty={{ icon: TruckIcon, ...empty }} />;
}
