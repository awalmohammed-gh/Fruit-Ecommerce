/**
 * OrdersTable: the rows of the admin Orders page. Module: pages/admin/orders. Parent: AdminOrders.tsx.
 * Each row has a checkbox (for Bulk Actions), the order, customer, seller, first product, total, payment, status,
 * delivery, date, and its actions: view, and a menu with the steps the server allows (order.statusOptions). Giving an
 * order to a rider is only for the Delivery duty; everyone else reads where it stands. On a narrower panel the date goes
 * under the number and "Paid" under the total, and on tablets and phones every order is a card (orders.module.css).
 */
import { BikeIcon, CheckIcon, CopyIcon, EyeIcon, PackageIcon, ShoppingBagIcon, StoreIcon, TriangleAlertIcon, TruckIcon, UserRoundCheckIcon, type LucideIcon } from "lucide-react";
import toast from "../../../components/toast/toast";
import ActionMenu, { type MenuAction } from "../../../components/admin/ActionMenu";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import Thumb from "../../../components/admin/Thumb";
import type { Order, OrderStatus } from "../../../types";
import { orderStatusLabel } from "../../../utils/delivery";
import { date, money, number, plural, time } from "../lib/format";
import { canGetRider, canTake, deliveryText, STEPS, type DeliveryLook, type OrderStep } from "../lib/orderPage";
import { STEP_ICON } from "./stepIcons";
import styles from "./orders.module.css";

const DELIVERY_ICON: Record<Exclude<DeliveryLook, "none">, LucideIcon> = { waiting: TruckIcon, packing: PackageIcon, assigned: UserRoundCheckIcon, moving: BikeIcon, done: CheckIcon, problem: TriangleAlertIcon };
const STATUS_TONE: Record<OrderStatus, string> = {
  "Pre-ordered": "waiting", "Order Placed": "waiting", Confirmed: "working", Packed: "working", Assigned: "working", "Out for Delivery": "moving", Delivered: "done", Cancelled: "stopped",
};
const itemCount = (order: Order) => order.items.reduce((sum, item) => sum + item.quantity, 0);
/** GreenFarm's own orders; the oldest ones have no seller written on them. */
const isOwn = ({ vendorSnapshot }: Order) => !vendorSnapshot || vendorSnapshot.slug === "greenfarm";

/** Nothing is owed any more for a cancelled order, so its "Unpaid" isn't red. */
const paidTone = (order: Order) => order.isPaid ? "done" : order.status === "Cancelled" ? "plain" : "stopped";

export interface RowActions { onView: (order: Order) => void; onAssign: (order: Order) => void; onStep: (order: Order, step: OrderStep) => void }

function DeliveryCell({ order, canDeliver, onAssign }: { order: Order; canDeliver: boolean } & Pick<RowActions, "onAssign">) {
  const { look, title, detail } = deliveryText(order, date);
  if (!title) return <span className={styles.quiet}>{detail || <span aria-label="No delivery">—</span>}</span>;
  const Icon = DELIVERY_ICON[look as Exclude<DeliveryLook, "none">];
  const giveRider = canDeliver && !order.deliveryPartner && canGetRider(order);
  return (
    <div className={styles.delivery} data-look={look}>
      <Icon aria-hidden="true" />
      <div><b>{title}</b>{detail && <span>{detail}</span>}{giveRider && <button type="button" onClick={() => onAssign(order)}>Give to a rider</button>}</div>
    </div>
  );
}

interface Props extends RowActions {
  rows: Order[] | null; loading: boolean; error: string | null; onRetry: () => void; filtered: boolean; canDeliver: boolean;
  chosen: Order[]; onChoose: (ids: string[]) => void;
}

