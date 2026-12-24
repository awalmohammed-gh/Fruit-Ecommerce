/**
 * AdminOrders (/admin/orders): every order on the marketplace (feature: platform administration, orders). Module:
 * pages/admin. The page holds the filters (in the address), the chosen rows and which window is open; its parts are in
 * pages/admin/orders and its rules in lib/orderPage.ts.
 *
 * What each duty can do (the server checks every request again): reading needs an orders permission; confirming, packing,
 * cancelling and Create Order need orders:write; giving an order to a rider needs delivery:write.
 * API: adminOrdersApi overview (figures, sellers), list, all (export), setStatus, setStatuses, and the new-order requests.
 * ?stage=pending&store=greenfarm is where the sidebar's Orders badge leads: GreenFarm's own orders to confirm or pack.
 */
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronDownIcon, DownloadIcon, LayersIcon, LoaderCircleIcon, PackageIcon, PlusIcon, SquareCheckIcon, SquareIcon, XIcon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import ActionMenu, { type MenuAction } from "../../components/admin/ActionMenu";
import { Tabs } from "../../components/admin/Filters";
import Panel from "../../components/admin/Panel";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useAdminPreferences } from "../../context/AdminPreferencesContext";
import { adminCan } from "../../frontApisRoute/auth";
import { adminOrdersApi, type OrderTab } from "../../frontApisRoute/orders";
import { adminLive, ORDER_DUTIES, useLiveChanges } from "../../hooks/useLiveChanges";
import { useResource } from "../../hooks/useResource";
import type { Order } from "../../types";
import AssignPartnerModal from "./components/AssignPartnerModal";
import OrderDetailsModal from "./components/OrderDetailsModal";
import { downloadCsv } from "./lib/csv";
import { number, plural } from "./lib/format";
import { canTake, filtersFrom, STEPS, TABS, type OrderStep } from "./lib/orderPage";
import CreateOrder from "./orders/CreateOrder";
import OrderCards from "./orders/OrderCards";
import OrderFilters from "./orders/OrderFilters";
import OrderPager from "./orders/OrderPager";
import OrdersTable from "./orders/OrdersTable";
import StepDialog from "./orders/StepDialog";
import { STEP_ICON } from "./orders/stepIcons";
import ToConfirm from "./orders/ToConfirm";
import ui from "../../components/admin/ui.module.css";
import styles from "./orders/orders.module.css";

function saveCsv(orders: Order[]) {
  downloadCsv("greenfarm-orders", ["Order", "Seller", "Customer", "Email", "Phone", "Date", "Items", "Subtotal (GHS)", "Delivery (GHS)", "Tax (GHS)", "Total (GHS)", "Payment", "Status", "Delivery status", "Delivery partner", "City", "Region"],
    orders.map((order) => [order.number, order.vendorSnapshot?.name ?? "GreenFarm", order.customer.name, order.customer.email, order.customer.phone, order.createdAt, order.items.reduce((sum, item) => sum + item.quantity, 0),
      order.subtotal, order.deliveryFee, order.tax, order.total, order.isPaid ? "Paid" : "Unpaid", order.status, order.deliveryStatus ?? "", order.deliveryPartner?.fullName ?? "", order.shippingAddress.city, order.shippingAddress.region]));
  toast.success(`Exported ${plural(orders.length, "order")}`);
}

type Open = { kind: "view" | "assign"; order: Order } | { kind: "step"; step: OrderStep; orders: Order[]; left: number } | { kind: "create" } | null;

