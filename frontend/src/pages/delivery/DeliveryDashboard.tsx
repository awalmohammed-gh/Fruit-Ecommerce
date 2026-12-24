/**
 * DeliveryDashboard (/delivery-partner/dashboard): the delivery partner's home. Module: pages/delivery.
 *
 * Built around the rider's run: the stop to work on now comes first, then deliveries waiting for a yes or no, then the
 * rest of the day and the cash. One customer's order from several sellers is one stop (utils/riderRun.ts), so the page
 * never offers a step the server would refuse. Parts: dashboard/CurrentStop, NewStops and DayPanels.
 * On top, only when true: money missing from past hand-ins, and cash over the office's limit.
 * Hooks: useActiveDeliveries (live, and every 30 seconds), useDeliveryActions, useLocationShare, usePartner. The server
 * only sends customer details for the partner's own current deliveries.
 */
import { Link } from "react-router-dom";
import { TriangleAlert } from "lucide-react";
import { useLocationShare } from "../../components/Delivery/useLocationShare";
import { ErrorCard } from "../../components/Delivery/States";
import { useDeliveryActions } from "../../components/Delivery/useDeliveryActions";
import { cedis } from "../../utils/delivery";
import { firstName, planRun } from "../../utils/riderRun";
import CurrentStop from "./dashboard/CurrentStop";
import NewStops from "./dashboard/NewStops";
import { CashPanel, DayTrack, RunPanel } from "./dashboard/DayPanels";
import { useActiveDeliveries } from "./useActiveDeliveries";
import { usePartner } from "./DeliveryLayout";
import styles from "./DeliveryDashboard.module.css";

const dateFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Accra", weekday: "long", day: "numeric", month: "long" });
const hourFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Accra", hour: "numeric", hourCycle: "h23" });
const greeting = (now: Date) => {
  const hour = Number(hourFormat.format(now));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
};

export default function DeliveryDashboard() {
  const { partner } = usePartner();
  const { deliveries, summary, summaryError, loaded, error, reload } = useActiveDeliveries();
  const actions = useDeliveryActions(reload);
  const location = useLocationShare(deliveries, loaded);
  const { current, later, fresh } = planRun(deliveries);
  const now = new Date();
  const cash = summary?.cash;
  const overLimit = cash && cash.limit > 0 && cash.held >= cash.limit;

  return (
    <div className={styles.dashboard}>
      <header className={styles.top}>
        <div>
          <p className={styles.date}><time dateTime={now.toISOString()}>{dateFormat.format(now)}</time></p>
          <h1>{greeting(now)}, {firstName(partner.fullName)}</h1>
        </div>
        {loaded && summary && <DayTrack day={summary.day} moving={later.length + (current ? 1 : 0)} waiting={fresh.length} />}
      </header>

      {!!cash?.missing && <p className={styles.alert} role="status"><TriangleAlert aria-hidden="true" /><span><strong>{cedis(cash.missing)} was missing from your hand-ins.</strong> Speak to the GreenFarm office about it.</span></p>}
      {overLimit && <p className={styles.alert} role="status"><TriangleAlert aria-hidden="true" /><span><strong>Hand in your {cedis(cash.held)} at the GreenFarm office</strong> before your next delivery.</span></p>}

      <div className={styles.columns}>
        <div className={styles.main}>
          {error ? <ErrorCard message={error} onRetry={reload} />
            : !loaded ? <div className={styles.loading} role="status" aria-label="Loading your deliveries" />
            : <>
              {current && <CurrentStop key={current.id} stop={current} actions={actions} location={location} />}
              <NewStops stops={fresh} actions={actions} />
              {!deliveries.length && <section className={styles.clear}>
                <h2>Nothing to deliver right now</h2>
                <p>A new delivery shows here as soon as GreenFarm gives it to you. There is no need to refresh the page.</p>
                {!!summary?.completed && <p>You have delivered {summary.completed} {summary.completed === 1 ? "order" : "orders"} with GreenFarm. <Link to="/delivery-partner/history">See your history</Link></p>}
              </section>}
            </>}
        </div>
        <aside className={styles.side} aria-label="Your day and cash">
          <RunPanel later={later} summary={summary} error={summaryError} busy={!!current} />
          <CashPanel summary={summary} error={summaryError} onRetry={reload} />
        </aside>
      </div>
      {actions.dialogs}
    </div>
  );
}
