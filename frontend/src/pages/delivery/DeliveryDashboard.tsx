/**
 * DeliveryDashboard (/delivery-partner/dashboard): the delivery partner's home. Module: pages/delivery.
 *
 * From the top: the greeting, four counts that open their own page, the stop to work on now with the cash and today's
 * route beside it, then the deliveries waiting for a yes or no. One customer's order from several sellers is one stop
 * (utils/riderRun.ts), so the page never offers a step the server would refuse. Live location is always on while an
 * order is carried; its state is drawn in the page header (DeliveryLayout's locationSlot).
 * Parts: dashboard/CurrentStop, NewStops and DayPanels.
 * On top, only when true: money missing from past hand-ins, cash over the office's limit, and live location blocked.
 * Hooks: useActiveDeliveries (live, and every 30 seconds), useDeliveryActions, useLocationShare, usePartner. The server
 * only sends customer details for the partner's own current deliveries.
 */
import { Link } from "react-router-dom";
import { createPortal } from "react-dom";
import { CalendarDays, MapPin, Package, TriangleAlert } from "lucide-react";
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

const dateFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Accra", weekday: "long", day: "numeric", month: "long", year: "numeric" });
const hourFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Accra", hour: "numeric", hourCycle: "h23" });
const greeting = (now: Date) => {
  const hour = Number(hourFormat.format(now));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
};

/** Live location is always on while an order is carried: the header says so, there is nothing to switch. */
const LOCATION = {
  on: { word: "ON", title: "Customers can follow you while you carry their order" },
  off: { word: "READY", title: "Turns on by itself when you pick up an order" },
  blocked: { word: "OFF", title: "This phone doesn't allow GreenFarm to see its location" },
};

export default function DeliveryDashboard() {
  const { partner, locationSlot } = usePartner();
  const { deliveries, summary, summaryError, loaded, error, reload } = useActiveDeliveries();
  const actions = useDeliveryActions(reload);
  const location = useLocationShare(deliveries, loaded);
  const { current, later, fresh } = planRun(deliveries);
  const now = new Date();
  const cash = summary?.cash;
  const overLimit = cash && cash.limit > 0 && cash.held >= cash.limit;

  // Counted in orders, like the menu's badge and the pages the cards open. A stop can hold several sellers' orders.
  const waiting = deliveries.filter(({ status }) => status === "Assigned").length;
  const moving = deliveries.length - waiting;

  return (
    <div className={styles.dashboard}>
      {locationSlot && createPortal(<p className={styles.locationPill} data-state={location.state} title={LOCATION[location.state].title}><MapPin size={16} aria-hidden="true" /><span>Live location</span> {LOCATION[location.state].word}</p>, locationSlot)}
      <header className={styles.top}>
        <div>
          <p className={styles.date}><CalendarDays size={18} /><time dateTime={now.toISOString()}>{dateFormat.format(now)}</time></p>
          <h1>{greeting(now)}, {firstName(partner.fullName)} <span aria-hidden="true">👋</span></h1>
          {loaded && <p>You have {moving} active {moving === 1 ? "delivery" : "deliveries"} and {waiting} new {waiting === 1 ? "request" : "requests"}.</p>}
        </div>
      </header>
      <DayTrack summary={summary} moving={loaded ? moving : null} waiting={loaded ? waiting : null} />

      {!!cash?.missing && <p className={styles.alert} role="status"><TriangleAlert aria-hidden="true" /><span><strong>{cedis(cash.missing)} was missing from your hand-ins.</strong> Speak to the GreenFarm office about it.</span></p>}
      {overLimit && <p className={styles.alert} role="status"><TriangleAlert aria-hidden="true" /><span><strong>Hand in your {cedis(cash.held)} at the GreenFarm office</strong> before your next delivery.</span></p>}

      {location.state === "blocked" && <p className={styles.alert} role="status"><TriangleAlert aria-hidden="true" /><span><strong>Your live location is blocked,</strong> so customers can't follow their order. Allow location for GreenFarm in your phone's browser settings, then <button type="button" onClick={location.retry}>try again</button>.</span></p>}

      <div className={styles.columns}>
        <div className={styles.main}>
          {error ? <ErrorCard message={error} onRetry={reload} />
            : !loaded ? <div className={styles.loading} role="status" aria-label="Loading your deliveries" />
            : <>
              {current && <CurrentStop key={current.id} stop={current} actions={actions} />}
              {!current && <section className={styles.clear}>
                <Package size={32} color="#127239" /><h2>No active delivery</h2>
                <p>{fresh.length ? "Accept a request below to start your next delivery." : "Your next assignment will appear here automatically."}</p>
                {!!summary?.completed && <p>You have delivered {summary.completed} {summary.completed === 1 ? "order" : "orders"} with GreenFarm. <Link to="/delivery-partner/history">See your history</Link></p>}
              </section>}
            </>}
        </div>
        <aside className={styles.side} aria-label="Your day and cash">
          <CashPanel summary={summary} error={summaryError} onRetry={reload} />
          <RunPanel later={current ? [current, ...later] : later} summary={summary} error={summaryError} busy={!!current} />
        </aside>
      </div>
      {loaded && <NewStops stops={fresh} actions={actions} />}
      {actions.dialogs}
    </div>
  );
}
