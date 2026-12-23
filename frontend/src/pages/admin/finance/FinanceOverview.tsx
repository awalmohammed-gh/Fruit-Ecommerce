/**
 * Money overview (/admin/finance). Module: admin, finance.
 * Keeps each kind of money apart, because most of what customers pay isn't GreenFarm's: sellers' goods, riders' part of
 * delivery and tax are only passing through. Period figures count by the day an order was paid; "Money right now" is today's.
 * Paid Product Boosts, Official Store adverts and brand adverts count as income too (2026-12-22); the Revenue page shows each source.
 * Redesigned 2026-12-23: this file loads the figures and lays the page out; each section is a file in overview/.
 *
 * Props: none. State: the period. Hooks: useResource. API: GET /admin/finance/overview (finance:read). The totals come
 * from the server; lib/moneyOverview.ts only groups the same figures for the charts.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDaysIcon, CoinsIcon } from "lucide-react";
import PageHeader from "../../../components/admin/PageHeader";
import { ErrorState, LoadingState, Notice } from "../../../components/admin/States";
import { financeApi, type FinanceOverview as Overview } from "../../../frontApisRoute/finance";
import { useResource } from "../../../hooks/useResource";
import { date, plural } from "../lib/format";
import EarningsCard from "./overview/EarningsCard";
import MoneyCards from "./overview/MoneyCards";
import MoneyFlowCard from "./overview/MoneyFlowCard";
import MoneyNowCard from "./overview/MoneyNowCard";
import PaymentsCard from "./overview/PaymentsCard";
import ProductIncome from "./overview/ProductIncome";
import QuickActions from "./overview/QuickActions";
import ui from "../../../components/admin/ui.module.css";
import pages from "../pages.module.css";
import styles from "./overview/moneyOverview.module.css";

/** The periods the server accepts, in days. */
const PERIODS = [{ days: 7, label: "Last 7 days" }, { days: 30, label: "Last 30 days" }, { days: 90, label: "Last 90 days" }, { days: 365, label: "Last year" }];

function PeriodSelect({ days, onChange }: { days: number; onChange: (days: number) => void }) {
  return (
    <label className={styles.period}>
      <CalendarDaysIcon aria-hidden="true" />
      <span className="sr-only">Period</span>
      <select className={ui.select} value={days} onChange={(event) => onChange(Number(event.target.value))}>
        {PERIODS.map((period) => <option key={period.days} value={period.days}>{period.label}</option>)}
      </select>
    </label>
  );
}

/** What needs to be known before reading the figures: percentages not started yet, and sellers paid too late. */
function Notices({ data }: { data: Overview }) {
  const late = data.now.sellers.late;
  return (
    <>
      {!data.commissionOn && <Notice tone="info">
        {data.commissionStartsAt ? `GreenFarm starts keeping its percentage on ${date(data.commissionStartsAt)}. Until then sellers receive their full price.` : "GreenFarm keeps no percentage yet, so sellers receive their full price."} <Link to="/admin/finance/settings" className={pages.textLink}>Tax & money settings</Link>
      </Notice>}
      {late > 0 && <Notice>{plural(late, "seller")} should have been paid already. <Link to="/admin/finance/sellers" className={pages.textLink}>Pay sellers</Link></Notice>}
    </>
  );
}

export default function FinanceOverview() {
  const [days, setDays] = useState(30);
  const { data, error, loading, reload } = useResource(`admin-finance:${days}`, () => financeApi.overview(days));
  // While a new period loads, the last figures stay (dimmed). If it fails they go: they belong to another period.
  const wrongPeriod = !!error && data?.days !== days;
  const figures = wrongPeriod ? null : data;
  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <span className={`${styles.tile} ${styles.tileLarge}`} aria-hidden="true"><CoinsIcon /></span>
        <PageHeader title="Money overview" description="What GreenFarm earned, what customers paid, what is owed, and where the money went."
          actions={<PeriodSelect days={days} onChange={setDays} />} />
      </div>
      {!figures && (error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState label="Adding up the money" />)}
      {figures && (
        <div className={styles.sections} aria-busy={loading}>
          <Notices data={figures} />
          <MoneyCards data={figures} />
          <ProductIncome data={figures} />
          <div className={styles.pair}><EarningsCard data={figures} /><PaymentsCard data={figures} /></div>
          <div className={styles.pair}><MoneyNowCard now={figures.now} /><MoneyFlowCard data={figures} /></div>
          <QuickActions />
        </div>
      )}
    </div>
  );
}
