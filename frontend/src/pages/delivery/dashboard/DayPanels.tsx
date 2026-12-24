/**
 * The rider's day beside the current stop. Module: pages/delivery/dashboard.
 * - DayTrack: one bar piece for each stop of the day (delivered, not delivered, under way, waiting), with the counts.
 * - RunPanel: the accepted stops that come after this one, and what was finished today.
 * - CashPanel: the cash to hand in against the office's limit, today's money, and money missing from past hand-ins.
 * Numbers come from GET /api/delivery/summary (`day` and `cash`) and the open deliveries; nothing is estimated.
 */
import { Link } from "react-router-dom";
import { Check, ChevronRight, X } from "lucide-react";
import type { DeliverySummary } from "../../../frontApisRoute/delivery";
import { cedis, deliveryStatusLabel, time } from "../../../utils/delivery";
import { customerOf, sellerOf, stopTask, type Stop } from "../../../utils/riderRun";
import styles from "../DeliveryDashboard.module.css";

export function DayTrack({ day, moving, waiting }: { day: DeliverySummary["day"]; moving: number; waiting: number }) {
  const kinds = [
    { key: "delivered", label: "Delivered", count: day?.delivered ?? 0, always: true },
    { key: "failed", label: "Not delivered", count: day?.failed ?? 0 },
    { key: "moving", label: "Under way", count: moving, always: true },
    { key: "waiting", label: "New", count: waiting },
  ];
  const pieces = kinds.flatMap(({ key, count }) => Array.from({ length: count }, (_, index) => ({ id: `${key}-${index}`, key })));
  return (
    <section className={styles.day} aria-label="Your stops today">
      <div className={styles.track} aria-hidden="true">{pieces.length ? pieces.map((piece) => <span key={piece.id} data-kind={piece.key} />) : <span />}</div>
      <dl>
        {kinds.filter(({ always, count }) => always || count > 0).map(({ key, label, count }) => (
          <div key={key} data-kind={key}><dt>{label}</dt><dd>{count}</dd></div>
        ))}
      </dl>
    </section>
  );
}

export function RunPanel({ later, summary, error, busy }: { later: Stop[]; summary: DeliverySummary | null; error: string | null; /** A stop is under way now. */ busy: boolean }) {
  const finished = summary?.day?.finished ?? [];
  const done = (summary?.day?.delivered ?? 0) + (summary?.day?.failed ?? 0);
  return (
    <section className={styles.panel} aria-labelledby="run-heading">
      <div className={styles.panelHead}><h2 id="run-heading">Your run today</h2></div>
      {busy && <h3 className={styles.runTitle}>After this stop</h3>}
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
      <div className={styles.panelHead}><h2 id="cash-heading">Cash with you</h2></div>
      {error ? <div role="alert"><p className={styles.quiet}>Couldn't load your cash. {error}</p><button type="button" className={styles.panelLink} onClick={onRetry}>Try again</button></div> : <p className={styles.quiet}>Loading…</p>}
    </section>
  );
  const { held, heldOrders, limit } = cash;
  const share = limit > 0 ? Math.min(100, Math.round((held / limit) * 100)) : 0;
  const level = limit > 0 && held >= limit ? "full" : share >= 80 ? "near" : "ok";
  return (
    <section className={styles.panel} aria-labelledby="cash-heading">
      <div className={styles.panelHead}><h2 id="cash-heading">Cash with you</h2></div>
      <p className={styles.cashValue}>{cedis(held)}</p>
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
