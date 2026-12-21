/**
 * The marketplace overview at the top of the admin dashboard (Phase 14). Module: platform administration.
 * Shows, from GET /api/admin/overview, only the blocks the operator's permissions cover (the server leaves the rest
 * out):
 * - key figures: gross marketplace sales (every seller's orders, cancellations left out) beside GreenFarm's own revenue
 *   (its store sales and its percentage of sellers' sales), orders and customers;
 * - Sellers: live, suspended and applications waiting (registered and paused counts in the description);
 * - Catalogue: live products (GreenFarm's and sellers'), listings waiting for review and reported listings;
 * - Delivery performance (last 30 days; delivery staff only): delivered rate (with the cancellation rate), average order-to-delivery time,
 *   failed attempts and deliveries under way;
 * Each panel keeps three figures, the width of the shared mini-stat row.
 * RecentActivity (exported below, placed by AdminDashboard further down the page): the newest audit log entries,
 * linking to Audit Logs.
 * Props: result (the overview, loaded by AdminDashboard, which shows its order counts too). Hooks: useAdminAuth, so figures
 * link only to pages the operator may open. Loading and error states; a block with no data is simply not shown.
 */
import { Link } from "react-router-dom";
import { ArrowRightIcon, BanknoteIcon, HistoryIcon, LandmarkIcon, ShoppingBagIcon, UsersIcon } from "lucide-react";
import Panel from "../../../components/admin/Panel";
import StatCard, { MiniStat, MiniStatRow } from "../../../components/admin/StatCard";
import { EmptyState, ErrorState } from "../../../components/admin/States";
import { adminCan } from "../../../frontApisRoute/auth";
import type { PlatformOverview } from "../../../frontApisRoute/platformAdmin";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { AuditRow } from "../AdminAuditLog";
import { money, number, plural } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";
import logStyles from "../AdminModerationLog.module.css";

const percent = (value: number | null) => (value === null ? "–" : `${value}%`);

interface Props { result: { data: { overview: PlatformOverview } | null; error: string | null; reload: () => void } }

