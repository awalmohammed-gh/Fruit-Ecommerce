/**
 * The rider's day beside the current stop. Module: pages/delivery/dashboard.
 * - DayTrack: four cards (in progress, new, completed today, today's earnings), counted in orders. Each opens its page.
 * - RunPanel: the accepted stops in the order to work them, and what was finished today.
 * - CashPanel: the cash to hand in against the office's limit, today's money, and money missing from past hand-ins.
 * Numbers come from GET /api/delivery/summary (`day`, `activity`, `earnings` and `cash`) and the open deliveries; nothing is estimated.
 */
import { Link } from "react-router-dom";
import { Check, ChevronRight, CircleCheck, Coins, Package, Route, Truck, Wallet, X } from "lucide-react";
import type { DeliverySummary } from "../../../frontApisRoute/delivery";
import { cedis, deliveryStatusLabel, time } from "../../../utils/delivery";
import { customerOf, sellerOf, stopTask, type Stop } from "../../../utils/riderRun";
import styles from "../DeliveryDashboard.module.css";

export function DayTrack({ summary, moving, waiting }: { summary: DeliverySummary | null; moving: number | null; waiting: number | null }) {
  const cards = [
    { label: "In Progress", value: moving, hint: "Currently on delivery", icon: Truck, to: "deliveries?show=in-progress" },
    { label: "New Requests", value: waiting, hint: "Waiting for your response", icon: Package, to: "deliveries?show=to-accept" },
    { label: "Completed Today", value: summary?.activity?.completed, hint: "Deliveries completed", icon: CircleCheck, to: "history?period=today&status=Delivered" },
    { label: "Today's Earnings", value: summary?.earnings && cedis(summary.earnings.total), hint: "Your delivery earnings", icon: Coins, to: "earnings" },
  ];
  return <nav className={styles.metrics} aria-label="Delivery overview">
    {cards.map(({ label, value, hint, icon: Icon, to }) => <Link key={label} to={`/delivery-partner/${to}`}>
      <i><Icon /></i><div><b>{value ?? "—"}</b><strong>{label}</strong><small>{hint}</small></div><ChevronRight size={18} />
    </Link>)}
  </nav>;
}

export function RunPanel({ later, summary, error, busy }: { later: Stop[]; summary: DeliverySummary | null; error: string | null; /** A stop is under way now. */ busy: boolean }) {
  const finished = summary?.day?.finished ?? [];
  const done = (summary?.day?.delivered ?? 0) + (summary?.day?.failed ?? 0);
  return (
    <section className={styles.panel} aria-labelledby="run-heading">
      <div className={styles.panelHead}><Route size={22} /><h2 id="run-heading">Today's Route</h2></div>
      {busy && <h3 className={styles.runTitle}>Accepted stops</h3>}
      {later.length ? <ol className={styles.runList}>
        {later.map((stop) => (
          <li key={stop.id}>
            <Link to={`/delivery-partner/deliveries/${stop.next._id}`}>
              <span><strong>{customerOf(stop)}</strong><span>{stopTask(stop).kind === "collect" ? `Collect from ${sellerOf(stop.next)}` : deliveryStatusLabel(stop.next.status)}</span></span>
              <ChevronRight aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ol> : busy && <p className={styles.quiet}>Nothing else accepted.</p>}
      <h3 className={styles.runTitle}>Finished</h3>
      {finished.length ? <ul className={styles.runList}>
        {finished.map((stop) => (
          <li key={stop._id}>
            <Link to={`/delivery-partner/deliveries/${stop._id}`}>
              <span className={styles.outcome} data-ok={stop.status === "Delivered"} aria-hidden="true">{stop.status === "Delivered" ? <Check /> : <X />}</span>
              <span><strong>{stop.numbers.map((number) => `#${number}`).join(" + ") || "Delivery"}</strong>
                <span>{stop.status === "Delivered" ? "Delivered" : "Not delivered"} at {time(stop.completedAt)}</span></span>
              {stop.amount > 0 && <span className={styles.runMoney}>{cedis(stop.amount)}<span>{stop.method === "mobile-money" ? "Mobile money" : "Cash"}</span></span>}
            </Link>
          </li>
        ))}
      </ul> : <p className={styles.quiet}>{summary ? "Nothing yet today." : error ? "Couldn't load this." : "Loading…"}</p>}
      <Link to="/delivery-partner/history" className={styles.panelLink}>{done > finished.length ? `See all ${done} and earlier days` : "Delivery history"}</Link>
    </section>
  );
}

export function CashPanel({ summary, error, onRetry }: { summary: DeliverySummary | null; error: string | null; onRetry: () => void }) {
  const cash = summary?.cash;
  if (!cash) return (
    <section className={styles.panel} aria-labelledby="cash-heading">
      <div className={styles.panelHead}><Wallet size={22} /><h2 id="cash-heading">Cash &amp; Collections</h2></div>
      {error ? <div role="alert"><p className={styles.quiet}>Couldn't load your cash. {error}</p><button type="button" className={styles.panelLink} onClick={onRetry}>Try again</button></div> : <p className={styles.quiet}>Loading…</p>}
    </section>
  );
  const { held, heldOrders, limit } = cash;
  const share = limit > 0 ? Math.min(100, Math.round((held / limit) * 100)) : 0;
  const level = limit > 0 && held >= limit ? "full" : share >= 80 ? "near" : "ok";
  return (
    <section className={styles.panel} aria-labelledby="cash-heading">
      <div className={styles.panelHead}><Wallet size={22} /><h2 id="cash-heading">Cash &amp; Collections</h2></div>
      <div className={styles.cashHighlight}><strong>Cash with you</strong><p className={styles.cashValue}>{cedis(held)}</p></div>
      <p className={styles.quiet}>{held ? `From ${heldOrders} ${heldOrders === 1 ? "order" : "orders"}, to hand in at the office` : "Nothing to hand in"}</p>
      {limit > 0 && <>
        <div className={styles.meter} data-level={level} role="meter" aria-label="Cash held against the office's limit" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(held, limit)} aria-valuetext={`${cedis(held)} of ${cedis(limit)}`}><span style={{ width: `${share}%` }} /></div>
        <p className={styles.quiet}>{level === "full" ? `You have reached the ${cedis(limit)} limit` : `Hand in before ${cedis(limit)}`}</p>
      </>}
      <dl className={styles.cashRows}>
        <div><dt>Cash taken today</dt><dd>{cedis(cash.collected)}</dd></div>
        <div><dt>Mobile money today</dt><dd>{cedis(cash.mobileMoney)}</dd></div>
        <div><dt>Still to collect</dt><dd>{cedis(Math.max(0, cash.expected - cash.collected - cash.mobileMoney))}</dd></div>
      </dl>
    </section>
  );
}
