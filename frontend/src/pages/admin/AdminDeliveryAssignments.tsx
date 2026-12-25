/**
 * AdminDeliveryAssignments (/admin/delivery/assignments): the delivery office's page (feature: platform administration,
 * delivery): give orders to riders, follow every delivery, and solve the ones that failed. Module: pages/admin. The page
 * holds the filters (in the address), the chosen rows and which window is open; its parts are in pages/admin/delivery and
 * its rules in lib/deliveryPage.ts.
 *
 * Two kinds of lists share the page. "Needs a Rider" and "Failed / Issues" list orders nobody carries; every other tab
 * lists deliveries, one row per rider who got an order. The cards count everything; the tabs count what the filters leave.
 * What each duty can do (the server checks every request again): looking needs a delivery permission, giving orders to
 * riders needs delivery:write. API: deliveryAdminApi overview, activity, waiting, assignments, order, assignMany, map.
 */
import { lazy, Suspense, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CircleAlertIcon, CircleCheckBigIcon, ClipboardListIcon, TruckIcon, UsersRoundIcon, XIcon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import { Segmented, Tabs } from "../../components/admin/Filters";
import Panel from "../../components/admin/Panel";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useAdminPreferences } from "../../context/AdminPreferencesContext";
import { ghanaRegions } from "../../frontApisRoute/addresses";
import { adminCan } from "../../frontApisRoute/auth";
import { deliveryAdminApi, type DeliveryCounts, type TrackingGroup } from "../../frontApisRoute/delivery";
import { adminLive, DELIVERY_DUTIES, ORDER_DUTIES, useLiveChanges } from "../../hooks/useLiveChanges";
import { useResource } from "../../hooks/useResource";
import type { Order } from "../../types";
import AssignmentDetailsModal from "./components/AssignmentDetailsModal";
import AssignPartnerModal from "./components/AssignPartnerModal";
import OrderDetailsModal from "./components/OrderDetailsModal";
import DeliveryFilters from "./delivery/DeliveryFilters";
import DeliveryHero from "./delivery/DeliveryHero";
import FigureCards, { type FigureCard } from "./delivery/FigureCards";
import GiveOrders from "./delivery/GiveOrders";
import QuickActions, { type Quick } from "./delivery/QuickActions";
import RecentActivity from "./delivery/RecentActivity";
import TrackingTable from "./delivery/TrackingTable";
import WaitingTable from "./delivery/WaitingTable";
import { filtersFrom, INSIDE, isWaiting, tabOf, TABS, type DeliveryTab } from "./lib/deliveryPage";
import { plural } from "./lib/format";
import OrderPager from "./orders/OrderPager";
import ui from "../../components/admin/ui.module.css";
import list from "./orders/orders.module.css";
import styles from "./delivery/delivery.module.css";

const DeliveryMap = lazy(() => import("./delivery/DeliveryMap"));
/** Events beside the table; the window asks for more. */
const LATEST = 5;

function figureCards(counts: DeliveryCounts, view: DeliveryTab): FigureCard[] {
  const card = (list: DeliveryTab, rest: Omit<FigureCard, "value" | "to" | "open">): FigureCard => ({ ...rest, value: counts[list], to: `/admin/delivery/assignments?status=${list}`, open: view === list });
  return [
    card("waiting", { tone: "green", icon: ClipboardListIcon, label: "Needs a Rider", note: "Orders ready for assignment" }),
    card("open", { tone: "blue", icon: TruckIcon, label: "In Progress", note: "With a rider or on the way" }),
    card("delivered", { tone: "green", icon: CircleCheckBigIcon, label: "Delivered", note: "Completed deliveries" }),
    card("issues", { tone: "red", icon: CircleAlertIcon, label: "Failed / Issues", note: "Require review & action" }),
  ];
}

type Open = { kind: "order"; order: Order } | { kind: "assign"; order: Parameters<typeof AssignPartnerModal>[0]["order"]; from: string | null } | { kind: "delivery"; id: string } | { kind: "give"; mode: Exclude<Quick, "map"> } | { kind: "map" } | null;

