/**
 * SalesTab: "Marketplace Sales" on the Revenue page: every seller's order totals, GreenFarm's own included, over time and
 * by product. Cancelled orders are left out. Module: admin, revenue. API: the admin order summaries (reports:read).
 * Props: tabs (false: this person sees the sales only), onTab. State: the chart's columns, and the page of the product table.
 */
import { useMemo, useState } from "react";
import { BanknoteIcon, CalendarDaysIcon, CalendarIcon, CalendarRangeIcon, ChartNoAxesColumnIcon, DownloadIcon, PackageIcon, TrendingUpIcon, TrophyIcon } from "lucide-react";
import toast from "../../../components/toast/toast";
import { StockBadge } from "../../../components/admin/Badge";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import RevenueChart from "../../../components/admin/RevenueChart";
import { EmptyState, ErrorState } from "../../../components/admin/States";
import Thumb from "../../../components/admin/Thumb";
import ui from "../../../components/admin/ui.module.css";
import { adminOrdersApi, type ProductRevenue } from "../../../frontApisRoute/orders";
import { useResource } from "../../../hooks/useResource";
import { downloadCsv } from "../lib/csv";
import { money, number, plural } from "../lib/format";
import { labelBuckets, type Granularity } from "../lib/orders";
import { changeAgainst, DEFAULT_ROWS } from "../lib/revenuePage";
import { useLowStockThreshold } from "../lib/settings";
import OrderPager from "../orders/OrderPager";
import pages from "../pages.module.css";
import CardHead from "./CardHead";
import FigureCard from "./FigureCard";
import RevenueHead, { type RevenueTab } from "./RevenueHead";
import UnitSwitch from "./UnitSwitch";
import styles from "./revenue.module.css";

const CHART: Record<Granularity, string> = { daily: "Last 14 days", weekly: "Last 12 weeks", monthly: "Last 12 months" };
const COLUMNS: { value: Granularity; label: string }[] = [{ value: "daily", label: "Daily" }, { value: "weekly", label: "Weekly" }, { value: "monthly", label: "Monthly" }];

