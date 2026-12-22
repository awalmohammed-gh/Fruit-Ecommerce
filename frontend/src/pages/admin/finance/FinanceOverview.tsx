/**
 * Money overview (/admin/finance). Module: admin, finance.
 * Keeps each kind of money apart, because most of what customers pay isn't GreenFarm's: sellers' goods, riders' part of
 * delivery and tax are only passing through. Period figures count by the day an order was paid; "Right now" is today's.
 * Paid Product Boosts, Official Store adverts and brand adverts count as income too (2026-12-22); the Revenue page shows each source.
 *
 * Props: none. State: the period. Hooks: useResource. API: GET /admin/finance/overview (finance:read). Every sum comes
 * from the server; this page adds nothing up itself.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { BanknoteIcon, HandCoinsIcon, LandmarkIcon, LeafIcon } from "lucide-react";
import PageHeader from "../../../components/admin/PageHeader";
import Panel from "../../../components/admin/Panel";
import StatCard from "../../../components/admin/StatCard";
import { Segmented } from "../../../components/admin/Filters";
import { ErrorState, LoadingState, Notice } from "../../../components/admin/States";
import { financeApi, type FinanceOverview as Overview } from "../../../frontApisRoute/finance";
import { useResource } from "../../../hooks/useResource";
import { date, money, plural } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

const PERIODS = [{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }, { value: "365", label: "1 year" }] as const;
type Period = typeof PERIODS[number]["value"];
const minus = (value: number) => (value ? `−${money(value)}` : money(0));

function Figures({ data }: { data: Overview }) {
  const { now } = data;
  const rows: [string, string][] = [
    ["GreenFarm's own goods sold", money(data.ownGoods.sold)],
    ["Percentage kept from sellers", money(data.commission.taken)],
    ["Delivery fees", money(data.delivery.fees)],
    ["Product Boosts and Official Store adverts", money(Math.round((data.boosts.products.amount + data.boosts.stores.amount) * 100) / 100)],
    ["Brand adverts", money(data.brandAdverts.amount)],
    ["Riders' part of delivery", minus(data.delivery.riders)],
    ["Refunds and percentages given back", minus(Math.round((data.ownGoods.refunded + data.commission.returned + data.delivery.refunded) * 100) / 100)],
  ];
  return (
    <>
      <section className={ui.statGrid} aria-label="Money figures">
        <StatCard label="GreenFarm's income" icon={LeafIcon} value={money(data.income)} note="Yours to keep, before your own costs" />
        <StatCard label="Collected from customers" icon={BanknoteIcon} value={money(data.collected)} note={plural(data.orders, "paid order")} />
        <StatCard label="Owed to sellers now" icon={HandCoinsIcon} tone="warning" value={money(now.sellers.total)} note={`${money(now.sellers.ready)} can be paid`} to="/admin/finance/sellers" />
        <StatCard label="Tax collected" icon={LandmarkIcon} value={money(Math.round((data.tax.collected - data.tax.refunded) * 100) / 100)} note={data.tax.on ? "Keep this aside, it isn't income" : "Tax is switched off now"} to="/admin/finance/settings" />
      </section>
      <div className={styles.mainGrid}>
        <div className={styles.stack16}>
          <Panel title="How GreenFarm's income adds up" description="Orders delivered and paid in this period, and the boosts and adverts paid for in it.">
            <dl className={styles.summaryList}>
              {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
              <div className={styles.totalRow}><dt>GreenFarm's income</dt><dd>{money(data.income)}</dd></div>
            </dl>
          </Panel>
          <Panel title="Where customers' money went" description="What customers paid in this period, by who it belongs to.">
            <dl className={styles.summaryList}>
              <div><dt>Sellers' goods</dt><dd>{money(data.sellerGoods)}</dd></div>
              <div><dt>GreenFarm's own goods</dt><dd>{money(data.ownGoods.sold)}</dd></div>
              <div><dt>Delivery fees</dt><dd>{money(data.delivery.fees)}</dd></div>
              <div><dt>Tax</dt><dd>{money(data.tax.collected)}</dd></div>
              <div className={styles.totalRow}><dt>Customers paid</dt><dd>{money(data.collected)}</dd></div>
              <div><dt>Given back in {plural(data.refunds.count, "refund")}</dt><dd>{minus(data.refunds.total)}</dd></div>
            </dl>
          </Panel>
        </div>
        <Panel title="Right now" description="Money on its way, whatever the period above.">
          <dl className={styles.summaryList}>
            <div><dt><Link className={styles.textLink} to="/admin/delivery/cash">Cash with riders</Link></dt><dd>{money(now.cashWithRiders)}</dd></div>
            <div><dt><Link className={styles.textLink} to="/admin/delivery/cash?tab=mobile-money">Mobile money to check</Link></dt><dd>{money(now.mobileMoneyToCheck.amount)}</dd></div>
            <div><dt><Link className={styles.textLink} to="/admin/delivery/cash?tab=missing">Missing from riders</Link></dt><dd>{money(now.shortages)}</dd></div>
            <div className={styles.totalRow}><dt>Owed to sellers</dt><dd>{money(now.sellers.total)}</dd></div>
            <div><dt>Not with GreenFarm yet</dt><dd>{money(now.sellers.waiting)}</dd></div>
            <div><dt>In the waiting days</dt><dd>{money(now.sellers.holding)}</dd></div>
            <div><dt>Can be paid</dt><dd>{money(now.sellers.ready)}</dd></div>
            {now.sellers.corrections !== 0 && <div><dt>Refunds and corrections</dt><dd>{now.sellers.corrections < 0 ? minus(-now.sellers.corrections) : money(now.sellers.corrections)}</dd></div>}
            <div><dt>Being sent</dt><dd>{money(now.sellers.sending)}</dd></div>
            <div className={styles.totalRow}><dt>Paid to sellers in this period</dt><dd>{money(data.paidToSellers.amount)}</dd></div>
          </dl>
        </Panel>
      </div>
    </>
  );
}

export default function FinanceOverview() {
  const [period, setPeriod] = useState<Period>("30");
  const { data, error, loading, reload } = useResource(`admin-finance:${period}`, () => financeApi.overview(Number(period)));
  return (
    <>
      <PageHeader title="Money overview" description="What GreenFarm earns, and what it only holds for sellers, riders and tax."
        actions={<Segmented<Period> label="Period" value={period} onChange={setPeriod} options={[...PERIODS]} />} />
      {data && !data.commissionOn && <Notice tone="info">
        {data.commissionStartsAt ? `GreenFarm starts keeping its percentage on ${date(data.commissionStartsAt)}. Until then sellers receive their full price.` : "GreenFarm keeps no percentage yet, so sellers receive their full price."} <Link to="/admin/finance/settings" className={styles.textLink}>Tax & money settings</Link>
      </Notice>}
      {!!data?.now.sellers.late && <Notice>{plural(data.now.sellers.late, "seller")} should have been paid already. <Link to="/admin/finance/sellers" className={styles.textLink}>Pay sellers</Link></Notice>}
      {data ? <div aria-busy={loading} className={styles.stack16}><Figures data={data} /></div> : error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState label="Adding up the money" />}
    </>
  );
}
