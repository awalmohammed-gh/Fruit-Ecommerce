/**
 * "Where GreenFarm's money comes from": the top of the Revenue page (/admin/revenue) for staff who may see money
 * (finance:read or finance:write). Module: admin, finance (2026-12-22).
 * Shows, for 7 days, 30 days, 90 days or a year:
 * - GreenFarm's income after refunds, what came in before them, what was given back, and all money received;
 * - one chart of the income, each column split by source (components/admin/IncomeChart.tsx);
 * - a card for each source (its own goods, the percentage from sellers, delivery fees, Product Boosts, Official Store
 *   adverts, brand adverts) saying what the money is, how much, its share and how many payments;
 * - where all the money received goes (GreenFarm, sellers, riders, tax), so every cedi is accounted for;
 * - for the chosen source: what it is and how it is counted, its own chart, and every payment behind it (which order or
 *   boost, from which seller), 20 to a page.
 * State: the period, the chosen source and the page. Hooks: useResource. API: GET /admin/finance/income and
 * /admin/finance/income/:source (finance:read). Every sum comes from the server (services/income.ts); nothing is added
 * up here except the chart's column totals.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRightIcon, BanknoteIcon, LeafIcon, ReceiptIcon, Undo2Icon, WalletIcon } from "lucide-react";
import Panel from "../../../components/admin/Panel";
import StatCard from "../../../components/admin/StatCard";
import IncomeChart from "../../../components/admin/IncomeChart";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import Pagination from "../../../components/admin/Pagination";
import { Segmented } from "../../../components/admin/Filters";
import { ErrorState, LoadingState } from "../../../components/admin/States";
import { financeApi, INCOME_SOURCES, type Income, type IncomeEntry, type IncomeSource } from "../../../frontApisRoute/finance";
import { useResource } from "../../../hooks/useResource";
import { incomeColumns, SOURCE_INFO } from "../lib/incomeSources";
import { date, money, number } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import pages from "../pages.module.css";
import styles from "./IncomeSources.module.css";

const PERIODS = [{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }, { value: "365", label: "1 year" }] as const;
type Period = typeof PERIODS[number]["value"];
const BY: Record<Income["unit"], string> = { day: "Day by day", week: "Week by week", month: "Month by month" };
const share = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
const counted = (count: number, [one, many]: [string, string]) => `${number(count)} ${count === 1 ? one : many}`;

/** Where all the money received goes: one bar in four parts, and the same as a list. */
function Received({ data }: { data: Income }) {
  const { received } = data;
  const parts = [
    { key: "greenfarm", name: "GreenFarm's income", amount: received.greenfarm, color: "#257de0", note: "Before refunds. GreenFarm's to keep." },
    { key: "sellers", name: "Sellers' money", amount: received.sellers, color: "#f47230", note: `Their goods, less GreenFarm's percentage${received.fromEarnings ? ` and ${money(received.fromEarnings)} they spent on boosts and adverts` : ""}. Paid to them.` },
    { key: "riders", name: "Riders' part of delivery", amount: received.riders, color: "#00b894", note: "Paid to the riders." },
    { key: "tax", name: "Tax", amount: received.tax, color: "#f2a600", note: "Kept aside for the tax office. Not income." },
  ];
  return (
    <Panel title="Where all the money received goes" description={`${money(received.customers)} from customers for ${counted(received.orders, ["order", "orders"])}, ${money(received.boosts)} from sellers for boosts and adverts, and ${money(received.brands)} from brands for adverts.`}>
      <div className={pages.stack16}>
        <div className={styles.whole} role="img" aria-label={parts.map((part) => `${part.name} ${money(part.amount)}`).join(", ")}>
          {received.total > 0 && parts.filter((part) => part.amount > 0).map((part) => <span key={part.key} style={{ flexGrow: part.amount, background: part.color }} />)}
        </div>
        <dl className={pages.summaryList}>
          {parts.map((part) => (
            <div key={part.key}>
              <dt><span className={styles.key} style={{ background: part.color }} aria-hidden="true" />{part.name} <span className={ui.cellSecondary}>({share(part.amount, received.total)}%)</span>
                <span className={styles.note}>{part.note}</span></dt>
              <dd>{money(part.amount)}</dd>
            </div>
          ))}
          <div className={pages.totalRow}><dt>All money received</dt><dd>{money(received.total)}</dd></div>
        </dl>
      </div>
    </Panel>
  );
}

