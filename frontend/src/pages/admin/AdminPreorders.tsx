/**
 * Admin pre-orders page (/admin/preorders), with two views:
 * - All sellers (default): every option on pre-order, late ones first, with who sells it, how many are waited for and
 *   the platform's totals. ?state= narrows it, ?vendor= shows one seller, ?page= pages it.
 * - GreenFarm's own (?view=own): the same board sellers have, for GreenFarm's products.
 *
 * Module: pages/admin, pre-orders. Hooks: useAdminAuth, useSearchParams, useResource. API: GET /api/admin/preorders and
 * the own-product calls in components/admin/PreorderBoard.tsx. States: loading, error with retry, empty per filter.
 * A seller's new pre-orders are stopped from the seller's page (VendorProfile), where the reason is given.
 * Security: needs orders:read; recording goods needs catalog:write and orders:write. The server checks every request,
 * and the all-sellers list names no customers.
 */
import { Link, useSearchParams } from "react-router-dom";
import { BanknoteIcon, CalendarClockIcon, HistoryIcon, HourglassIcon, TriangleAlertIcon } from "lucide-react";
import Badge, { PreorderBadge } from "../../components/admin/Badge";
import DataTable, { type Column } from "../../components/admin/DataTable";
import { Segmented, Tabs, Toolbar } from "../../components/admin/Filters";
import PageHeader from "../../components/admin/PageHeader";
import Pagination from "../../components/admin/Pagination";
import Panel from "../../components/admin/Panel";
import PreorderBoard from "../../components/admin/PreorderBoard";
import { adminLive, ORDER_DUTIES, PRODUCT_DUTIES, useLiveChanges } from "../../hooks/useLiveChanges";
import StatCard from "../../components/admin/StatCard";
import { Notice } from "../../components/admin/States";
import Thumb from "../../components/admin/Thumb";
import ui from "../../components/admin/ui.module.css";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { adminCan } from "../../frontApisRoute/auth";
import { adminPreorders, ownPreorders, type PlatformPreorderOption, type PreorderFilter } from "../../frontApisRoute/preorders";
import { useResource } from "../../hooks/useResource";
import { shortDay, shortExpected } from "../../utils/preorders";
import { money, number } from "./lib/format";
import styles from "./pages.module.css";

const FILTERS: { value: PreorderFilter; label: string }[] = [
  { value: "", label: "All" }, { value: "waiting", label: "Waiting" }, { value: "overdue", label: "Late" }, { value: "open", label: "Open" },
];

/** The table. A seller's name leads to their page only for people who look after sellers. */
const columnsFor = (canVendors: boolean): Column<PlatformPreorderOption>[] => [
  {
    key: "product", header: "Product", primary: true, render: (option) => (
      <div className={ui.productCell}>
        <Thumb src={option.image} />
        <div className={ui.cellStack}>
          <span className={ui.cellPrimary}>{option.name}</span>
          <span className={ui.cellSecondary}>{option.label} · {money(option.price)}</span>
        </div>
      </div>
    ),
  },
  { key: "seller", header: "Seller", render: ({ seller }) => (seller ? <div className={ui.cellStack} style={{ alignItems: "flex-start", gap: 4 }}>{seller.own || canVendors ? <Link to={seller.own ? "/admin/preorders?view=own" : `/admin/vendors/${seller._id}`} className={styles.textLink}>{seller.name}</Link> : <span>{seller.name}</span>}{seller.suspended && <Badge tone="danger">New pre-orders stopped</Badge>}</div> : "–") },
  { key: "status", header: "Status", render: (option) => <PreorderBadge state={option.state} overdue={option.overdue} stoppedText="Stopped by seller" /> },
  { key: "expected", header: "Expected", render: (option) => <div className={ui.cellStack}><span>{shortExpected(option)}</span><span className={ui.cellSecondary}>Closes {shortDay(option.closesAt)}</span></div> },
  { key: "reserved", header: "Pre-ordered", align: "right", render: (option) => <span className={ui.num}>{number(option.reserved)} of {number(option.limit)}</span> },
  { key: "waiting", header: "Still to come", align: "right", render: (option) => <strong className={ui.num}>{number(option.waiting)}</strong> },
  { key: "value", header: "Worth", align: "right", render: (option) => <span className={ui.num}>{money(option.value)}</span> },
];

