/**
 * Admin home page (/admin/dashboard), for every operator: each part shows only to people in charge of it, so someone in
 * Finance has a finance dashboard and someone in Delivery a delivery dashboard (lib/staffJobs.ts). The Super Admin sees
 * the whole marketplace. Parts: the operator's own pages as tiles (components/StaffPages), the finance summary
 * (components/FinanceSummary), the marketplace overview, the order summary, revenue chart, recent orders and products that need
 * restocking. Feature: platform administration.
 * Data comes from the admin order endpoints and the GreenFarm catalogue management list. Each panel loads on
 * its own and has its own loading, error and empty states.
 * The restocking panel appears only for admins with catalogue access, and the Restock button only with
 * catalog:write. These checks only hide controls; the server enforces the same permissions.
 * Phase 14 (platform administration): the page opens with the marketplace overview (components/MarketplaceOverview):
 * gross marketplace sales beside GreenFarm's own revenue, orders, customers, sellers, catalogue, delivery performance
 * and recent administrative activity, each block only for operators whose permissions cover it. It replaces the four
 * key-figure cards, whose "Total revenue" counted every seller's orders as GreenFarm's revenue. The sales chart is
 * labelled as marketplace sales for the same reason.
 * Below Marketplace sales come "Needs Your Attention" (components/dashboard/ActionCenter.tsx: the operator's own
 * duties' work, pending, in progress and recently attended to, GET /api/admin/overview/attention), then Recent activity
 * (components/MarketplaceOverview RecentActivity), then the recent orders.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRightIcon, EyeIcon, FileTextIcon, PackageCheckIcon, PlusIcon, ShoppingBagIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import { Delta, MiniStat, MiniStatRow } from "../../components/admin/StatCard";
import DataTable, { type Column } from "../../components/admin/DataTable";
import RevenueChart from "../../components/admin/RevenueChart";
import Thumb from "../../components/admin/Thumb";
import { OrderStatusBadge, PaymentBadge, StockBadge } from "../../components/admin/Badge";
import { Segmented } from "../../components/admin/Filters";
import { EmptyState, ErrorState, Notice } from "../../components/admin/States";
import { productsApi, type AdminProduct } from "../../frontApisRoute/products";
import { adminOrdersApi } from "../../frontApisRoute/orders";
import { platformAdminApi } from "../../frontApisRoute/platformAdmin";
import type { Order } from "../../types";
import { optionRows } from "../../utils/sellingOptions";
import { stockFilter } from "./lib/stock";
import StockModal from "./components/StockModal";
import OrderDetailsModal from "./components/OrderDetailsModal";
import MarketplaceOverview, { RecentActivity } from "./components/MarketplaceOverview";
import FinanceSummary from "./components/FinanceSummary";
import StaffPages from "./components/StaffPages";
import ActionCenter from "../../components/dashboard/ActionCenter";
import { useAdminStats } from "./lib/AdminStats";
import { jobsOf, jobTitle } from "./lib/staffJobs";
import { useLowStockThreshold } from "./lib/settings";
import { useResource } from "../../hooks/useResource";
import { adminLive, DELIVERY_DUTIES, ORDER_DUTIES, PRODUCT_DUTIES, SELLER_DUTIES, useLiveChanges } from "../../hooks/useLiveChanges";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { adminCan } from "../../frontApisRoute/auth";
import { labelBuckets, type Granularity } from "./lib/orders";
import { change, date, money, number, plural } from "./lib/format";
import ui from "../../components/admin/ui.module.css";
import styles from "./pages.module.css";

const PERIOD: Record<Granularity, { current: string; previous: string; chart: string }> = {
  daily: { current: "Today", previous: "Yesterday", chart: "Daily revenue, last 14 days" },
  weekly: { current: "This week", previous: "Last week", chart: "Weekly revenue, last 12 weeks" },
  monthly: { current: "This month", previous: "Last month", chart: "Monthly revenue, last 12 months" },
};

export default function AdminDashboard() {
  const { admin } = useAdminAuth();
  const canReadCatalog = adminCan(admin, "catalog:read", "catalog:write");
  const canRestock = adminCan(admin, "catalog:write");
  const canOrders = adminCan(admin, "orders:read", "orders:write"), canReports = adminCan(admin, "reports:read");
  const superAdmin = admin?.platformRole === "super-admin";
  const jobs = admin && !superAdmin ? jobsOf(admin.permissions) : [];
  const threshold = useLowStockThreshold();
  const stats = useAdminStats();
  const [granularity, setGranularity] = useState<Granularity>("daily");
  const [version, setVersion] = useState(0);
  // Each is asked for only by people allowed to see it, and never shown to the next administrator on this computer.
  const operator = admin?._id ?? null;
  const overview = useResource(admin ? `platform-overview:${operator}:${version}` : null, () => platformAdminApi.overview(), operator);
  const revenue = useResource(canReports ? `revenue:${operator}:${granularity}:${version}` : null, () => adminOrdersApi.revenue(granularity), operator);
  const recent = useResource(canOrders ? `recent-orders:${operator}:${version}` : null, () => adminOrdersApi.list({ limit: 6 }), operator);
  const restock = useResource(canReadCatalog ? `dashboard-restock:${admin?._id}:${threshold}` : null, () => productsApi.listManaged({ stock: "restock", sort: "stock_asc", limit: 6, lowStockBelow: threshold }), admin?._id ?? null);
  // A new or changed order updates the figures, Needs Your Attention and Recent orders within seconds.
  useLiveChanges(adminCan(admin, ...ORDER_DUTIES) ? adminLive(operator) : null, "orders", () => setVersion((value) => value + 1));
  // A listing or stock change updates the inventory figures, Needs restocking and Needs Your Attention too.
  const { reload: reloadRestock } = restock;
  useLiveChanges(adminCan(admin, ...PRODUCT_DUTIES) ? adminLive(operator) : null, "products", () => { setVersion((value) => value + 1); reloadRestock(); });
  // Sellers (applications, approvals) and deliveries (riders, assignments) update their figures and Needs Your Attention.
  useLiveChanges(adminCan(admin, ...SELLER_DUTIES, ...DELIVERY_DUTIES) ? adminLive(operator) : null, [
    ...(adminCan(admin, ...SELLER_DUTIES) ? ["sellers" as const] : []),
    ...(adminCan(admin, ...DELIVERY_DUTIES) ? ["deliveries" as const] : []),
  ], () => setVersion((value) => value + 1));
  const [viewing, setViewing] = useState<Order | null>(null);
  const [restocking, setRestocking] = useState<{ product: AdminProduct; optionId: string } | null>(null);

  const series = useMemo(() => labelBuckets(revenue.data?.buckets ?? [], granularity), [revenue.data, granularity]);
  const currentPeriod = series[series.length - 1]?.value ?? 0;
  const previousPeriod = series[series.length - 2]?.value ?? 0;
  const stages = overview.data?.overview.orders?.stages;
  // Only people who look after delivery get this number.
  const waiting = overview.data?.overview.delivery?.waiting ?? 0;
  const products = stats.products;

  const orderColumns: Column<Order>[] = [
    { key: "id", header: "Order ID", primary: true, render: (order) => <button type="button" className={`${styles.linkCell} ${ui.mono}`} onClick={() => setViewing(order)}>#{order.number}</button> },
    { key: "customer", header: "Customer", render: (order) => <div className={ui.cellStack}><span className={ui.cellPrimary}>{order.customer.name}</span><span className={ui.cellSecondary}>{order.customer.email}</span></div> },
    { key: "date", header: "Date", render: (order) => <span className={ui.num}>{date(order.createdAt)}</span> },
    { key: "amount", header: "Amount", align: "right", render: (order) => <strong className={ui.num}>{money(order.total)}</strong> },
    { key: "payment", header: "Payment", render: (order) => <PaymentBadge paid={order.isPaid} /> },
    { key: "status", header: "Status", render: (order) => <OrderStatusBadge status={order.status} /> },
    { key: "actions", header: "", align: "right", render: (order) => <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => setViewing(order)}><EyeIcon aria-hidden="true" /> View</button> },
  ];

  return (
    <>
      <PageHeader
        title={jobs.length === 1 ? `${jobs[0]!.name} dashboard` : "Dashboard"}
        description={superAdmin || !admin ? "The marketplace at a glance: sales, sellers, delivery, stock and orders that need attention today."
          : jobs.length ? `You are the ${jobTitle(admin)}. Everything you look after is here.` : "Everything you look after is here."}
        actions={superAdmin &&
          <>
            <Link to="/admin/reports" className={`${ui.button} ${ui.secondary}`}><FileTextIcon aria-hidden="true" /> Reports</Link>
            <Link to="/admin/products/new" className={`${ui.button} ${ui.primary}`}><PlusIcon aria-hidden="true" /> Add product</Link>
          </>
        }
      />

      {stats.error && !products && <ErrorState message={stats.error} onRetry={() => stats.refresh()} />}

      {waiting > 0 && <Notice>{plural(waiting, "order")} {waiting === 1 ? "is" : "are"} waiting for a rider. <Link to="/admin/delivery/assignments?status=waiting" className={styles.textLink}>See {waiting === 1 ? "it" : "them"}</Link></Notice>}
      {admin && !superAdmin && <StaffPages admin={admin} />}
      {/* The Super Admin has Money Overview in the menu and the whole marketplace below. */}
      {!superAdmin && adminCan(admin, "finance:read", "finance:write") && <FinanceSummary />}
      <MarketplaceOverview result={overview} />

      {(canOrders || canReadCatalog) && <div className={canOrders && canReadCatalog ? styles.overviewGrid : undefined}>
        {canOrders && <Panel flush title="Orders" description="By fulfilment stage"
          actions={<Link to="/admin/orders" className={styles.textLink}>All orders <ArrowRightIcon aria-hidden="true" /></Link>}>
          <MiniStatRow>
            <MiniStat dot="warning" label="Pending" value={stages ? number(stages.pending) : "–"} note="Awaiting confirmation" to="/admin/orders?stage=pending" />
            <MiniStat dot="success" label="Completed" value={stages ? number(stages.completed) : "–"} note="Delivered" to="/admin/orders?stage=completed" />
            <MiniStat dot="danger" label="Cancelled" value={stages ? number(stages.cancelled) : "–"} note="Not fulfilled" to="/admin/orders?stage=cancelled" />
          </MiniStatRow>
        </Panel>}
        {canReadCatalog && <Panel flush title="GreenFarm inventory" description={`GreenFarm's own products. Low stock means fewer than ${number(threshold)} units`}
          actions={<Link to="/admin/inventory" className={styles.textLink}>Stock management <ArrowRightIcon aria-hidden="true" /></Link>}>
          <MiniStatRow>
            <MiniStat dot="success" label="Active products" value={products ? number(products.inStock) : "–"} note="In stock and buyable" to="/admin/inventory?stock=in" />
            <MiniStat dot="warning" label="Low stock" value={products ? number(products.lowStock) : "–"} note="Restock soon" to="/admin/inventory/low-stock" />
            <MiniStat dot="danger" label="Out of stock" value={products ? number(products.outOfStock) : "–"} note="Can't be ordered" to="/admin/inventory?stock=out" />
          </MiniStatRow>
        </Panel>}
      </div>}

      {(canReports || canReadCatalog) && <div className={canReports && canReadCatalog ? styles.mainGrid : undefined}>
        {canReports && <Panel id="revenue" title="Marketplace sales" description="Every seller's completed and in-progress orders, excluding cancellations"
          actions={<Segmented label="Revenue period" value={granularity} onChange={setGranularity} options={[{ value: "daily", label: "Daily" }, { value: "weekly", label: "Weekly" }, { value: "monthly", label: "Monthly" }]} />}>
          {revenue.error ? <ErrorState message={revenue.error} onRetry={revenue.reload} /> : (
            <>
              <div className={styles.periodSummary}>
                <div className={styles.periodFigure}>
                  <span>{PERIOD[granularity].current}</span>
                  <div className={styles.figureRow}><strong>{money(currentPeriod)}</strong>{(() => { const value = change(currentPeriod, previousPeriod); return value === null ? null : <Delta value={value} />; })()}</div>
                </div>
                <div className={styles.periodFigure}>
                  <span>{PERIOD[granularity].previous}</span>
                  <strong className={styles.previous}>{money(previousPeriod)}</strong>
                </div>
              </div>
              <RevenueChart buckets={series} label={PERIOD[granularity].chart} />
            </>
          )}
        </Panel>}

        {canReadCatalog && <Panel flush id="restock" title="Needs restocking" description="Lowest stock first"
          actions={products && products.lowStock + products.outOfStock > 0 ? <span className={ui.countChip}>{number(products.lowStock + products.outOfStock)}</span> : undefined}>
          {restock.error ? <ErrorState message={restock.error} onRetry={restock.reload} />
            : !restock.data ? <div style={{ padding: 20 }}><span className={ui.skeletonCell} /></div>
            : restock.data.products.length === 0 ? <EmptyState icon={PackageCheckIcon} title="Stock levels look healthy" text={`Every product has at least ${number(threshold)} units.`} />
            : (
              <ul className={styles.list}>
                {optionRows(restock.data.products, stockFilter("restock", threshold)).slice(0, 6).map(({ key, product, option }) => (
                  <li key={key} className={styles.listItem}>
                    <Thumb src={product.image} size={38} />
                    <div className={styles.listMain}>
                      <span className={styles.name}>{product.name}</span>
                      <span className={styles.meta}>{number(option.stock)} left · {option.label}</span>
                    </div>
                    <StockBadge stock={option.stock} threshold={threshold} availability={option.availability} />
                    {canRestock && <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => setRestocking({ product, optionId: option._id })}>Restock</button>}
                  </li>
                ))}
              </ul>
            )}
          <Link to="/admin/inventory/low-stock" className={styles.panelFooterLink}>View all low stock <ArrowRightIcon aria-hidden="true" /></Link>
        </Panel>}
      </div>}

      {admin && <ActionCenter cacheKey={`admin-attention:${admin._id}:${version}`} load={platformAdminApi.attention} scope={operator}
        description={superAdmin ? "Work waiting across GreenFarm, newest first, with anything urgent on top." : "Work waiting in your duties, newest first, with anything urgent on top."} />}
      <RecentActivity result={overview} />

      {canOrders && <Panel flush id="recent-orders" title="Recent orders" description="The latest orders placed in your store"
        actions={<Link to="/admin/orders" className={styles.textLink}>View all <ArrowRightIcon aria-hidden="true" /></Link>}>
        <DataTable label="Recent orders" columns={orderColumns} rows={recent.data?.orders ?? null} rowKey={(order) => order._id}
          loading={recent.loading} error={recent.error} onRetry={recent.reload} skeletonRows={4}
          empty={{ icon: ShoppingBagIcon, title: "No orders yet", text: "New orders will appear here as customers check out." }} />
      </Panel>}

      {viewing && (
        <OrderDetailsModal order={viewing} onClose={() => setViewing(null)}
          onChange={(updated) => { setViewing(updated); setVersion((value) => value + 1); }} />
      )}
      {restocking && (
        <StockModal {...restocking} threshold={threshold} onClose={() => setRestocking(null)}
          onSaved={() => { setRestocking(null); restock.reload(); stats.refresh("products"); }} />
      )}
    </>
  );
}