export default function OrdersTable({ rows, loading, error, onRetry, filtered, canDeliver, chosen, onChoose, onView, onAssign, onStep }: Props) {
  const ids = chosen.map((order) => order._id), every = !!rows?.length && chosen.length === rows.length;
  const actions = (order: Order): MenuAction[] => [
    { label: "View order", icon: EyeIcon, onSelect: () => onView(order) },
    ...STEPS.filter((step) => step.status !== "Cancelled" && canTake(order, step.status)).map((step) => ({ label: step.one, icon: STEP_ICON[step.status], onSelect: () => onStep(order, step) })),
    ...(canDeliver && canGetRider(order) ? [{ label: order.deliveryPartner ? "Change the rider" : "Give to a rider", icon: TruckIcon, onSelect: () => onAssign(order) }] : []),
    { label: "Copy order number", icon: CopyIcon, onSelect: () => void navigator.clipboard.writeText(order.number).then(() => toast.success(`#${order.number} copied`), () => toast.error("Your browser didn't allow copying")) },
    ...STEPS.filter((step) => step.status === "Cancelled" && canTake(order, step.status)).map((step) => ({ label: step.one, icon: STEP_ICON[step.status], danger: true, separated: true, onSelect: () => onStep(order, step) })),
  ];

  const columns: Column<Order>[] = [
    {
      key: "choose", header: "Choose",
      heading: <input type="checkbox" className={styles.check} aria-label="Choose every order on this page" checked={every} disabled={!rows?.length}
        ref={(box) => { if (box) box.indeterminate = !every && chosen.length > 0; }} onChange={() => onChoose(every ? [] : rows!.map((order) => order._id))} />,
      render: (order) => <input type="checkbox" className={styles.check} aria-label={`Choose order #${order.number}`} checked={ids.includes(order._id)}
        onChange={() => onChoose(ids.includes(order._id) ? ids.filter((id) => id !== order._id) : [...ids, order._id])} />,
    },
    {
      key: "order", header: "Order", primary: true, render: (order) => (
        <div className={styles.lines}>
          <button type="button" className={styles.number} onClick={() => onView(order)}>#{order.number}</button>
          <span className={styles.items}>{plural(itemCount(order), "item")}</span>
          <span className={styles.placed}>{date(order.createdAt, true)}</span>
        </div>
      ),
    },
    { key: "customer", header: "Customer", render: ({ customer, shippingAddress }) => <div className={styles.lines}><b title={customer.email}>{customer.name}</b><span>{customer.phone || shippingAddress.phone}</span></div> },
    {
      key: "vendor", header: "Vendor / Source", render: (order) => (
        <div className={styles.vendor} data-own={isOwn(order) ? "" : undefined}>
          <span aria-hidden="true"><StoreIcon /></span>
          <div className={styles.lines}><b>{order.vendorSnapshot?.name ?? "GreenFarm"}</b><em>{isOwn(order) ? "Own Product" : "Vendor"}</em></div>
        </div>
      ),
    },
    {
      key: "items", header: "Items", render: ({ items }) => (
        <span className={styles.picture} title={items.map((item) => `${item.quantity} × ${item.name}`).join("\n")}>
          <Thumb src={items[0]?.image ?? ""} alt={items[0]?.name ?? ""} size={48} />{items.length > 1 && <i>+{number(items.length - 1)}</i>}
        </span>
      ),
    },
    { key: "total", header: "Total", align: "right", render: (order) => <><strong className={styles.total}>{money(order.total)}</strong><small className={styles.paid} data-tone={paidTone(order)}>{order.isPaid ? "Paid" : "Unpaid"}</small></> },
    {
      key: "payment", header: "Payment", render: (order) => <span className={styles.pill} data-tone={paidTone(order)}>{order.isPaid ? <><CheckIcon aria-hidden="true" />Paid</> : <><i aria-hidden="true" />Unpaid</>}</span>,
    },
    { key: "status", header: "Order Status", render: (order) => <span className={styles.pill} data-tone={STATUS_TONE[order.status]}><i aria-hidden="true" />{orderStatusLabel(order)}</span> },
    { key: "delivery", header: "Delivery", render: (order) => <DeliveryCell order={order} canDeliver={canDeliver} onAssign={onAssign} /> },
    { key: "created", header: "Created", render: (order) => <div className={styles.lines}><span className={styles.day}>{date(order.createdAt)}</span><span>{time(order.createdAt)}</span></div> },
    {
      key: "actions", header: "Actions", render: (order) => (
        <div className={styles.actions}>
          <button type="button" className={styles.square} aria-label={`View order #${order.number}`} onClick={() => onView(order)}><EyeIcon aria-hidden="true" /></button>
          <ActionMenu className={styles.square} label={`More actions for order #${order.number}`} actions={actions(order)} />
        </div>
      ),
    },
  ];

  return (
    <DataTable label="Orders" className={styles.table} stack={false} columns={columns} rows={rows} rowKey={(order) => order._id} loading={loading} error={error} onRetry={onRetry}
      empty={filtered ? { icon: ShoppingBagIcon, title: "No orders match", text: "Try another tab, or clear the filters." }
        : { icon: ShoppingBagIcon, title: "No orders yet", text: "Orders appear here as soon as customers check out." }} />
  );
}