export default function AdminDeliveryAssignments() {
  const { preferences } = useAdminPreferences();
  const { admin } = useAdminAuth();
  const canGive = adminCan(admin, "delivery:write");
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState<Open>(null);
  const [ids, setIds] = useState<string[]>([]);
  const close = () => setOpen(null);

  const { view, page, limit, ...narrowing } = filtersFrom(params, preferences.pageSize, ghanaRegions);
  const onlyOrders = isWaiting(view), query = JSON.stringify([view, page, limit, narrowing]);
  const orders = useResource(onlyOrders ? `delivery-orders:${query}` : null, () => deliveryAdminApi.waiting({ ...narrowing, issues: view === "issues" ? "true" : "", page, limit }));
  const deliveries = useResource(onlyOrders ? null : `deliveries:${query}`, () => deliveryAdminApi.assignments({ ...narrowing, status: view === "all" ? "" : (view as TrackingGroup), page, limit }));
  const overview = useResource("delivery-overview", deliveryAdminApi.overview);
  const activity = useResource("delivery-activity", () => deliveryAdminApi.activity(LATEST));
  const shown = onlyOrders ? orders : deliveries, counts = shown.data?.counts, pagination = shown.data?.pagination, figures = overview.data?.overview;
  const filtered = Object.values(narrowing).some(Boolean);
  // Only rows on the screen can be chosen, so nobody gives away an order they can't see.
  const chosen = (onlyOrders && orders.data?.orders.filter((order) => ids.includes(order._id)).map((order) => order._id)) || [];

  const reload = () => { shown.reload(); overview.reload(); activity.reload(); };
  // A rider's step, or an order that became ready, shows within seconds.
  useLiveChanges(adminCan(admin, ...DELIVERY_DUTIES) ? adminLive(admin?._id) : null, [...(adminCan(admin, ...ORDER_DUTIES) ? ["orders" as const] : []), "deliveries"], reload);

  const setFilter = (key: string, value: string) => {
    setIds([]);
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value); else next.delete(key);
      if (key !== "page") next.delete("page");
      return next;
    }, { replace: key !== "page" });
  };
  /** Clears what was searched and filtered; the tab and the rows per page stay. */
  const clearFilters = () => { setIds([]); setParams((current) => new URLSearchParams([...current].filter(([key]) => key === "status" || key === "rows"))); };

  const openOrder = async (id: string) => {
    try {
      setOpen({ kind: "order", order: (await deliveryAdminApi.order(id)).order });
    } catch (error) {
      toast.error(errorMessage(error, "Unable to open the order"));
    }
  };
  const inside = INSIDE[tabOf(view)];
  const empty = filtered ? { title: "Nothing matches", text: "Try another search, or clear the filters." }
    : view === "waiting" ? { title: "Every order has a rider", text: "Orders appear here as soon as they are confirmed." }
    : view === "issues" ? { title: "Nothing to solve", text: "An order a rider could not deliver comes back here for another rider." }
    : { title: "No deliveries here", text: "Open Needs a Rider to give a confirmed order to a rider." };

  return (
    <>
      <DeliveryHero rider icon={TruckIcon} title="Delivery Management" text="Assign riders, track deliveries, and resolve delivery issues." />
      {(figures || overview.loading) && <FigureCards label="Deliveries at a glance" cards={figures ? figureCards(figures.counts, view) : null} />}

      <div className={styles.columns}>
        <Panel flush className={`${list.panel} ${styles.panel}`}>
          <Tabs label="Deliveries" value={tabOf(view)} onChange={(value) => setFilter("status", value)} tabs={TABS.map((tab) => ({ ...tab, count: counts?.[tab.value] }))} />
          <DeliveryFilters filters={{ view, page, limit, ...narrowing }} sellers={figures?.sellers ?? []} onChange={setFilter} onClear={clearFilters} />
          {inside && <div className={styles.inside}><Segmented label="Show" value={view} options={inside} onChange={(value) => setFilter("status", value)} /></div>}
          {onlyOrders ? <WaitingTable rows={orders.data?.orders ?? null} loading={orders.loading} error={orders.error} onRetry={orders.reload} empty={empty} canGive={canGive} chosen={chosen} onChoose={setIds}
            onView={(order) => setOpen({ kind: "order", order })} onAssign={(order) => setOpen({ kind: "assign", order, from: null })} onAttempt={(id) => setOpen({ kind: "delivery", id })} />
            : <TrackingTable rows={deliveries.data?.assignments ?? null} loading={deliveries.loading} error={deliveries.error} onRetry={deliveries.reload} empty={empty} canGive={canGive}
              onView={(id) => setOpen({ kind: "delivery", id })} onReassign={(row) => setOpen({ kind: "assign", order: row.order!, from: row.deliveryPartner?._id ?? null })} />}
          {pagination && <OrderPager pagination={pagination} {...(onlyOrders ? {} : { noun: "delivery", many: "deliveries" })} onPage={(next) => setFilter("page", String(next))} onRows={(size) => setFilter("rows", size)} />}
        </Panel>
        <aside className={styles.aside}>
          <QuickActions canGive={canGive} waiting={figures?.counts.waiting ?? 0} issues={figures?.counts.issues ?? 0} chosen={chosen.length} onOpen={(action) => setOpen(action === "map" ? { kind: "map" } : { kind: "give", mode: action })} />
          <RecentActivity events={activity.data?.events ?? null} error={activity.error} onRetry={activity.reload} onOpen={(event) => (event.deliveryId ? setOpen({ kind: "delivery", id: event.deliveryId }) : void openOrder(event.orderId))} />
        </aside>
      </div>
      {chosen.length > 0 && (
        <div className={list.chosen} role="status"><span>{plural(chosen.length, "order")} chosen</span>
          <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setOpen({ kind: "give", mode: "bulk" })}><UsersRoundIcon aria-hidden="true" /> Assign riders</button>
          <button type="button" className={ui.iconButton} aria-label="Choose none" onClick={() => setIds([])}><XIcon aria-hidden="true" /></button></div>
      )}

      {open?.kind === "order" && <OrderDetailsModal order={open.order} onClose={close} onChange={(order) => { setOpen({ kind: "order", order }); reload(); }} />}
      {open?.kind === "assign" && <AssignPartnerModal order={open.order} currentPartnerId={open.from} onClose={close} onAssigned={() => { close(); reload(); }} />}
      {open?.kind === "delivery" && <AssignmentDetailsModal id={open.id} onClose={close} onChanged={reload} />}
      {open?.kind === "give" && <GiveOrders mode={open.mode} ids={open.mode === "bulk" ? chosen : []} filters={narrowing} onClose={close} onDone={() => { setIds([]); reload(); }} />}
      {open?.kind === "map" && <Suspense><DeliveryMap onClose={close} onOpen={(id) => setOpen({ kind: "delivery", id })} /></Suspense>}
    </>
  );
}
