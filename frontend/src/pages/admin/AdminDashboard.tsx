/**
 * Admin home page (/admin/dashboard), for every operator: each part shows only to people in charge of it, so someone in
 * Finance has a finance dashboard and someone in Delivery a delivery dashboard (lib/staffJobs.ts). The Super Admin sees
 * the whole marketplace. Feature: platform administration.
 *
 * From top to bottom (parts in pages/admin/dashboard unless said otherwise): the period, the Action Center, the
 * operator's own pages and finance summary (components/StaffPages and FinanceSummary, not for the Super Admin), the key
 * figures, the panels of three figures, sales and inventory health, "Needs Your Attention"
 * (components/dashboard/ActionCenter), recent activity and recent orders.
 *
 * The period (?days= in the address, so it survives a refresh) sets the key figures and Delivery performance; the rest
 * is as things stand now. Data: GET /api/admin/overview for most of it; the other panels load their own and have their
 * own loading, error and empty states. Hiding a part here is only tidiness: the server enforces the same permissions.
 */
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import PageHeader from "../../components/admin/PageHeader";
import { ErrorState } from "../../components/admin/States";
import ActionCenter from "../../components/dashboard/ActionCenter";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { adminCan } from "../../frontApisRoute/auth";
import { platformAdminApi } from "../../frontApisRoute/platformAdmin";
import { adminLive, DELIVERY_DUTIES, ORDER_DUTIES, PRODUCT_DUTIES, SELLER_DUTIES, useLiveChanges } from "../../hooks/useLiveChanges";
import { useResource } from "../../hooks/useResource";
import FinanceSummary from "./components/FinanceSummary";
import StaffPages from "./components/StaffPages";
import FigureGroups from "./dashboard/FigureGroups";
import InventoryHealth from "./dashboard/InventoryHealth";
import KeyFigures from "./dashboard/KeyFigures";
import PeriodPicker from "./dashboard/PeriodPicker";
import RecentActivity from "./dashboard/RecentActivity";
import RecentOrders from "./dashboard/RecentOrders";
import SalesPanel from "./dashboard/SalesPanel";
import UrgentStrip from "./dashboard/UrgentStrip";
import { useAdminStats } from "./lib/AdminStats";
import { periodFrom, urgentItems } from "./lib/dashboard";
import { useLowStockThreshold } from "./lib/settings";
import { jobsOf, jobTitle } from "./lib/staffJobs";
import styles from "./dashboard/dashboard.module.css";

export default function AdminDashboard() {
  const { admin } = useAdminAuth();
  const stats = useAdminStats();
  const threshold = useLowStockThreshold();
  const [params, setParams] = useSearchParams();
  const days = periodFrom(params.get("days"));
  // Counts up whenever something changed, which asks every panel for its figures again.
  const [version, setVersion] = useState(0);
  const changed = () => setVersion((value) => value + 1);
  // Data belongs to the operator who asked for it, and is never shown to the next administrator on this computer.
  const operator = admin?._id ?? null;
  const overview = useResource(admin ? `platform-overview:${operator}:${days}:${version}` : null, () => platformAdminApi.overview(days), operator);

  // Orders, listings, sellers and deliveries changed by anyone show up here within seconds, for those in charge of them.
  useLiveChanges(adminLive(operator), [
    ...(adminCan(admin, ...ORDER_DUTIES) ? ["orders" as const] : []),
    ...(adminCan(admin, ...PRODUCT_DUTIES) ? ["products" as const] : []),
    ...(adminCan(admin, ...SELLER_DUTIES) ? ["sellers" as const] : []),
    ...(adminCan(admin, ...DELIVERY_DUTIES) ? ["deliveries" as const] : []),
  ], changed);

  if (!admin || !operator) return null;
  const superAdmin = admin.platformRole === "super-admin";
  const jobs = superAdmin ? [] : jobsOf(admin.permissions);
  const canCatalogue = adminCan(admin, "catalog:read", "catalog:write"), canOrders = adminCan(admin, "orders:read", "orders:write"), canReports = adminCan(admin, "reports:read");
  // Only these figures follow the period, so only people who see one of them choose it.
  const hasPeriod = canReports || adminCan(admin, "customers:read", "customers:write", "vendors:read", "vendors:manage", "delivery:read", "delivery:write");
  const figures = overview.data?.overview, products = canCatalogue ? stats.products : null;

  return (
    <>
      <PageHeader
        title={jobs.length === 1 ? `${jobs[0]!.name} dashboard` : "Dashboard Overview"}
        description={superAdmin ? "Marketplace performance, operations and key activity across GreenFarm."
          : jobs.length ? `You are the ${jobTitle(admin)}. Everything you look after is here.` : "Everything you look after is here."}
        actions={hasPeriod && <PeriodPicker days={days} onChange={(next) => setParams({ days: String(next) }, { replace: true })} />}
      />

      {stats.error && !stats.products && <ErrorState message={stats.error} onRetry={() => stats.refresh()} />}
      {overview.error && !figures && <ErrorState message={overview.error} onRetry={overview.reload} />}

      <UrgentStrip items={urgentItems(figures, products && products.lowStock + products.outOfStock)} />
      {!superAdmin && <StaffPages admin={admin} />}
      {/* The Super Admin has Money Overview in the menu and the whole marketplace below. */}
      {!superAdmin && adminCan(admin, "finance:read", "finance:write") && <FinanceSummary />}
      {(figures || !overview.error) && <KeyFigures overview={figures} />}
      <FigureGroups overview={figures} products={products} threshold={threshold} />

      {(canReports || canCatalogue) && <div className={styles.salesRow}>
        {canReports && <SalesPanel operator={operator} version={version} />}
        {canCatalogue && <InventoryHealth operator={operator} threshold={threshold} version={version} products={products}
          canRestock={adminCan(admin, "catalog:write")} onRestocked={() => stats.refresh("products")} />}
      </div>}

      <ActionCenter look="rows" cacheKey={`admin-attention:${operator}:${version}`} load={platformAdminApi.attention} scope={operator}
        description={superAdmin ? "Work waiting across GreenFarm, newest first, with anything urgent on top." : "Work waiting in your duties, newest first, with anything urgent on top."} />

      {(figures?.recent || canOrders) && <div className={styles.bottomRow}>
        {figures?.recent && <RecentActivity entries={figures.recent} operator={operator} superAdmin={superAdmin} />}
        {canOrders && <RecentOrders operator={operator} version={version} onChange={changed} />}
      </div>}
    </>
  );
}