export default function AdminOrders() {
  const { preferences } = useAdminPreferences();
  const { admin } = useAdminAuth();
  const canChange = adminCan(admin, "orders:write"), canDeliver = adminCan(admin, "delivery:write");
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState<Open>(null);
  const [ids, setIds] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);

  const filters = filtersFrom(params, preferences.pageSize);
  const { stage, q, payment, delivery, days, vendor } = filters, narrowing = { q, payment, delivery, days, vendor };
  const orders = useResource(`admin-orders:${JSON.stringify(filters)}`, () => adminOrdersApi.list(filters));
  const overview = useResource("admin-orders-overview", adminOrdersApi.overview);
  const figures = overview.data?.overview, counts = orders.data?.counts, rows = orders.data?.orders ?? null, pagination = orders.data?.pagination;
  const filtered = Object.values(narrowing).some(Boolean);
  // Only rows on the screen can be chosen, so nobody changes an order they can't see.
  const chosen = rows?.filter((order) => ids.includes(order._id)) ?? [];

  const reload = () => { orders.reload(); overview.reload(); };
  // A new order, or a change made by someone else, shows within seconds; an order open in a window stays as it is.
  useLiveChanges(adminCan(admin, ...ORDER_DUTIES) ? adminLive(admin?._id) : null, "orders", reload);

  const setFilter = (key: string, value: string) => {
    setIds([]);
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value); else next.delete(key);
      if (key === "vendor") next.delete("store");
      if (key !== "page") next.delete("page");
      return next;
    }, { replace: key !== "page" });
  };

  /** Clears what was searched and filtered; the tab and the rows per page stay. */
  const clearFilters = () => {
    setIds([]);
    setParams((current) => new URLSearchParams([...current].filter(([key]) => key === "stage" || key === "rows")));
  };

  /** One order goes straight to its next step; cancelling asks first, because it can't be undone. */
  const takeStep = async (order: Order, step: OrderStep) => {
    if (step.status === "Cancelled") return setOpen({ kind: "step", step, orders: [order], left: 0 });
    try {
      toast.success((await adminOrdersApi.setStatus(order._id, step.status)).message);
    } catch (error) {
      toast.error(errorMessage(error, "Unable to update the order"));
    }
    reload();
  };
  const viewFirst = async () => {
    const oldest = figures!.unconfirmed.oldest!;
    if (figures!.unconfirmed.count > 1) { setIds([]); return setParams({ stage: "unconfirmed" }); }
    try {
      setOpen({ kind: "view", order: (await adminOrdersApi.get(oldest._id)).order });
    } catch (error) {
      toast.error(errorMessage(error, "Unable to open the order"));
    }
  };
  const exportAll = async () => {
    setExporting(true);
    try {
      saveCsv(await adminOrdersApi.all({ stage, ...narrowing }));
    } catch (error) {
      toast.error(errorMessage(error, "Export failed"));
    } finally {
      setExporting(false);
    }
  };

  const every = !!rows?.length && chosen.length === rows.length;
  const bulk: MenuAction[] = [
    ...(canChange ? STEPS : []).flatMap((step) => {
      const able = chosen.filter((order) => canTake(order, step.status));
      return able.length ? [{ label: `${step.many} (${number(able.length)})`, icon: STEP_ICON[step.status], danger: step.status === "Cancelled", onSelect: () => setOpen({ kind: "step", step, orders: able, left: chosen.length - able.length }) }] : [];
    }),
    ...(chosen.length ? [{ label: `Export (${number(chosen.length)})`, icon: DownloadIcon, onSelect: () => saveCsv(chosen) }] : []),
    ...(rows?.length && !every ? [{ label: "Choose every order on this page", icon: SquareCheckIcon, separated: chosen.length > 0, onSelect: () => setIds(rows.map((order) => order._id)) }] : []),
    ...(chosen.length ? [{ label: "Choose none", icon: SquareIcon, separated: every, onSelect: () => setIds([]) }] : []),
  ];
  const bulkMenu = (
    <ActionMenu label={chosen.length ? `Bulk actions for ${plural(chosen.length, "order")}` : "Bulk actions"} className={`${ui.button} ${ui.secondary}`} actions={bulk}>
      <LayersIcon aria-hidden="true" /> Bulk Actions{chosen.length > 0 && ` (${number(chosen.length)})`} <ChevronDownIcon aria-hidden="true" />
    </ActionMenu>
  );

  return (
    <>
      <header className={styles.header}>
        <span className={styles.headerIcon} aria-hidden="true"><PackageIcon /></span>
        <div>
          <h1>Orders {figures && <span>{plural(Object.values(figures.byStatus).reduce((sum, count) => sum + count, 0), "order")}</span>}</h1>
          <p>{canDeliver ? "Manage marketplace orders, payments and deliveries across all vendors." : "Manage marketplace orders across all vendors. The delivery team gives them to riders."}</p>
        </div>
        <div className={styles.headerActions}>
          <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={exportAll} disabled={exporting || !pagination?.total}>
            {exporting ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <DownloadIcon aria-hidden="true" />} Export
          </button>
          {!!rows?.length && bulkMenu}
          {canChange && <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setOpen({ kind: "create" })}><PlusIcon aria-hidden="true" /> Create Order</button>}
        </div>
      </header>

      {(figures || overview.loading) && <OrderCards overview={figures} stage={stage} />}
      {figures && <ToConfirm waiting={figures.unconfirmed} onOpen={viewFirst} />}

      <Panel flush className={styles.panel}>
        <Tabs<OrderTab | ""> label="Order stage" value={stage === "unconfirmed" ? "pending" : stage} onChange={(value) => setFilter("stage", value)}
          // Pre-orders have a page of their own, so their tab shows only when there are some.
          tabs={TABS.filter(({ value }) => value !== "preorders" || stage === "preorders" || !!counts?.preorders).map((tab) => ({ ...tab, count: counts?.[tab.value || "all"] }))} />
        <OrderFilters filters={filters} sellers={figures?.sellers ?? []} onChange={setFilter} onClear={clearFilters} />
        {stage === "unconfirmed" && <p className={styles.only}>Only orders waiting to be confirmed <button type="button" onClick={() => setFilter("stage", "pending")}><XIcon aria-hidden="true" /> Show all pending</button></p>}
        <OrdersTable rows={rows} loading={orders.loading} error={orders.error} onRetry={orders.reload} filtered={!!stage || filtered} canDeliver={canDeliver} chosen={chosen} onChoose={setIds}
          onView={(order) => setOpen({ kind: "view", order })} onAssign={(order) => setOpen({ kind: "assign", order })} onStep={takeStep} />
        {pagination && <OrderPager pagination={pagination} onPage={(page) => setFilter("page", String(page))} onRows={(size) => setFilter("rows", size)} />}
      </Panel>
      {/* The menu again, within reach while choosing rows far down the page. */}
      {chosen.length > 0 && <div className={styles.chosen} role="status"><span>{plural(chosen.length, "order")} chosen</span>{bulkMenu}<button type="button" className={ui.iconButton} aria-label="Choose none" onClick={() => setIds([])}><XIcon aria-hidden="true" /></button></div>}

      {open?.kind === "view" && <OrderDetailsModal order={open.order} onClose={() => setOpen(null)} onChange={(order) => { setOpen({ kind: "view", order }); reload(); }} />}
      {open?.kind === "assign" && <AssignPartnerModal order={open.order} currentPartnerId={open.order.deliveryPartner?._id} onClose={() => setOpen(null)} onAssigned={() => { setOpen(null); reload(); }} />}
      {open?.kind === "step" && <StepDialog step={open.step} orders={open.orders} left={open.left} onClose={() => setOpen(null)} onChanged={() => { setIds([]); reload(); }} />}
      {open?.kind === "create" && <CreateOrder onClose={() => setOpen(null)} onPlaced={(order) => { setOpen({ kind: "view", order }); reload(); }} />}
    </>
  );
}
