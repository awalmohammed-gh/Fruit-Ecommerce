/**
 * IncomeTrends: GreenFarm's income over the period, each column split by where the money came from. Module: admin, revenue.
 * Props: data (the page's figures), days. State: the columns asked for (day, week, month), the open column, chart or table.
 * The page's figures already hold the usual columns of a period; other columns are asked for only when chosen
 * (GET /admin/finance/income?by=). Colour is never needed alone: the legend, the readout and the table name every source.
 */
import { useState } from "react";
import { ChartColumnIcon, ChartNoAxesColumnIcon, Table2Icon } from "lucide-react";
import { financeApi, INCOME_SOURCES, type Income, type IncomeUnit } from "../../../frontApisRoute/finance";
import { useResource } from "../../../hooks/useResource";
import { ErrorState } from "../../../components/admin/States";
import { axisScale } from "../lib/chartScale";
import { axisMoney, money } from "../lib/format";
import { incomeColumns, SOURCE_INFO, type IncomeColumn } from "../lib/incomeSources";
import { labelEvery, unitFits, UNITS } from "../lib/revenuePage";
import CardHead from "./CardHead";
import UnitSwitch from "./UnitSwitch";
import styles from "./revenue.module.css";

const paidIn = (column: IncomeColumn) => INCOME_SOURCES.filter((source) => column.values[source] > 0);

function Columns({ columns }: { columns: IncomeColumn[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const { top, ticks } = axisScale(Math.max(0, ...columns.map((column) => column.total)));
  const every = labelEvery(columns.length), last = columns.length - 1;
  return (
    <div className={styles.chart}>
      <div className={styles.axis} aria-hidden="true">{ticks.map((tick) => <span key={tick} style={{ bottom: `${(tick / top) * 100}%` }}>{axisMoney(tick)}</span>)}</div>
      <div className={styles.plot} role="group" aria-label="Income by source" onPointerLeave={() => setOpen(null)}>
        {ticks.slice(1).map((tick) => <i key={tick} style={{ bottom: `${(tick / top) * 100}%` }} aria-hidden="true" />)}
        {columns.map((column, index) => {
          const parts = paidIn(column), height = (column.total / top) * 100;
          return (
            <button key={column.start.toISOString()} type="button" className={styles.slot} onPointerEnter={() => setOpen(index)} onFocus={() => setOpen(index)} onBlur={() => setOpen(null)}
              aria-label={[`${column.detail}: ${money(column.total)}`, ...parts.map((source) => `${SOURCE_INFO[source].name} ${money(column.values[source])}`)].join(", ")}>
              {column.total > 0 && <span className={styles.stack} style={{ height: `max(${height}%, 3px)` }} aria-hidden="true">
                {parts.map((source) => <span key={source} style={{ flexGrow: column.values[source], background: SOURCE_INFO[source].color }} />)}
              </span>}
              {open === index && (
                <span className={styles.readout} data-side={index < columns.length * .3 ? "start" : index > columns.length * .7 ? "end" : undefined} aria-hidden="true">
                  <span>{column.detail}</span><strong>{money(column.total)}</strong>
                  {parts.map((source) => <span key={source}><i style={{ background: SOURCE_INFO[source].color }} />{SOURCE_INFO[source].short}<b>{money(column.values[source])}</b></span>)}
                </span>
              )}
              {(last - index) % every === 0 && <span className={styles.date} data-wide={(last - index) % (every * 2) !== 0 || undefined} aria-hidden="true">{column.label}</span>}
            </button>
          );
        })}
        {columns.every((column) => column.total === 0) && <p className={styles.nothing}>No income in this period yet</p>}
      </div>
    </div>
  );
}

function Table({ columns }: { columns: IncomeColumn[] }) {
  return (
    <div className={styles.numbers} tabIndex={0} role="region" aria-label="Income by source, as a table">
      <table>
        <thead><tr><th scope="col">When</th>{INCOME_SOURCES.map((source) => <th key={source} scope="col">{SOURCE_INFO[source].short}</th>)}<th scope="col">Total</th></tr></thead>
        <tbody>{[...columns].reverse().map((column) => (
          <tr key={column.start.toISOString()}><th scope="row">{column.detail}</th>{INCOME_SOURCES.map((source) => <td key={source}>{money(column.values[source])}</td>)}<td><strong>{money(column.total)}</strong></td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export default function IncomeTrends({ data }: { data: Income }) {
  const [asked, setAsked] = useState<IncomeUnit | null>(null);
  const [asTable, setAsTable] = useState(false);
  // A choice that doesn't fit a longer period (days for a year) gives way to the period's usual columns.
  const unit = asked && unitFits(asked, data.days) ? asked : data.unit;
  const other = useResource(unit === data.unit ? null : `admin-income:${data.days}:${unit}`, () => financeApi.income(data.days, unit), String(data.days));
  const shown = unit === data.unit ? data : other.data;
  const columns = shown && incomeColumns(shown);
  return (
    <section className={`${styles.card} ${styles.trends}`} aria-labelledby="income-trends">
      <CardHead icon={ChartNoAxesColumnIcon} id="income-trends" title="Income Trends" text="GreenFarm's income over time by source.">
        <UnitSwitch value={unit} onChange={setAsked} options={UNITS.map((option) => ({ ...option, off: !unitFits(option.value, data.days) && "Choose a shorter period to see single days" }))} />
        <button type="button" className={styles.square} aria-label={asTable ? "Show as a chart" : "Show as a table"} title={asTable ? "Show as a chart" : "Show as a table"} onClick={() => setAsTable(!asTable)}>
          {asTable ? <ChartColumnIcon aria-hidden="true" /> : <Table2Icon aria-hidden="true" />}
        </button>
      </CardHead>
      <div className={styles.trendsBody} aria-busy={other.loading}>
        {other.error ? <ErrorState message={other.error} onRetry={other.reload} /> : !columns ? <span className={styles.waiting} /> : asTable ? <Table columns={columns} /> : <Columns key={unit} columns={columns} />}
      </div>
      <ul className={styles.legend} aria-label="What each colour is">
        {INCOME_SOURCES.map((source) => <li key={source}><i style={{ background: SOURCE_INFO[source].color }} aria-hidden="true" />{SOURCE_INFO[source].short}</li>)}
      </ul>
    </section>
  );
}