export default function MarketplaceOverview({ result }: Props) {
  const { admin } = useAdminAuth();
  const canSales = adminCan(admin, "reports:read"), canCustomers = adminCan(admin, "customers:read", "customers:write");
  if (result.error && !result.data) return <ErrorState message={result.error} onRetry={result.reload} />;
  const overview = result.data?.overview;
  const loading = <span className={ui.skeletonCell} style={{ width: 90, height: 26 }} aria-label="Loading" />;
  if (overview && !overview.sales && !overview.sellers && !overview.catalogue && !overview.customers && !overview.delivery) return null;
  const { sales, sellers, catalogue, customers, delivery } = overview ?? {};

  return (
    <>
      {(canSales || canCustomers) && <section className={ui.statGrid} aria-label="Marketplace figures">
        {canSales && (!overview || sales) && <StatCard label="Gross marketplace sales" icon={BanknoteIcon} to="/admin/revenue"
          value={sales ? money(sales.allTime.grossSales) : loading}
          note={sales ? `Every seller's orders · ${money(sales.thisMonth.grossSales)} this month` : undefined} />}
        {canSales && (!overview || sales) && <StatCard label="GreenFarm revenue" icon={LandmarkIcon} to="/admin/revenue"
          value={sales ? money(sales.allTime.platformRevenue) : loading}
          note={sales ? `Its own store, and ${money(sales.allTime.commission)} from sellers' percentages` : undefined} />}
        {canSales && (!overview || sales) && <StatCard label="Orders" icon={ShoppingBagIcon} to={adminCan(admin, "orders:read", "orders:write") ? "/admin/orders" : "/admin/revenue"}
          value={sales ? number(sales.totalOrders) : loading}
          note={sales ? `${money(sales.allTime.sellerSales)} sold by other sellers` : undefined} />}
        {canCustomers && (!overview || customers) && <StatCard label="Customers" icon={UsersIcon} to="/admin/customers"
          value={customers ? number(customers.total) : loading}
          note={customers ? `${number(customers.newThisMonth)} joined this month` : undefined} />}
      </section>}

      {overview && (sellers || catalogue) && <div className={sellers && catalogue ? styles.overviewGrid : undefined}>
        {sellers && <Panel flush title="Sellers" description={`${number(sellers.registered)} independent ${sellers.registered === 1 ? "business" : "businesses"} registered · ${number(sellers.paused)} paused by the seller`}
          actions={<Link to="/admin/vendors" className={styles.textLink}>All vendors <ArrowRightIcon aria-hidden="true" /></Link>}>
          <MiniStatRow>
            <MiniStat dot="success" label="Live" value={number(sellers.active)} note="Taking orders" to="/admin/vendors?status=approved" />
            <MiniStat dot="danger" label="Suspended" value={number(sellers.suspended)} note="Stopped by GreenFarm" to="/admin/vendors?status=suspended" />
            <MiniStat dot="warning" label="Applications" value={number(sellers.pendingApplications)} note={`${number(sellers.changesRequested)} waiting on changes`} to="/admin/seller-applications" />
          </MiniStatRow>
        </Panel>}
        {catalogue && <Panel flush title="Catalogue" description="What shoppers can buy, and listings to check"
          actions={<Link to="/admin/marketplace/products" className={styles.textLink}>Vendors products <ArrowRightIcon aria-hidden="true" /></Link>}>
          <MiniStatRow>
            <MiniStat dot="success" label="Live products" value={number(catalogue.live)} note={`${number(catalogue.greenFarm)} GreenFarm · ${number(catalogue.sellers)} sellers`} />
            <MiniStat dot="warning" label="Waiting for review" value={number(catalogue.awaitingReview)} note="Published by sellers" to="/admin/marketplace/products?state=review" />
            <MiniStat dot="danger" label="Reported" value={number(catalogue.reported)} note="Open shopper reports" to="/admin/marketplace/products?state=reported" />
          </MiniStatRow>
        </Panel>}
      </div>}

      {overview && delivery && <Panel flush title="Delivery performance" description={`Orders placed in the last ${delivery.windowDays} days that were delivered or cancelled (${number(delivery.finished)})`}
        actions={adminCan(admin, "delivery:read", "delivery:write") ? <Link to="/admin/delivery/assignments" className={styles.textLink}>Deliveries <ArrowRightIcon aria-hidden="true" /></Link> : undefined}>
        <MiniStatRow>
          <MiniStat dot="success" label="Delivered" value={percent(delivery.deliveredRate)}
            note={`${plural(delivery.delivered, "order")} · ${percent(delivery.cancellationRate)} cancelled (${number(delivery.cancelled)})`} />
          <MiniStat dot="info" label="Average delivery time" value={delivery.averageDeliveryHours === null ? "–" : `${delivery.averageDeliveryHours} h`} note="From order to delivery" />
          <MiniStat dot="warning" label="Failed attempts" value={number(delivery.failedAttempts)} note={`${number(delivery.underWay)} ${delivery.underWay === 1 ? "delivery" : "deliveries"} under way now`} />
        </MiniStatRow>
      </Panel>}

    </>
  );
}

/** Recent activity: the newest administrative actions (only for operators the server sends them to). Nothing while loading or on error (the overview shows that). */
export function RecentActivity({ result }: Props) {
  const recent = result.data?.overview.recent;
  if (!recent) return null;
  return (
    <Panel flush title="Recent activity" description="The latest administrative actions"
      actions={<Link to="/admin/audit-log" className={styles.textLink}>Audit logs <ArrowRightIcon aria-hidden="true" /></Link>}>
      {recent.length
        ? <ol className={logStyles.list} aria-label="Recent administrative activity">{recent.map((entry) => <AuditRow key={entry.key} entry={entry} />)}</ol>
        : <EmptyState icon={HistoryIcon} title="No activity yet" text="Administrators' actions will appear here." />}
    </Panel>
  );
}
