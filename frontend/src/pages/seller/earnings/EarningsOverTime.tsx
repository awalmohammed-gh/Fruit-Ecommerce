/**
 * "Earnings overview": the seller's net earnings by day, week or month. Module: pages/seller/earnings. Parent: SellerEarnings.
 * Props: slug. State: the period, and the two dates when the seller chooses their own.
 * API: GET /vendors/:slug/earnings/chart. The server adds everything up and checks the dates.
 */
import { useState } from "react";
import { Segmented } from "../../../components/admin/Filters";
import Panel from "../../../components/admin/Panel";
import RevenueChart from "../../../components/admin/RevenueChart";
import { ErrorState, LoadingState } from "../../../components/admin/States";
import ui from "../../../components/admin/ui.module.css";
import { earningsApi } from "../../../frontApisRoute/earnings";
import { useResource } from "../../../hooks/useResource";
import { money, plural } from "../../admin/lib/format";
import { columnName } from "../../admin/lib/incomeSources";
import { labelEvery, lastDays } from "../lib/earnings";
import styles from "./earnings.module.css";

const PERIODS = [{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }, { value: "custom", label: "Custom" }];

export default function EarningsOverTime({ slug }: { slug: string }) {
  const [period, setPeriod] = useState("30");
  const [dates, setDates] = useState(() => lastDays(30));
  const asked = period === "custom" ? dates : { days: period };
  const { data, error, reload } = useResource(`seller-earnings-chart:${slug}:${JSON.stringify(asked)}`, () => earningsApi.chart(slug, asked), slug);
  const today = lastDays(1).to;

  return (
    <Panel className={styles.overview} title="Earnings overview" description="Your net earnings, on the day each customer paid."
      actions={<Segmented label="Period" value={period} onChange={setPeriod} options={PERIODS} />}>
      {period === "custom" && <div className={styles.dates}>
        <label>From <input type="date" className={ui.input} value={dates.from} max={dates.to || today} onChange={(event) => setDates({ ...dates, from: event.target.value })} /></label>
        <label>To <input type="date" className={ui.input} value={dates.to} min={dates.from} max={today} onChange={(event) => setDates({ ...dates, to: event.target.value })} /></label>
      </div>}
      {error ? <ErrorState message={error} onRetry={reload} /> : !data ? <LoadingState label="Loading the chart" /> : <div className={styles.chart}>
        <p className={styles.chartTotal}><strong>{money(data.totals.earned)}</strong> from {plural(data.totals.orders, "order")}</p>
        <RevenueChart amount="Earnings" label={`Net earnings by ${data.unit}`} labelEvery={labelEvery(data.columns.length)}
          buckets={data.columns.map((column) => ({ ...columnName(column, data.unit), end: new Date(column.end), value: column.earned }))} />
      </div>}
    </Panel>
  );
}