function AllSellers() {
  const [params, setParams] = useSearchParams();
  const { admin } = useAdminAuth();
  const columns = columnsFor(adminCan(admin, "vendors:read", "vendors:manage"));
  const state = FILTERS.find((filter) => filter.value === params.get("state"))?.value ?? "";
  const vendor = params.get("vendor") ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const list = useResource(`admin-preorders:${vendor}:${state}:${page}`, () => adminPreorders.all({ vendor, state, page }));
  // Every seller's pre-orders: new ones and changes show within seconds.
  useLiveChanges(adminCan(admin, ...ORDER_DUTIES, ...PRODUCT_DUTIES) ? adminLive(admin?._id) : null, ["orders", "products"], list.reload);
  // Changing a filter goes back to the first page.
  const show = (change: { state?: string; vendor?: string; page?: number }) => {
    const next = { state, vendor, page: 1, ...change };
    setParams({ ...(next.state && { state: next.state }), ...(next.vendor && { vendor: next.vendor }), ...(next.page > 1 && { page: String(next.page) }) });
  };
  const { figures, pagination } = list.data ?? {};
  const figure = (shown: string | undefined) => shown ?? <span className={ui.skeletonCell} style={{ width: 70, height: 26 }} aria-label="Loading" />;

  return (
    <>
      <section className={ui.statGrid} aria-label="Pre-order figures">
        <StatCard label="Orders waiting" icon={HourglassIcon} value={figure(figures && number(figures.orders))} note="For goods still to come" />
        <StatCard label="Worth" icon={BanknoteIcon} value={figure(figures && money(figures.value))} note="With delivery; not revenue yet" />
        <StatCard label="Moved to a later date" icon={HistoryIcon} tone={figures?.delayed ? "warning" : "default"} value={figure(figures && number(figures.delayed))} note="Orders later than first agreed" />
        <StatCard label="Late" icon={TriangleAlertIcon} tone={figures?.overdue ? "danger" : "default"} value={figure(figures && number(figures.overdue))} note="Products past their expected date" />
      </section>
      <Panel flush>
        <Toolbar end={vendor ? <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => show({ vendor: "" })}>Show every seller</button> : undefined}>
          <Segmented label="Show" value={state} onChange={(next) => show({ state: next })} options={FILTERS} />
        </Toolbar>
        <DataTable label="Products on pre-order" columns={columns} rows={list.data?.options ?? null} rowKey={(option) => `${option.productId}:${option.variantId}`}
          loading={list.loading} error={list.error} onRetry={list.reload} rowTone={(option) => (option.overdue ? "danger" : undefined)}
          empty={{ icon: CalendarClockIcon, title: state ? "Nothing here" : "Nothing on pre-order", text: state ? "No product on pre-order matches this filter." : "Products sellers open for pre-orders appear here." }} />
        {pagination && <Pagination page={pagination.page} totalPages={pagination.totalPages} total={pagination.total} pageSize={pagination.limit} noun="products" onChange={(next) => show({ page: next })} />}
      </Panel>
    </>
  );
}

export default function AdminPreorders() {
  const { admin } = useAdminAuth();
  const [params, setParams] = useSearchParams();
  const own = params.get("view") === "own";
  const canWrite = adminCan(admin, "catalog:write") && adminCan(admin, "orders:write");
  return (
    <>
      <PageHeader title="Pre-orders" description="Goods customers ordered before they arrived, across the marketplace. Sellers record their own arrivals." />
      <Tabs label="Whose pre-orders" value={own ? "own" : "all"} onChange={(value) => setParams(value === "own" ? { view: "own" } : {})}
        tabs={[{ value: "all", label: "All sellers" }, { value: "own", label: "GreenFarm's own" }]} />
      {own ? (
        <>
          {!canWrite && <Notice tone="info">You can see these. Recording goods and changing dates needs permission to change both products and orders.</Notice>}
          <PreorderBoard name="greenfarm" client={ownPreorders} canWrite={canWrite} live={adminCan(admin, ...ORDER_DUTIES, ...PRODUCT_DUTIES) ? adminLive(admin?._id) : null} productLink={adminCan(admin, "catalog:write") ? (id) => `/admin/products/${id}/edit` : undefined} orderLink={(order) => `/admin/orders?q=${order.number}`} />
        </>
      ) : <AllSellers />}
    </>
  );
}
