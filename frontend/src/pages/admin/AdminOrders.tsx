/**
 * AdminOrders (/admin/orders): every order on the marketplace (feature: platform administration, orders). Module:
 * pages/admin. Tabs by stage, search, CSV export and OrderDetailsModal to change the status. Giving an order to a rider is
 * Delivery's work, so only they (and the Super Admin) have the button; the others read that it waits for a rider. Below about 840px of panel width each order shows as a compact card.
 * API: adminOrdersApi.list and all (need the orders permission; changes need orders:write, riders delivery:write; checked by the server).
 * ?store=greenfarm shows only GreenFarm's own orders (the "Seller" filter), which the Orders duty confirms and packs; the
 * sidebar's Orders badge opens it with ?stage=pending.
 */
import { useAdminPreferences } from "../../context/AdminPreferencesContext";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { DownloadIcon, EyeIcon, LoaderCircleIcon, ShoppingBagIcon, TruckIcon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Pagination from "../../components/admin/Pagination";
import { DeliveryStatusBadge, OrderStatusBadge, PaymentBadge } from "../../components/admin/Badge";
import { SearchInput, Select, Tabs, Toolbar } from "../../components/admin/Filters";
import OrderDetailsModal from "./components/OrderDetailsModal";
import { adminOrdersApi, type OrderStage } from "../../frontApisRoute/orders";
import type { Order } from "../../types";
import { useResource } from "../../hooks/useResource";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { adminCan } from "../../frontApisRoute/auth";
import { adminLive, ORDER_DUTIES, useLiveChanges } from "../../hooks/useLiveChanges";
import { orderStatusLabel } from "../../utils/delivery";
import { shortExpected } from "../../utils/preorders";
import { downloadCsv } from "./lib/csv";

/** GreenFarm's own store (backend config/vendorOwnership.ts GREENFARM_VENDOR_ID). */
const GREENFARM_VENDOR_ID = "000000000000000000000001";
import { date, money, number } from "./lib/format";
import ui from "../../components/admin/ui.module.css";
import styles from "./pages.module.css";
import css from "./AdminOrders.module.css";

const itemCount = (order: Order) => order.items.reduce((sum, item) => sum + item.quantity, 0);

export default function AdminOrders() {
  const { preferences } = useAdminPreferences();
  const { admin } = useAdminAuth();
  const canDeliver = adminCan(admin, "delivery:write");
  const pageSize = preferences.pageSize;
  const [params, setParams] = useSearchParams();
  const [viewing, setViewing] = useState<Order | null>(null);
  const [exporting, setExporting] = useState(false);
  const stage = (params.get("stage") ?? "") as OrderStage | "";
  const q = params.get("q") ?? "";
  const payment = (params.get("payment") ?? "") as "paid" | "unpaid" | "";
  const store = params.get("store") === "greenfarm" ? "greenfarm" : "";
  // GreenFarm's own store has a fixed ID on the server (config/vendorOwnership.ts); other sellers are filtered from their page.
  const vendor = store ? GREENFARM_VENDOR_ID : undefined;
  const page = Math.max(1, Number(params.get("page")) || 1);
  const query = { stage, q, payment, page, limit: pageSize, ...(vendor && { vendor }) };
  const orders = useResource(`admin-orders:${JSON.stringify(query)}`, () => adminOrdersApi.list(query));
  const counts = orders.data?.counts;
  // A new order, or a change made by someone else, shows within seconds; an order open in the dialog stays as it is.
  useLiveChanges(adminCan(admin, ...ORDER_DUTIES) ? adminLive(admin?._id) : null, "orders", orders.reload);

  const setFilter = (key: string, value: string) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value); else next.delete(key);
      if (key !== "page") next.delete("page");
      return next;
    }, { replace: key !== "page" });
  };

  const changed = (updated: Order) => {
    setViewing(updated);
    orders.reload();
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const rows = await adminOrdersApi.all({ stage, q, payment, ...(vendor && { vendor }) });
      downloadCsv("greenfarm-orders", ["Order", "Customer", "Email", "Phone", "Date", "Items", "Subtotal (GHS)", "Delivery (GHS)", "Tax (GHS)", "Total (GHS)", "Payment", "Status", "Delivery status", "Delivery partner", "City", "Region"],
        rows.map((order) => [order.number, order.customer.name, order.customer.email, order.customer.phone, order.createdAt, itemCount(order), order.subtotal, order.deliveryFee, order.tax, order.total,
          order.isPaid ? "Paid" : "Unpaid", order.status, order.deliveryStatus ?? "", order.deliveryPartner?.fullName ?? "", order.shippingAddress.city, order.shippingAddress.region]));
      toast.success(`Exported ${number(rows.length)} orders`);
    } catch (error) {
      toast.error(errorMessage(error, "Export failed"));
    } finally {
      setExporting(false);
    }
  };

  // Six columns that fit the panel: the order (number, date, items), customer, total with payment, status, delivery, view.
  // Below ~840px of panel width each order becomes a compact card instead (AdminOrders.module.css).
  const columns: Column<Order>[] = [
    {
      key: "order", header: "Order", primary: true, render: (order) => (
        <div className={css.stack}>
          <button type="button" className={`${styles.linkCell} ${ui.mono}`} onClick={() => setViewing(order)}>#{order.number}</button>
          <span className={css.meta}>{date(order.createdAt)} · {number(itemCount(order))} {itemCount(order) === 1 ? "item" : "items"}</span>
        </div>
      ),
    },
    {
      key: "customer", header: "Customer", render: (order) => (
        <div className={css.stack}>
          <span className={css.name}>{order.customer.name}</span>
          <span className={css.email} title={order.customer.email}>{order.customer.email}</span>
        </div>
      ),
    },
    { key: "total", header: "Total", align: "right", render: (order) => <div className={css.total}><span className={css.amount}>{money(order.total)}</span><PaymentBadge paid={order.isPaid} /></div> },
    { key: "status", header: "Status", render: (order) => <OrderStatusBadge status={orderStatusLabel(order)} compact /> },
    {
      key: "delivery", header: "Delivery", render: (order) => order.fulfilment === "pickup"
        ? <div className={css.stack}><span className={css.partner} title={order.pickup?.riderName}>{order.pickup?.riderName ?? "Customer's rider"}</span><span className={css.muted}>{order.status === "Delivered" ? "Collected" : "Customer's own rider"}</span></div>
        : order.deliveryPartner
        ? <div className={css.stack}><span className={css.partner} title={order.deliveryPartner.fullName}>{order.deliveryPartner.fullName}</span>{order.deliveryStatus ? <span><DeliveryStatusBadge status={order.deliveryStatus} /></span> : <span className={css.muted}>{order.deliveryPartner.phone}</span>}</div>
        : order.status === "Cancelled" || order.status === "Delivered" ? <span className={css.muted}>Not needed</span>
        : order.status === "Pre-ordered" ? <span className={css.muted}>{order.preorder ? `Expected ${shortExpected(order.preorder)}` : "Waiting for goods"}</span>
        : order.status === "Order Placed" ? <span className={css.muted}>Confirm first</span>
        : <div className={css.stack}>
            {!canDeliver ? <span className={css.muted}>Waiting for a rider</span> : <button type="button" className={styles.textLink} onClick={() => setViewing(order)}><TruckIcon aria-hidden="true" /> {order.deliveryStatus === "Failed Delivery" || order.deliveryStatus === "Declined" ? "Reassign" : "Assign"}</button>}
            {order.riderNotice && <span className={css.muted}>Told: no rider yet</span>}
          </div>,
    },
    {
      key: "actions", header: "", align: "right", render: (order) => (
        <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small} ${css.view}`} onClick={() => setViewing(order)} aria-label={`View order #${order.number}`}>
          <EyeIcon aria-hidden="true" /> View
        </button>
      ),
    },
  ];

  const hasFilters = Boolean(q || payment || store);
  const pagination = orders.data?.pagination;

  return (
    <>
      <PageHeader
        title="Orders"
        description={canDeliver ? "Review orders, update their status and assign deliveries." : "Review orders and update their status. The delivery team gives them to riders."}
        count={counts ? `${number(counts.all)} orders` : undefined}
        actions={
          <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={exportCsv} disabled={exporting || !pagination?.total}>
            {exporting ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <DownloadIcon aria-hidden="true" />} Export
          </button>
        }
      />

      <Panel flush>
        <Tabs label="Order stage" value={stage} onChange={(value) => setFilter("stage", value)} tabs={[
          { value: "", label: "All", count: counts?.all },
          { value: "preorders", label: "Pre-orders", count: counts?.preorders },
          { value: "pending", label: "Pending", count: counts?.pending },
          { value: "processing", label: "Processing", count: counts?.processing },
          { value: "completed", label: "Completed", count: counts?.completed },
          { value: "cancelled", label: "Cancelled", count: counts?.cancelled },
        ]} />
        <Toolbar end={hasFilters ? <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => setParams(stage ? { stage } : {})}>Clear filters</button> : undefined}>
          <SearchInput label="Search orders" placeholder="Order number, customer name or email" value={q} onChange={(value) => setFilter("q", value)} />
          <Select label="Payment" value={payment} onChange={(value) => setFilter("payment", value)} options={[{ value: "", label: "Any payment" }, { value: "paid", label: "Paid" }, { value: "unpaid", label: "Unpaid" }]} />
          <Select label="Seller" value={store} onChange={(value) => setFilter("store", value)} options={[{ value: "", label: "Every seller" }, { value: "greenfarm", label: "GreenFarm's own" }]} />
        </Toolbar>
        <DataTable
          label="Orders"
          className={css.orders}
          stack={false}
          columns={columns}
          rows={orders.data?.orders ?? null}
          rowKey={(order) => order._id}
          loading={orders.loading}
          error={orders.error}
          onRetry={orders.reload}
          empty={stage || hasFilters
            ? { icon: ShoppingBagIcon, title: "No orders match", text: "Try another stage, search or payment filter." }
            : { icon: ShoppingBagIcon, title: "No orders yet", text: "Orders appear here as soon as customers check out." }}
        />
        {pagination && <Pagination page={pagination.page} totalPages={pagination.totalPages} total={pagination.total} pageSize={pageSize} noun="orders" onChange={(next) => setFilter("page", String(next))} />}
      </Panel>

      {viewing && <OrderDetailsModal order={viewing} onClose={() => setViewing(null)} onChange={changed} />}
    </>
  );
}
