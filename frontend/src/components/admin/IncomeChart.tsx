/**
 * IncomeChart: GreenFarm's money per day, week or month, each column split by where the money came from (a stacked
 * column chart), with a chart/table switch. Module: shared admin component (2026-12-22), used by
 * pages/admin/components/IncomeSources.tsx: once with every source, and once per source on its own.
 * Props: columns (pages/admin/lib/incomeSources.ts incomeColumns), sources (which sources to draw, in a fixed order, so
 * a colour always means the same money), label (the accessible name), totals (each source's total for the legend).
 * State: view (chart or table), active (the column whose readout is open). Display only, no requests.
 * Looks like RevenueChart (it reuses its axis, grid, readout and table styles). A legend names every colour with its
 * amount, the readout lists each source in a column, and the table shows every figure, so colour is never needed alone.
 */
import { useState } from "react";
import type { IncomeSource } from "../../frontApisRoute/finance";
import { SOURCE_INFO, type IncomeColumn } from "../../pages/admin/lib/incomeSources";
import { axisMoney, money } from "../../pages/admin/lib/format";
import { Segmented } from "./Filters";
import chart from "./RevenueChart.module.css";
import styles from "./IncomeChart.module.css";

// Round axis ticks: 0, 250, 500… never 0, 237, 474.
function scale(max: number) {
  if (max <= 0) return { top: 100, ticks: [0, 25, 50, 75, 100] };
  const rough = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].find((factor) => rough <= factor * magnitude)! * magnitude;
  const top = Math.ceil(max / step) * step;
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, index) => index * step) };
}

interface IncomeChartProps { columns: IncomeColumn[]; sources: readonly IncomeSource[]; label: string; totals?: Partial<Record<IncomeSource, number>> }

export default function IncomeChart({ columns, sources, label, totals }: IncomeChartProps) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const [active, setActive] = useState<number | null>(null);
  const sumOf = (column: IncomeColumn) => Math.round(sources.reduce((sum, source) => sum + column.values[source], 0) * 100) / 100;
  const { top, ticks } = scale(Math.max(0, ...columns.map(sumOf)));
  const empty = columns.every((column) => sumOf(column) === 0);
  const last = columns.length - 1;
  // Long series keep every fifth date (counting back from today) so labels never collide.
  const every = columns.length > 14 ? 5 : columns.length > 8 ? 2 : 1;
  const many = sources.length > 1;

  return (
    <div className={chart.wrap}>
      <div className={styles.top}>
        {many && (
          <ul className={styles.legend} aria-label="What each colour is">
            {sources.map((source) => (
              <li key={source}><span className={styles.swatch} style={{ background: SOURCE_INFO[source].color }} aria-hidden="true" />
                {SOURCE_INFO[source].name}{totals?.[source] !== undefined && <strong>{money(totals[source]!)}</strong>}</li>
            ))}
          </ul>
        )}
        <Segmented label="Chart or table" value={view} onChange={setView} options={[{ value: "chart", label: "Chart" }, { value: "table", label: "Table" }]} />
      </div>

      {view === "table" ? (
        <div className={chart.tableWrap}>
          <table className={`${chart.table} ${styles.table}`}>
            <caption className="sr-only">{label}</caption>
            <thead><tr><th scope="col">Period</th>{many && sources.map((source) => <th scope="col" key={source}>{SOURCE_INFO[source].name}</th>)}<th scope="col">{many ? "Total" : "Amount"}</th></tr></thead>
            <tbody>
              {[...columns].reverse().map((column) => (
                <tr key={column.start.toISOString()}>
                  <td>{column.detail}</td>
                  {many && sources.map((source) => <td key={source}>{money(column.values[source])}</td>)}
                  <td><strong>{money(sumOf(column))}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={`${chart.chart} ${every > 1 ? chart.thinned : ""}`}>
          <div className={chart.yAxis} aria-hidden="true">
            {ticks.map((tick) => <span key={tick} className={chart.tick} style={{ bottom: `${(tick / top) * 100}%` }}>{axisMoney(tick)}</span>)}
          </div>
          <div className={chart.plot} role="group" aria-label={label} onPointerLeave={() => setActive(null)}>
            {ticks.slice(1).map((tick) => <span key={tick} className={chart.gridLine} style={{ bottom: `${(tick / top) * 100}%` }} aria-hidden="true" />)}
            <div className={chart.columns}>
              {columns.map((column, index) => {
                const total = sumOf(column);
                const height = (total / top) * 100;
                const parts = sources.filter((source) => column.values[source] > 0);
                const edge = index < 2 ? chart.tooltipStart : index > last - 2 ? chart.tooltipEnd : "";
                const spoken = parts.map((source) => `${SOURCE_INFO[source].name} ${money(column.values[source])}`).join(", ");
                return (
                  <button key={column.start.toISOString()} type="button" className={chart.slot}
                    aria-label={`${column.detail}: ${money(total)}${many && spoken ? `. ${spoken}` : ""}`}
                    onPointerEnter={() => setActive(index)} onFocus={() => setActive(index)} onBlur={() => setActive(null)}>
                    <span className={styles.stack} style={{ height: total > 0 ? `max(${height}%, 2px)` : 0 }} aria-hidden="true">
                      {parts.map((source) => <span key={source} className={styles.part} style={{ flexGrow: column.values[source], background: SOURCE_INFO[source].color }} />)}
                    </span>
                    {active === index && (
                      <span className={`${chart.tooltip} ${styles.readout} ${edge}`} style={{ bottom: `calc(${Math.min(height, 70)}% + 8px)` }} aria-hidden="true">
                        <strong>{money(total)}</strong>
                        <span>{column.detail}</span>
                        {many && parts.map((source) => (
                          <span key={source} className={styles.readoutRow}><i style={{ background: SOURCE_INFO[source].color }} />{SOURCE_INFO[source].name}<b>{money(column.values[source])}</b></span>
                        ))}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {empty && <div className={chart.empty}><span>No money in this period yet</span></div>}
          </div>
          <div className={chart.xAxis} aria-hidden="true">
            {columns.map((column, index) => <span key={column.start.toISOString()} data-keep={(last - index) % every === 0 || undefined} className={`${chart.xLabel} ${index === last ? chart.current : ""}`}>{column.label}</span>)}
          </div>
        </div>
      )}
    </div>
  );
}
