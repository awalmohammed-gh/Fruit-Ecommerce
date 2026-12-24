/**
 * DeliveryEarnings (/delivery-partner/earnings): the rider's own part of the delivery fees. Module: pages/delivery.
 *
 * The chosen period decides the total, the chart (earnings/EarningsChart) and the days or months below it, each opening
 * to its orders (earnings/EarningsRow). Beside them: how the money is made, and the cash that belongs to GreenFarm.
 * GreenFarm doesn't record paying riders, so the page says what was earned and never that it was paid or is owed.
 * The address holds the period (?period=). API: deliveryApi.historyTotals (the period and the days before it) and
 * summary (the cash). It follows the rider's own deliveries live; the cash also every 30 seconds, for a hand-in.
 * Words and dates: utils/riderEarnings.ts.
 */
import { Link, useSearchParams } from "react-router-dom";
import { ArrowDownRight, ArrowUpRight, Banknote, Coins, Info, Wallet } from "lucide-react";
import { ErrorCard } from "../../components/Delivery/States";
import { deliveryApi } from "../../frontApisRoute/delivery";
import { riderLive, useLiveChanges } from "../../hooks/useLiveChanges";
import { useResource } from "../../hooks/useResource";
import { useVisiblePolling } from "../../hooks/useVisiblePolling";
import { cedis } from "../../utils/delivery";
import { comparison, EARNING_PERIODS, earningBars, earningPeriodFrom, earningRange } from "../../utils/riderEarnings";
import { periodName } from "../../utils/riderHistory";
import { usePartner } from "./DeliveryLayout";
import EarningsChart from "./earnings/EarningsChart";
import EarningsRow from "./earnings/EarningsRow";
import { PageTop, PeriodTabs } from "./PageTop";
import styles from "./DeliveryEarnings.module.css";

export default function DeliveryEarnings() {
  const { partner } = usePartner();
  const [params, setParams] = useSearchParams();
  const period = earningPeriodFrom(params.get("period"));
  const range = earningRange(period);

  // The key and the answer both name the days, so one period's money never stands under another's name.
  const result = useResource(`rider-earnings:${partner._id}:${range.now.from}:${range.now.to}`, async () => {
    const [now, before] = await Promise.all([deliveryApi.historyTotals(range.now), deliveryApi.historyTotals(range.before)]);
    return { totals: now.totals, before: before.totals, period };
  }, `${partner._id}:${period}`);
  const summary = useResource(`rider-cash:${partner._id}`, deliveryApi.summary, partner._id);
  useLiveChanges(riderLive(partner._id), "deliveries", () => { result.reload(); summary.reload(); });
  useVisiblePolling(summary.reload, 30_000);

  const totals = result.data?.totals;
  const bars = totals && earningBars(period, totals.days);
  const worked = bars?.filter(({ delivered }) => delivered > 0).reverse();
  const change = result.data && comparison(result.data.totals.earned, result.data.before.earned);
  const before = EARNING_PERIODS.find(({ key }) => key === period)!.before;
  const cash = summary.data?.summary.cash;

  return (
    <div className={styles.page}>
      <PageTop icon={Coins} title="Earnings" text="Your part of the delivery fee for every order you delivered." />
      <PeriodTabs periods={EARNING_PERIODS} chosen={period} onChoose={(key) => setParams(key ? { period: key } : {}, { replace: true })} />

      <div className={styles.columns}>
        <div className={styles.main}>
          {result.error && !totals ? <ErrorCard message={result.error} onRetry={result.reload} />
            : !totals || !bars || !worked ? <div className={styles.loading} role="status" aria-label="Loading your earnings" />
            : <>
              <section className={styles.panel} aria-label="Earned in this period">
                <div className={styles.head}>
                  <div>
                    <h2>You earned</h2>
                    <p className={styles.total}>{cedis(totals.earned)}</p>
                    <p className={styles.quiet}>{periodName(range.now)}</p>
                    {change && <p className={styles.change} data-way={change.way}>
                      {change.way === "up" && <ArrowUpRight aria-hidden="true" />}{change.way === "down" && <ArrowDownRight aria-hidden="true" />}
                      {change.way === "same" ? `The same as ${before}` : `${cedis(change.amount)} ${change.way === "up" ? "more" : "less"} than ${before}`}
                    </p>}
                  </div>
                  <dl>
                    <div><dt>Orders delivered</dt><dd>{totals.delivered}</dd></div>
                    <div><dt>Average per order</dt><dd>{totals.delivered ? cedis(totals.earned / totals.delivered) : "–"}</dd></div>
                    <div><dt>Days worked</dt><dd>{totals.days.length}</dd></div>
                  </dl>
                </div>
                <EarningsChart key={period} bars={bars} />
              </section>

              <section className={styles.panel} aria-labelledby="earned-by">
                <h2 id="earned-by">{period === "12-months" ? "Month by month" : "Day by day"}</h2>
                {totals.delivered > 0 && !totals.earned && <p className={styles.note}><Info aria-hidden="true" /><span>These orders earned nothing: their delivery was free, or no rider's part was set when they were placed.</span></p>}
                {worked.length ? worked.map((bar) => <EarningsRow key={`${bar.from}:${bar.to}`} bar={bar} owner={partner._id} />)
                  : <p className={styles.empty}>No deliveries in this period. Orders you deliver appear here with what you earned.</p>}
              </section>
            </>}
        </div>

        <aside className={styles.side}>
          <section className={styles.panel} aria-labelledby="pay-works">
            <h2 id="pay-works"><Wallet aria-hidden="true" />How your earnings work</h2>
            <ul>
              <li>You get a part of the delivery fee the customer pays.</li>
              <li>The amount is fixed when the customer places the order.</li>
              <li>You earn it when the order is delivered. Failed and declined orders earn nothing.</li>
              <li>With free delivery there is no fee, so the order earns GH₵0.00.</li>
            </ul>
            <p className={styles.quiet}>This page shows what you earned, not what GreenFarm has already paid you. Ask the office about payments.</p>
          </section>
          <section className={styles.panel} aria-labelledby="cash-with-you">
            <h2 id="cash-with-you"><Banknote aria-hidden="true" />Cash with you</h2>
            <p className={styles.cash}>{cash ? cedis(cash.held) : summary.error ? "Couldn't load" : "–"}</p>
            <p className={styles.quiet}>{cash && !cash.held ? "Nothing to hand in." : "Customers' payments to hand in at the office. This is not part of your earnings."}</p>
            {!!cash?.missing && <p className={styles.missing}>{cedis(cash.missing)} is still missing from an earlier hand-in.</p>}
            <Link to="/delivery-partner/dashboard">See it on your dashboard</Link>
          </section>
        </aside>
      </div>
    </div>
  );
}
