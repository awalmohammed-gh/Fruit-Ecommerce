/**
 * RecentOrders: the newest orders on the marketplace, each opening in the order window. Module: pages/admin/dashboard.
 * Props: operator, version (asks again when it changes), onChange (an order was changed in the window).
 * API: adminOrdersApi.list (orders:read; the dashboard shows this only to operators who have it).
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRightIcon, EyeIcon, ShoppingBagIcon } from "lucide-react";
import { OrderStatusBadge, PaymentBadge } from "../../../components/admin/Badge";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import Panel from "../../../components/admin/Panel";
import { adminOrdersApi } from "../../../frontApisRoute/orders";
import { useResource } from "../../../hooks/useResource";
import type { Order } from "../../../types";
import OrderDetailsModal from "../components/OrderDetailsModal";
import { date, money } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "./dashboard.module.css";

export default function RecentOrders({ operator, version, onChange }: { operator: string; version: number; onChange: () => void }) {
  const recent = useResource(`recent-orders:${operator}:${version}`, () => adminOrdersApi.list({ limit: 6 }), operator);
  const [viewing, setViewing] = useState<Order | null>(null);
  const columns: Column<Order>[] = [
    { key: "id", header: "Order", primary: true, render: (order) => <button type="button" className={styles.orderLink} onClick={() => setViewing(order)}>#{order.number}</button> },
    { key: "customer", header: "Customer", render: (order) => <div className={ui.cellStack}><span className={ui.cellPrimary}>{order.customer.name}</span><span className={ui.cellSecondary}>{date(order.createdAt)}</span></div> },
    { key: "amount", header: "Amount", align: "right", render: (order) => <strong className={ui.num}>{money(order.total)}</strong> },
    { key: "payment", header: "Payment", render: (order) => <PaymentBadge paid={order.isPaid} /> },
    { key: "status", header: "Status", render: (order) => <OrderStatusBadge status={order.status} /> },
    { key: "actions", header: "", align: "right", render: (order) => <button type="button" className={ui.iconButton} aria-label={`View order #${order.number}`} onClick={() => setViewing(order)}><EyeIcon aria-hidden="true" /></button> },
  ];
  return (
    <Panel flush id="recent-orders" icon={ShoppingBagIcon} title="Recent orders" description="The latest orders on the marketplace" className={`${styles.panel} ${styles.orders}`}
      actions={<Link to="/admin/orders" className={styles.more}>View all orders <ArrowRightIcon aria-hidden="true" /></Link>}>
      <DataTable label="Recent orders" columns={columns} rows={recent.data?.orders ?? null} rowKey={(order) => order._id}
        loading={recent.loading} error={recent.error} onRetry={recent.reload} skeletonRows={6}
        empty={{ icon: ShoppingBagIcon, title: "No orders yet", text: "New orders will appear here as customers check out." }} />
      {viewing && <OrderDetailsModal order={viewing} onClose={() => setViewing(null)} onChange={(updated) => { setViewing(updated); onChange(); }} />}
    </Panel>
  );
}
