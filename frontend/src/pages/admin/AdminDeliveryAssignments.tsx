/**
 * AdminDeliveryAssignments (/admin/delivery/assignments): the orders that need a rider, every delivery partners are
 * carrying and how each one ended (feature: platform administration, delivery). Module: pages/admin. Tabs by status,
 * search, refreshed every few seconds while visible. "Needs a rider" (?status=waiting) lists confirmed orders nobody
 * carries, to assign here or, when the customer sends their own rider, to hand over: delivery staff don't need the
 * Orders page. AssignmentDetailsModal shows one delivery and lets the admin reassign it.
 * API: deliveryAdminApi.assignments and waiting (need a delivery permission; assigning needs delivery:write).
 */
import { useAdminPreferences } from "../../context/AdminPreferencesContext";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { EyeIcon, PackageCheckIcon, RouteIcon, TruckIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Pagination from "../../components/admin/Pagination";
import { DeliveryStatusBadge, OrderStatusBadge } from "../../components/admin/Badge";
import { SearchInput, Tabs, Toolbar } from "../../components/admin/Filters";
import AssignmentDetailsModal from "./components/AssignmentDetailsModal";
import AssignPartnerModal from "./components/AssignPartnerModal";
import OrderDetailsModal from "./components/OrderDetailsModal";
import { deliveryAdminApi, type Assignment, type TrackingGroup } from "../../frontApisRoute/delivery";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { adminCan } from "../../frontApisRoute/auth";
import type { Order } from "../../types";
import { useResource } from "../../hooks/useResource";
import { adminLive, DELIVERY_DUTIES, ORDER_DUTIES, useLiveChanges } from "../../hooks/useLiveChanges";
import { date, money, number, relativeDate, time } from "./lib/format";
import ui from "../../components/admin/ui.module.css";
import styles from "./pages.module.css";


// Live view of every delivery partners are carrying, and how each one ended.
export default function AdminDeliveryAssignments() {
  const { preferences } = useAdminPreferences();
  const pageSize = preferences.pageSize;
  const [params, setParams] = useSearchParams();
  const [viewing, setViewing] = useState<string | null>(null);
  const [viewingOrder, setViewingOrder] = useState<Order | null>(null);
  const [assigning, setAssigning] = useState<Order | null>(null);
  const { admin } = useAdminAuth();
  const canWrite = adminCan(admin, "delivery:write");
  const tab = (params.get("status") ?? "") as TrackingGroup | "waiting" | "";
  const needsRider = tab === "waiting", status = tab === "waiting" ? "" : tab;
  const q = params.get("q") ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  // The other list is asked for as well, for the numbers on the tabs.
  const query = { status, q: needsRider ? "" : q, page: needsRider ? 1 : page, limit: pageSize };
  const assignments = useResource(`assignments:${JSON.stringify(query)}`, () => deliveryAdminApi.assignments(query));
  const waitingPage = needsRider ? page : 1;
  const waiting = useResource(`needs-rider:${waitingPage}:${pageSize}`, () => deliveryAdminApi.waiting(waitingPage, pageSize));
  const counts = assignments.data?.counts;
  const reload = () => { assignments.reload(); waiting.reload(); };

  // Partners update deliveries from the road, so keep the table current: both lists load again within seconds of a
  // rider's step or an order becoming ready, and only then (this replaces reloading both every 30 seconds).
  useLiveChanges(adminCan(admin, ...DELIVERY_DUTIES) ? adminLive(admin?._id) : null,
    [...(adminCan(admin, ...ORDER_DUTIES) ? ["orders" as const] : []), "deliveries"], reload);

  const setFilter = (key: string, value: string) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== "page") next.delete("page");
    return next;
  }, { replace: key !== "page" });

  const columns: Column<Assignment>[] = [
    { key: "order", header: "Order ID", primary: true, render: (row) => <button type="button" className={`${styles.linkCell} ${ui.mono}`} onClick={() => setViewing(row._id)}>#{row.order?.number ?? "N/A"}</button> },
    { key: "customer", header: "Customer", render: (row) => <span className={ui.cellPrimary}>{row.order?.customer.name ?? "N/A"}</span> },
    { key: "partner", header: "Delivery partner", render: (row) => row.deliveryPartner ? <div className={ui.cellStack}><span>{row.deliveryPartner.fullName}</span><span className={ui.cellSecondary}>{row.deliveryPartner.phone}</span></div> : "N/A" },
    { key: "destination", header: "Destination", render: (row) => row.order ? <div className={ui.cellStack}><span>{row.order.shippingAddress.city}</span><span className={ui.cellSecondary}>{row.order.shippingAddress.region}</span></div> : "N/A" },
    { key: "assigned", header: "Assigned", render: (row) => <div className={ui.cellStack}><span className={ui.num}>{date(row.assignedAt)}</span><span className={ui.cellSecondary}>{time(row.assignedAt)}</span></div> },
    { key: "status", header: "Current status", render: (row) => <DeliveryStatusBadge status={row.status} /> },
    { key: "updated", header: "Last updated", render: (row) => <div className={ui.cellStack}><span>{relativeDate(row.updatedAt)}</span><span className={ui.cellSecondary}>{time(row.updatedAt)}</span></div> },
    { key: "actions", header: "", align: "right", render: (row) => <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => setViewing(row._id)}><EyeIcon aria-hidden="true" /> View</button> },
  ];

  const waitingColumns: Column<Order>[] = [
    { key: "order", header: "Order ID", primary: true, render: (order) => <div className={ui.cellStack}><button type="button" className={`${styles.linkCell} ${ui.mono}`} onClick={() => setViewingOrder(order)}>#{order.number}</button><span className={ui.cellSecondary}>{date(order.createdAt)}</span></div> },
    { key: "customer", header: "Customer", render: (order) => <div className={ui.cellStack}><span className={ui.cellPrimary}>{order.customer.name}</span><span className={ui.cellSecondary}>{order.shippingAddress.phone || order.customer.phone}</span></div> },
    { key: "from", header: "Collect from", render: (order) => <div className={ui.cellStack}><span>{order.pickupFrom?.name ?? "GreenFarm"}</span>{order.pickupFrom && <span className={ui.cellSecondary}>{[order.pickupFrom.city, order.pickupFrom.region].filter(Boolean).join(", ")}</span>}</div> },
    { key: "to", header: "Deliver to", render: (order) => order.fulfilment === "pickup" ? <div className={ui.cellStack}><span>Customer's own rider</span><span className={ui.cellSecondary}>{order.pickup?.riderName}</span></div>
      : <div className={ui.cellStack}><span>{order.shippingAddress.city}</span><span className={ui.cellSecondary}>{order.shippingAddress.region}</span></div> },
    { key: "total", header: "To collect", align: "right", render: (order) => <strong className={ui.num}>{money(order.total)}</strong> },
    { key: "state", header: "Status", render: (order) => <div className={ui.cellStack}><span>{order.deliveryStatus === "Failed Delivery" || order.deliveryStatus === "Declined" ? <DeliveryStatusBadge status={order.deliveryStatus} /> : <OrderStatusBadge status={order.status} />}</span>{order.riderNotice && <span className={ui.cellSecondary}>Customer told: no rider yet</span>}</div> },
    { key: "actions", header: "", align: "right", render: (order) => <div className={ui.actions}>
      {canWrite && (order.fulfilment === "pickup"
        ? <button type="button" className={`${ui.button} ${ui.primary} ${ui.small}`} onClick={() => setViewingOrder(order)} aria-label={`Hand over order #${order.number}`}><PackageCheckIcon aria-hidden="true" /> Hand over</button>
        : <button type="button" className={`${ui.button} ${ui.primary} ${ui.small}`} onClick={() => setAssigning(order)} aria-label={`Assign a rider to order #${order.number}`}><TruckIcon aria-hidden="true" /> Assign</button>)}
      <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => setViewingOrder(order)} aria-label={`View order #${order.number}`}><EyeIcon aria-hidden="true" /> View</button>
    </div> },
  ];

  const pagination = needsRider ? waiting.data?.pagination : assignments.data?.pagination;
  const inProgress = counts ? counts.assigned + counts["picked-up"] + counts["on-the-way"] : undefined;
  return (
    <>
      <PageHeader title="Delivery assignments" description="Give confirmed orders to riders, and follow every delivery until it is handed over."
        count={inProgress !== undefined ? `${number(inProgress)} in progress` : undefined} />

      <Panel flush>
        <Tabs label="Delivery status" value={tab} onChange={(value) => setFilter("status", value)} tabs={[
          { value: "waiting", label: "Needs a rider", count: waiting.data?.pagination.total },
          { value: "", label: "All deliveries", count: counts?.all },
          { value: "assigned", label: "Assigned", count: counts?.assigned },
          { value: "picked-up", label: "Picked Up", count: counts?.["picked-up"] },
          { value: "on-the-way", label: "On The Way", count: counts?.["on-the-way"] },
          { value: "delivered", label: "Delivered", count: counts?.delivered },
          { value: "failed", label: "Failed", count: counts?.failed },
          { value: "closed", label: "Reassigned / cancelled", count: counts?.closed },
        ]} />
        {needsRider ? <DataTable label="Orders that need a rider" columns={waitingColumns} rows={waiting.data?.orders ?? null} rowKey={(order) => order._id}
          loading={waiting.loading && !waiting.data} error={waiting.error} onRetry={waiting.reload}
          rowTone={(order) => (order.deliveryStatus === "Failed Delivery" || order.deliveryStatus === "Declined" ? "danger" : undefined)}
          empty={{ icon: TruckIcon, title: "Every order has a rider", text: "Orders appear here as soon as they are confirmed." }} />
        : <><Toolbar end={q ? <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => setFilter("q", "")}>Clear search</button> : undefined}>
          <SearchInput label="Search deliveries" placeholder="Order number, customer or partner" value={q} onChange={(value) => setFilter("q", value)} />
        </Toolbar>
        <DataTable label="Delivery assignments" columns={columns} rows={assignments.data?.assignments ?? null} rowKey={(row) => row._id}
          loading={assignments.loading && !assignments.data} error={assignments.error} onRetry={assignments.reload}
          rowTone={(row) => (row.status === "Failed Delivery" || row.status === "Declined" ? "danger" : undefined)}
          empty={status || q ? { icon: RouteIcon, title: "No deliveries match", text: "Try another status or search." }
            : { icon: RouteIcon, title: "No deliveries yet", text: "Open Needs a rider to give a confirmed order to a delivery partner." }} /></>}
        {pagination && <Pagination page={pagination.page} totalPages={pagination.totalPages} total={pagination.total} pageSize={pageSize} noun={needsRider ? "orders" : "deliveries"} onChange={(next) => setFilter("page", String(next))} />}
      </Panel>

      {viewing && <AssignmentDetailsModal id={viewing} onClose={() => setViewing(null)} onChanged={reload} />}
      {viewingOrder && <OrderDetailsModal order={viewingOrder} onClose={() => setViewingOrder(null)} onChange={(order) => { setViewingOrder(order); reload(); }} />}
      {assigning && <AssignPartnerModal order={assigning} onClose={() => setAssigning(null)} onAssigned={() => { setAssigning(null); reload(); }} />}
    </>
  );
}