/** The chosen source: what it is, its own chart, and the payments behind it. */
function SourcePayments({ data, source, period, onSource }: { data: Income; source: IncomeSource; period: Period; onSource: (source: IncomeSource) => void }) {
  const [page, setPage] = useState(1);
  const list = useResource(`admin-income-entries:${source}:${period}:${page}`, () => financeApi.incomeEntries(source, Number(period), page));
  const info = SOURCE_INFO[source];
  const total = data.sources.find((entry) => entry.key === source);
  const columns: Column<IncomeEntry>[] = [
    // A brand payment has a day, not a time.
    { key: "at", header: "Paid on", render: (entry) => <span className={ui.cellSecondary}>{date(entry.at, source !== "brand-adverts")}</span> },
    {
      key: "what", header: "Where it came from", primary: true, render: (entry) => (
        <div className={ui.cellStack}>
          <span className={ui.cellPrimary}>{entry.order ? <Link className={pages.textLink} to={`/admin/orders?q=${encodeURIComponent(entry.order)}`}>{entry.title}</Link> : entry.title}</span>
          <span className={ui.cellSecondary}>{entry.detail}</span>
        </div>
      ),
    },
    { key: "from", header: source === "brand-adverts" ? "Brand" : "Seller", render: (entry) => entry.from },
    { key: "amount", header: "Amount", align: "right", render: (entry) => <strong className={ui.num}>{money(entry.amount)}</strong> },
  ];
  return (
    <Panel id="income-payments" title={`${info.name}: every payment`} description={info.what}
      actions={info.link && <Link to={info.link.to} className={`${ui.button} ${ui.secondary} ${ui.small}`}>{info.link.label} <ArrowRightIcon aria-hidden="true" /></Link>}>
      <div className={pages.stack16}>
        <div className={styles.pick} role="group" aria-label="Which money to show">
          {INCOME_SOURCES.map((key) => (
            <button key={key} type="button" className={styles.pickButton} aria-pressed={key === source} onClick={() => onSource(key)}>
              <span className={styles.key} style={{ background: SOURCE_INFO[key].color }} aria-hidden="true" />{SOURCE_INFO[key].name}
            </button>
          ))}
        </div>
        <p className={styles.how}><strong>{money(total?.amount ?? 0)}</strong> from {counted(total?.count ?? 0, info.noun)} in this period. {info.how}</p>
        <IncomeChart columns={incomeColumns(data)} sources={[source]} label={`${info.name}, ${BY[data.unit].toLowerCase()}`} />
        <DataTable label={`${info.name}: every payment`} columns={columns} rows={list.data?.entries ?? null} rowKey={(entry) => entry._id}
          loading={list.loading} error={list.error} onRetry={list.reload}
          empty={{ icon: ReceiptIcon, title: "Nothing in this period", text: `No ${info.noun[1]} brought in money in this period.` }} />
        {list.data && list.data.pages > 1 && <Pagination page={list.data.page} totalPages={list.data.pages} total={list.data.total} pageSize={20} noun="payments" onChange={setPage} />}
      </div>
    </Panel>
  );
}

export default function IncomeSources() {
  const [period, setPeriod] = useState<Period>("30");
  const [source, setSource] = useState<IncomeSource>("own-goods");
  const { data, error, loading, reload } = useResource(`admin-income:${period}`, () => financeApi.income(Number(period)));
  const choose = (next: IncomeSource) => {
    setSource(next);
    document.getElementById("income-payments")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <section className={pages.stack16} aria-labelledby="income-heading">
      <div className={styles.head}>
        <div>
          <h2 id="income-heading">Where GreenFarm's money comes from</h2>
          <p>Every way money comes in, kept apart, and what each payment was for. Counted on the day it was paid.</p>
        </div>
        <Segmented<Period> label="Period" value={period} onChange={setPeriod} options={[...PERIODS]} />
      </div>
      {!data ? (error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState label="Adding up the money" />) : (
        <div className={pages.stack16} aria-busy={loading}>
          <section className={ui.statGrid} aria-label="GreenFarm's money in this period">
            <StatCard label="GreenFarm's income" icon={LeafIcon} value={money(data.income.net)} note="After refunds. Yours to keep, before your own costs" />
            <StatCard label="Came in" icon={WalletIcon} value={money(data.income.gross)} note="From all six sources, before refunds" />
            <StatCard label="Given back" icon={Undo2Icon} value={money(data.income.refunds)} note={`GreenFarm's part of ${counted(data.refunds.count, ["refund", "refunds"])}`} to="/admin/finance/refunds" />
            <StatCard label="All money received" icon={BanknoteIcon} value={money(data.received.total)} note="Including sellers' money, riders' part and tax" />
          </section>

          <Panel title="GreenFarm's income by source" description={`${BY[data.unit]}, before refunds. Point at a column to see what it is made of.`}>
            <IncomeChart columns={incomeColumns(data)} sources={INCOME_SOURCES} label={`GreenFarm's income by source, ${BY[data.unit].toLowerCase()}`}
              totals={Object.fromEntries(data.sources.map((entry) => [entry.key, entry.amount]))} />
          </Panel>

          <ul className={styles.cards} aria-label="Each source of money">
            {data.sources.map((entry) => {
              const info = SOURCE_INFO[entry.key], part = share(entry.amount, data.income.gross);
              return (
                <li key={entry.key} className={styles.card}>
                  <span className={styles.cardName}><span className={styles.key} style={{ background: info.color }} aria-hidden="true" />{info.name}</span>
                  <strong className={styles.amount}>{money(entry.amount)}</strong>
                  <span className={styles.bar} aria-hidden="true"><span style={{ width: `${part}%`, background: info.color }} /></span>
                  <span className={ui.cellSecondary}>{part}% of the income · {counted(entry.count, info.noun)}</span>
                  <p className={styles.what}>{info.what}</p>
                  <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} aria-pressed={source === entry.key} onClick={() => choose(entry.key)}>
                    See the payments <ArrowRightIcon aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>

          <Received data={data} />
          {/* A new source or period starts again at its first page. */}
          <SourcePayments key={`${period}:${source}`} data={data} source={source} period={period} onSource={setSource} />
        </div>
      )}
    </section>
  );
}
