/**
 * SalesPanel: marketplace sales by day, week or month, with the current one beside the one before. Module:
 * pages/admin/dashboard. Props: operator (whose data it is), version (asks again when it changes).
 * API: adminOrdersApi.revenue (reports:read; the dashboard shows this only to operators who have it).
 */
import { useMemo, useState } from "react";
import { ChartNoAxesColumnIcon } from "lucide-react";
import { Segmented } from "../../../components/admin/Filters";
import Panel from "../../../components/admin/Panel";
import RevenueChart from "../../../components/admin/RevenueChart";
import { ErrorState } from "../../../components/admin/States";
import { adminOrdersApi } from "../../../frontApisRoute/orders";
import { useResource } from "../../../hooks/useResource";
import { changeOf } from "../lib/dashboard";
import { money } from "../lib/format";
import { labelBuckets, type Granularity } from "../lib/orders";
import styles from "./dashboard.module.css";

const PERIOD: Record<Granularity, { current: string; previous: string; chart: string }> = {
  daily: { current: "Today", previous: "Yesterday", chart: "Daily sales, last 14 days" },
  weekly: { current: "This week", previous: "Last week", chart: "Weekly sales, last 12 weeks" },
  monthly: { current: "This month", previous: "Last month", chart: "Monthly sales, last 12 months" },
};

export default function SalesPanel({ operator, version }: { operator: string; version: number }) {
  const [granularity, setGranularity] = useState<Granularity>("daily");
  const revenue = useResource(`revenue:${operator}:${granularity}:${version}`, () => adminOrdersApi.revenue(granularity), operator);
  const series = useMemo(() => labelBuckets(revenue.data?.buckets ?? [], granularity), [revenue.data, granularity]);
  const current = series.at(-1)?.value ?? 0, previous = series.at(-2)?.value ?? 0, change = changeOf(current, previous);
  return (
    <Panel id="revenue" className={`${styles.panel} ${styles.salesPanel}`} icon={ChartNoAxesColumnIcon} title="Marketplace sales" description="Every seller's orders, cancelled ones left out"
      actions={<Segmented label="Show sales by" value={granularity} onChange={setGranularity} options={[{ value: "daily", label: "Daily" }, { value: "weekly", label: "Weekly" }, { value: "monthly", label: "Monthly" }]} />}>
      {revenue.error ? <ErrorState message={revenue.error} onRetry={revenue.reload} /> : <>
        <div className={styles.sales}>
          <div><span>{PERIOD[granularity].current}</span><strong>{money(current)}</strong></div>
          <div><span>{PERIOD[granularity].previous}</span><b>{money(previous)}</b></div>
          <em data-way={change === null || change > 0 ? "up" : change < 0 ? "down" : "same"}>{change === null ? "Nothing before to compare" : change === 0 ? "No change" : `${change > 0 ? "+" : ""}${change}%`}</em>
        </div>
        <RevenueChart buckets={series} label={PERIOD[granularity].chart} />
      </>}
    </Panel>
  );
}