export default function SalesTab({ tabs, onTab }: { tabs: boolean; onTab: (tab: RevenueTab) => void }) {
  const threshold = useLowStockThreshold();
  const [granularity, setGranularity] = useState<Granularity>("monthly");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(DEFAULT_ROWS);
  const summary = useResource("order-summary", () => adminOrdersApi.summary());
  const revenue = useResource(`revenue:${granularity}`, () => adminOrdersApi.revenue(granularity));
  // Units and revenue per product, with the live stock, so a shortage shows next to the sales.
  const byProduct = useResource("product-revenue", () => adminOrdersApi.productRevenue());
  const series = useMemo(() => labelBuckets(revenue.data?.buckets ?? [], granularity), [revenue.data, granularity]);
  const figures = summary.data?.summary, products = byProduct.data?.products ?? [];
  const productTotal = products.reduce((sum, row) => sum + row.revenue, 0);
  const share = (row: ProductRevenue) => (productTotal ? (row.revenue / productTotal) * 100 : 0);

  const exportCsv = () => {
    downloadCsv("greenfarm-revenue-by-product", ["Product", "Unit", "Units sold", "Revenue (GHS)", "Share of product revenue %", "Stock remaining"],
      products.map((row) => [row.name, row.unit, row.units, row.revenue, Math.round(share(row) * 10) / 10, row.stock ?? ""]));
    toast.success(`Exported ${plural(products.length, "row")}`);
  };

  const columns: Column<ProductRevenue>[] = [
    {
      key: "product", header: "Product", primary: true, render: (row) => (
        <div className={ui.productCell}><Thumb src={row.image} size={40} /><div className={ui.cellStack}><span className={ui.cellPrimary}>{row.name}</span><span className={ui.cellSecondary}>{row.unit}</span></div></div>
      ),
    },
    { key: "units", header: "Units sold", align: "right", render: (row) => <span className={ui.num}>{number(row.units)}</span> },
    { key: "revenue", header: "Revenue", align: "right", render: (row) => <strong className={ui.num}>{money(row.revenue)}</strong> },
    {
      key: "stock", header: "Stock remaining", render: (row) => row.stock === null
        ? <span className={ui.cellSecondary} title="This product has since been deleted">No longer sold</span>
        : <div className={pages.badgeRow}><span className={ui.num}>{number(row.stock)}</span><StockBadge stock={row.stock} threshold={threshold} /></div>,
    },
    {
      key: "performance", header: "Share of sales", render: (row) => (
        <div className={pages.share} aria-label={`${share(row).toFixed(1)}% of product revenue`}><div className={pages.shareTrack}><div className={pages.shareFill} style={{ width: `${share(row)}%` }} /></div><span>{share(row).toFixed(0)}%</span></div>
      ),
    },
  ];

  const periods = figures?.periods;
  const against = (now: number, before: number, versus: string) => ({ value: money(now), change: changeAgainst(now, before), versus });
  return (
    <>
      <RevenueHead tab={tabs ? "sales" : null} onTab={onTab} description="Every seller's order totals, GreenFarm's own included. Most of this money is the sellers', so it is not GreenFarm's income.">
        <button type="button" className={`${ui.button} ${ui.primary}`} onClick={exportCsv} disabled={!products.length}><DownloadIcon aria-hidden="true" /> Export</button>
      </RevenueHead>
      {summary.error && <div className={styles.card}><ErrorState message={summary.error} onRetry={summary.reload} /></div>}
      <div className={styles.sections}>
        {!periods ? !summary.error && <div className={styles.loading} role="status" aria-label="Adding up the sales">{Array.from({ length: 4 }, (_, index) => <span key={index} />)}</div> : (
          <section className={styles.figures} aria-label="Marketplace sales">
            <FigureCard icon={BanknoteIcon} tone="green" label="Gross Sales" info="Every order since the start that wasn't cancelled, with delivery and tax." value={money(figures!.allTime.revenue)} note={`${plural(figures!.allTime.orders, "order")} since the start`} />
            <FigureCard icon={CalendarIcon} tone="purple" label="Today" info="Orders placed today." {...against(periods.today.revenue, periods.yesterday.revenue, "vs yesterday")} />
            <FigureCard icon={CalendarRangeIcon} tone="amber" label="This Week" info="Orders placed since Monday." {...against(periods.thisWeek.revenue, periods.lastWeek.revenue, "vs last week")} />
            <FigureCard icon={CalendarDaysIcon} tone="red" label="This Month" info="Orders placed since the first of the month." {...against(periods.thisMonth.revenue, periods.lastMonth.revenue, "vs last month")} />
          </section>
        )}
        <div className={styles.pair}>
          <section className={styles.card} aria-labelledby="sales-trend">
            <CardHead icon={ChartNoAxesColumnIcon} id="sales-trend" title="Sales Trend" text={`Order totals by period. ${CHART[granularity]}.`}>
              <UnitSwitch value={granularity} options={COLUMNS} onChange={setGranularity} />
            </CardHead>
            <div className={styles.salesChart} aria-busy={revenue.loading}>
              {revenue.error ? <ErrorState message={revenue.error} onRetry={revenue.reload} /> : !series.length ? <span className={styles.waiting} /> : <RevenueChart buckets={series} label={`Marketplace sales, ${CHART[granularity].toLowerCase()}`} amount="Sales" />}
            </div>
          </section>
          <section className={styles.card} aria-labelledby="top-products">
            <CardHead icon={TrophyIcon} id="top-products" title="Top Products" text="The five that brought in the most." />
            {byProduct.error ? <ErrorState message={byProduct.error} onRetry={byProduct.reload} /> : !byProduct.data ? <span className={styles.waiting} />
              : !products.length ? <EmptyState icon={TrendingUpIcon} title="No sales yet" text="Best sellers appear here once orders come in." /> : (
                <ol className={styles.best}>
                  {products.slice(0, 5).map((row, index) => (
                    <li key={`${row.product}:${row.variant}`}><span>{index + 1}</span><Thumb src={row.image} size={40} /><div><b>{row.name}</b><span>{row.unit} · {number(row.units)} sold</span></div><strong>{money(row.revenue)}</strong></li>
                  ))}
                </ol>
              )}
          </section>
        </div>
        <section className={`${styles.card} ${styles.transactions}`} aria-labelledby="product-revenue">
          <CardHead icon={PackageIcon} id="product-revenue" title="Revenue per Product" text="Every product and selling option that has sold, with the stock left to sell." />
          <DataTable label="Revenue per product" columns={columns} rows={byProduct.data ? products.slice((page - 1) * limit, page * limit) : null} rowKey={(row) => `${row.product}:${row.variant}`}
            loading={byProduct.loading} error={byProduct.error} onRetry={byProduct.reload}
            rowTone={(row) => (row.stock === null ? undefined : row.stock <= 0 ? "danger" : row.stock < threshold ? "warning" : undefined)}
            empty={{ icon: TrendingUpIcon, title: "No product sales yet", text: "Revenue per product appears once orders are placed." }} />
          <OrderPager pagination={{ page, limit, total: products.length, totalPages: Math.max(1, Math.ceil(products.length / limit)) }} noun="product" onPage={setPage} onRows={(rows) => { setLimit(Number(rows)); setPage(1); }} />
        </section>
      </div>
    </>
  );
}
