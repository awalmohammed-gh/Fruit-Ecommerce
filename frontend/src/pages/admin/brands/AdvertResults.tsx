/**
 * AdvertResults: how often one advert was seen and clicked: totals, views day by day (chart or table) and place by
 * place. Module: pages/admin/brands. Used by CampaignDialog.tsx for adverts that have run.
 * Props: campaignId. State: chart or table, the open column. API: brandsApi.results (daily totals, never people).
 * One series (views), so no legend; clicks are far fewer, so they are in the readout and the table, not on a second
 * scale. Axis, grid, readout and table styles come from components/admin/RevenueChart.module.css.
 */
import { useState } from "react";
import { Segmented } from "../../../components/admin/Filters";
import { ErrorState, LoadingState } from "../../../components/admin/States";
import chart from "../../../components/admin/RevenueChart.module.css";
import ui from "../../../components/admin/ui.module.css";
import { brandsApi, placeName } from "../../../frontApisRoute/brands";
import { useResource } from "../../../hooks/useResource";
import { clicksPer100, resultColumns, type ResultColumn } from "../lib/advertResults";
import { number, plural } from "../lib/format";
import styles from "./brands.module.css";

/** Whole-number steps only: nobody sees an advert half a time. */
function scale(max: number) {
  const rough = Math.max(1, max / 4), magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].find((factor) => rough <= factor * magnitude)! * magnitude;
  const count = Math.max(1, Math.ceil(max / step));
  return { top: count * step, ticks: Array.from({ length: count + 1 }, (_, index) => index * step) };
}

function ViewsChart({ columns }: { columns: ResultColumn[] }) {
  const [active, setActive] = useState<number | null>(null);
  const { top, ticks } = scale(Math.max(...columns.map((column) => column.views))), last = columns.length - 1;
  const every = columns.length > 14 ? 10 : columns.length > 7 ? 3 : 1;
  return (
    <div className={`${chart.chart} ${every > 1 ? chart.thinned : ""}`}>
      <div className={chart.yAxis} aria-hidden="true">{ticks.map((tick) => <span key={tick} className={chart.tick} style={{ bottom: `${(tick / top) * 100}%` }}>{number(tick)}</span>)}</div>
      <div className={chart.plot} role="group" aria-label="Times seen, by day" onPointerLeave={() => setActive(null)}>
        {ticks.slice(1).map((tick) => <span key={tick} className={chart.gridLine} style={{ bottom: `${(tick / top) * 100}%` }} aria-hidden="true" />)}
        <div className={chart.columns}>
          {columns.map((column, index) => {
            const height = (column.views / top) * 100, edge = index < 2 ? chart.tooltipStart : index > last - 2 ? chart.tooltipEnd : "";
            return (
              <button key={column.key} type="button" className={chart.slot} aria-label={`${column.detail}: seen ${number(column.views)}, clicked ${number(column.clicks)}`}
                onPointerEnter={() => setActive(index)} onFocus={() => setActive(index)} onBlur={() => setActive(null)}>
                <span className={chart.bar} style={{ height: column.views ? `max(${height}%, 2px)` : 0 }} aria-hidden="true" />
                {active === index && <span className={`${chart.tooltip} ${edge}`} style={{ bottom: `calc(${Math.min(height, 65)}% + 8px)` }} aria-hidden="true">
                  <strong>{number(column.views)} seen</strong><span>{plural(column.clicks, "click")}</span><span>{column.detail}</span></span>}
              </button>
            );
          })}
        </div>
      </div>
      <div className={chart.xAxis} aria-hidden="true">{columns.map((column, index) => <span key={column.key} data-keep={(last - index) % every === 0 || undefined} className={`${chart.xLabel} ${every > 1 && index === last ? styles.lastDay : ""}`}>{column.label}</span>)}</div>
    </div>
  );
}

function Rows({ first, rows }: { first: string; rows: { key: string; name: string; views: number; clicks: number }[] }) {
  return (
    <div className={chart.tableWrap}>
      <table className={`${chart.table} ${styles.resultTable}`}>
        <caption className="sr-only">Seen and clicked, by {first.toLowerCase()}</caption>
        <thead><tr><th scope="col">{first}</th><th scope="col">Seen</th><th scope="col">Clicked</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.key}><td>{row.name}</td><td>{number(row.views)}</td><td>{number(row.clicks)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

export default function AdvertResults({ campaignId }: { campaignId: string }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const { data, error, reload } = useResource(`admin-brand-results:${campaignId}`, () => brandsApi.results(campaignId), campaignId);
  const columns = data ? resultColumns(data.days) : [];
  return (
    <section className={styles.results} aria-labelledby="advert-results">
      <div className={styles.resultsHead}>
        <h3 id="advert-results" className={ui.label}>Results</h3>
        {!!columns.length && <Segmented label="Chart or table" value={view} onChange={setView} options={[{ value: "chart", label: "Chart" }, { value: "table", label: "Table" }]} />}
      </div>
      {!data ? (error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState label="Loading the results" />) : <>
        <dl className={styles.totals}>
          <div><dt>Times seen</dt><dd>{number(data.total.views)}</dd></div>
          <div><dt>Clicks</dt><dd>{number(data.total.clicks)}</dd></div>
          <div><dt>Clicks per 100 views</dt><dd>{clicksPer100(data.total)}</dd></div>
        </dl>
        {columns.length ? <>
          {view === "chart" ? <ViewsChart columns={columns} /> : <Rows first="Day" rows={[...columns].reverse().map((column) => ({ ...column, name: column.detail }))} />}
          {data.places.length > 1 && <Rows first="Place" rows={data.places.map((row) => ({ ...row, key: row.place, name: placeName(row.place) }))} />}
        </> : <p className={ui.cellSecondary}>Nobody has been counted yet.</p>}
        <p className={ui.cellSecondary}>Seen means at least half the picture was on the screen for a second, counted once each time a page is opened. A good guide, not an exact count: one person can be counted more than once.</p>
      </>}
    </section>
  );
}
