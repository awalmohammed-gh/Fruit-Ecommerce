/**
 * Seller sales and analytics page (Phase 9), at /seller/:slug/analytics: sales from this business's own orders
 * over the last 7, 30 or 90 days. Figures (gross sales, orders, average order, cancelled), a sales chart (by day,
 * or by week for 90 days), the five best-selling products and all-time totals.
 *
 * Gross sales are the product value of orders that were not cancelled, before fees. They are not settled earnings
 * or payments: those are on SellerEarnings, and the page says so instead of suggesting otherwise.
 *
 * Module: pages/seller. Parent: SellerLayout (SellerGate: analytics:read). Children: PageHeader, Segmented,
 * StatCard, Panel, RevenueChart, MiniStat/MiniStatRow, EmptyState, ErrorState, Notice.
 * State: days (7, 30 or 90; kept in the address as ?days=). Hooks: useSellerWorkspace, useSearchParams, useResource,
 * useMemo; salesBuckets (lib/analytics.ts). API: GET /api/vendors/:slug/analytics?days=.
 * States: skeleton figures while loading, error with retry, "No sales yet" for the best sellers and an empty chart.
 * Not reusable outside the seller workspace.
 *
 * Security: display only. The server computes every figure from this business's orders alone and returns no
 * shopper details.
 */
import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { BanknoteIcon, ReceiptIcon, ShoppingBagIcon, TrendingUpIcon, XCircleIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import StatCard, { MiniStat, MiniStatRow } from "../../components/admin/StatCard";
import RevenueChart from "../../components/admin/RevenueChart";
import { Segmented } from "../../components/admin/Filters";
import { EmptyState, ErrorState, Notice } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import { useResource } from "../../hooks/useResource";
import { sellerApi, type SellerAnalyticsDays } from "../../frontApisRoute/vendors";
import { labelBuckets } from "../admin/lib/orders";
import { money, number } from "../admin/lib/format";
import adminPages from "../admin/pages.module.css";
import { salesBuckets } from "./lib/analytics";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./SellerLayout.module.css";

const PERIODS: { value: `${SellerAnalyticsDays}`; label: string }[] = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
];

export default function SellerAnalytics() {
  const { seller } = useSellerWorkspace();
  const [params, setParams] = useSearchParams();
  const days = (PERIODS.some(period => period.value === params.get("days")) ? Number(params.get("days")) : 30) as SellerAnalyticsDays;
  const analytics = useResource(`seller-analytics:${seller.slug}:${days}`, () => sellerApi.analytics(seller.slug, days));
  const data = analytics.data;
  const series = useMemo(() => (data ? labelBuckets(salesBuckets(data.daily, data.period.days), data.period.days === 90 ? "weekly" : "daily") : []), [data]);
  const loading = <span className={ui.skeletonCell} style={{ width: 90, height: 26 }} aria-label="Loading" />;
  const figure = (value: string | undefined) => value ?? loading;
  const period = data?.period;

  const choose = (value: string) => setParams(current => {
    const next = new URLSearchParams(current);
    if (value === "30") next.delete("days"); else next.set("days", value);
    return next;
  }, { replace: true });

  return (
    <div className={styles.page}>
      <PageHeader
        title="Sales & analytics"
        description="Sales from your own orders. Cancelled orders, and pre-orders still waiting for goods, are left out."
        actions={<Segmented label="Period" value={`${days}` as const} onChange={choose} options={PERIODS} />}
      />
      <Notice tone="info">Gross sales are the value of products ordered, before GreenFarm's part. What you receive is on the Earnings page.</Notice>
      {analytics.error && <ErrorState message={analytics.error} onRetry={analytics.reload} />}

      <section className={ui.statGrid} aria-label={`Figures for the last ${days} days`}>
        <StatCard label="Gross sales" icon={BanknoteIcon} value={figure(period && money(period.grossSales))} note={`Last ${days} days · before fees`} />
        <StatCard label="Orders" icon={ShoppingBagIcon} value={figure(period && number(period.orders))} note="Not cancelled" />
        <StatCard label="Average order" icon={ReceiptIcon} value={figure(period && (period.orders ? money(period.averageOrder) : "–"))} note="Your products per order" />
        <StatCard label="Cancelled" icon={XCircleIcon} tone={period?.cancelled ? "warning" : "default"} value={figure(period && number(period.cancelled))} note={`Last ${days} days`} />
      </section>

      <div className={adminPages.mainGrid}>
        <Panel id="sales-trend" title="Sales over time" description={days === 90 ? "Gross sales by week" : "Gross sales by day"}>
          {data ? <RevenueChart buckets={series} labelEvery={days === 30 ? 5 : days === 90 ? 3 : undefined} label={days === 90 ? "Weekly gross sales, last 90 days" : `Daily gross sales, last ${days} days`} />
            : <span className={ui.skeletonCell} style={{ height: 220 }} />}
        </Panel>

        <Panel flush id="top-products" title="Best sellers" description={`By sales, last ${days} days`}>
          {!data ? <div style={{ padding: 20 }}><span className={ui.skeletonCell} /></div>
            : data.topProducts.length === 0 ? <EmptyState icon={TrendingUpIcon} title="No sales yet" text="Your best sellers appear here once orders come in." />
            : (
              <ol className={adminPages.list}>
                {data.topProducts.map((product, index) => (
                  <li key={product.productId} className={adminPages.listItem}>
                    <span className={adminPages.rank}>{index + 1}</span>
                    <div className={adminPages.listMain}><span className={adminPages.name}>{product.name}</span><span className={adminPages.meta}>{number(product.quantity)} sold</span></div>
                    <strong className={ui.num} style={{ fontSize: "var(--gf-type-body)" }}>{money(product.sales)}</strong>
                  </li>
                ))}
              </ol>
            )}
        </Panel>
      </div>

      <Panel title="All time" description="Every order since you started selling.">
        <MiniStatRow>
          <MiniStat label="Orders" value={data ? number(data.orders) : "–"} />
          {!!data?.preorders && <MiniStat label="Pre-orders waiting" dot="info" value={number(data.preorders)} />}
          <MiniStat label="Delivered" dot="success" value={data ? number(data.delivered) : "–"} />
          <MiniStat label="Cancelled" dot="danger" value={data ? number(data.cancelled) : "–"} />
        </MiniStatRow>
      </Panel>
    </div>
  );
}
