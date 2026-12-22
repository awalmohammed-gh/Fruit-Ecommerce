/**
 * DeliveryDashboard (/delivery-partner/dashboard): the delivery partner's home (feature: delivery partner portal): the
 * day's numbers, the delivery on the road with its steps, directions, customer contact and next action, the queue of
 * new deliveries, and live location sharing. Module: pages/delivery.
 * Hooks: useActiveDeliveries (refreshed every 30 seconds), useDeliveryActions, useLocationShare, usePartner. The server
 * only sends customer details for the partner's own current deliveries.
 * Below the day's numbers, "Needs Your Attention" (components/dashboard/ActionCenter.tsx): the rider's own deliveries to
 * accept and on the road, ones finished in the last days, and missing hand-in cash (GET /api/delivery/attention). It asks
 * again whenever the deliveries above change (accepting one moves it at once).
 * A part of a trip (one checkout for several sellers, since 2026-12-22) says so, and the amount to collect is the
 * trip's, taken once.
 */
import { Link } from "react-router-dom";
import {
  ArrowRight, Banknote, ChevronRight, CircleCheck, Clock, Hourglass, Landmark, MapPin, MessageSquareText,
  Navigation, Package, Phone, ShoppingBag, Store, Sun, TriangleAlert, Trophy, Truck,
} from "lucide-react";
import { MomoStatus, PrimaryAction } from "../../components/Delivery/DeliveryCard";
import DeliverySteps from "../../components/Delivery/DeliverySteps";
import { useLocationShare } from "../../components/Delivery/LocationShare";
import { ErrorCard } from "../../components/Delivery/States";
import { useDeliveryActions } from "../../components/Delivery/useDeliveryActions";
import { deliveryApi, type DeliverySummary, type PartnerDelivery } from "../../frontApisRoute/delivery";
import { cedis, deliveryDirections, deliveryStatusLabel, deliveryTone, time } from "../../utils/delivery";
import { tripDue } from "../../utils/doorPayment";
import { tripStepLabel } from "../../utils/oneCheckout";
import { useActiveDeliveries } from "./useActiveDeliveries";
import { usePartner } from "./DeliveryLayout";
import styles from "./DeliveryDashboard.module.css";
import ActionCenter from "../../components/dashboard/ActionCenter";

const dateFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Accra", weekday: "long", day: "numeric", month: "long" });
const hourFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Accra", hour: "numeric", hourCycle: "h23" });
const detailsPath = (id: string) => `/delivery-partner/deliveries/${id}`;
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const percent = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0);

/** One line about the day, from the live numbers only. */
function dayLine(summary: DeliverySummary | null, open: number, loaded: boolean) {
  if (!summary || !loaded) return "Loading your deliveries for today.";
  const moving = summary.inProgress;
  if (!open) return summary.activity?.completed ? `All done for now: ${plural(summary.activity.completed, "delivery", "deliveries")} completed today.` : "No deliveries assigned to you right now.";
  const toGo = `${plural(open, "delivery", "deliveries")} to go`;
  return moving ? `${toGo}, ${moving} on the move.` : `${toGo}. Accept the next one to get started.`;
}

function Progress({ value, label }: { value: number; label: string }) {
  return (
    <div className={styles.progress} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
      <span style={{ width: `${value}%` }} />
    </div>
  );
}

function ActiveDelivery({ delivery, actions, location, position, total }: {
  delivery: PartnerDelivery;
  actions: ReturnType<typeof useDeliveryActions>;
  location: ReturnType<typeof useLocationShare>;
  position: number;
  total: number;
}) {
  const { order, status } = delivery;
  const busy = actions.working === delivery._id;
  const path = detailsPath(delivery._id);
  const phone = order?.recipient.phone;
  const items = order?.items.reduce((count, item) => count + item.quantity, 0) ?? 0;
  const street = order ? [order.address.line1, order.address.line2].filter(Boolean).join(", ") : "";
  const area = order ? [order.address.city, order.address.region].filter(Boolean).join(", ") : "";
  // One checkout for several sellers (since 2026-12-22): this part travels with others, collected once at the door.
  const trip = order?.trip && order.trip.parts.length > 1 ? order.trip : null;

  return (
    <article className={styles.activeCard} aria-labelledby="active-recipient">
      <header className={styles.activeHeader}>
        <div className={styles.activeTitle}>
          <p className={styles.overline}>
            <Link to={path}>{order ? `Order #${order.number}` : "Delivery details"}</Link>
            <span aria-hidden="true">·</span><span className={styles.nowrap}><Clock aria-hidden="true" />Assigned {time(delivery.assignedAt)}</span>
            {total > 1 && <><span aria-hidden="true">·</span><span className={styles.nowrap}>{position} of {total}</span></>}
          </p>
          <h3 id="active-recipient">{order?.recipient.name ?? "Delivery"}</h3>
          {order && <p className={styles.address}><MapPin aria-hidden="true" /><span>{street}{area && <>, {area}</>}{order.address.digitalAddress && <span className={styles.gps}>GPS {order.address.digitalAddress}</span>}</span></p>}
          {trip && order && <p className={styles.tripLine}>{tripStepLabel(Math.max(0, trip.parts.findIndex((part) => part._id === order._id)), trip.parts.length)}: {trip.parts.map((part) => part.seller).join(", ")}</p>}
        </div>
        <span className={styles.pill} data-tone={deliveryTone(status)}>{deliveryStatusLabel(status)}</span>
      </header>

      <DeliverySteps status={status} className={styles.steps} />

      {order && <div className={styles.quick}>
        <a href={deliveryDirections(order.address)} target="_blank" rel="noopener noreferrer" className={styles.quickButton}>
          <Navigation aria-hidden="true" />Navigate
        </a>
        {phone && <a href={`tel:${phone}`} className={styles.quickButton}><Phone aria-hidden="true" />Call {order.recipient.name.trim().split(/\s+/)[0]}</a>}
        <button type="button" role="switch" aria-checked={location.sharing} disabled={!location.available} onClick={location.toggle}
          className={styles.quickButton} data-on={location.sharing} title={location.available ? undefined : "Available once you pick up an order"}>
          <span className={styles.liveDot} aria-hidden="true" />{location.sharing ? "Sharing location" : "Share location"}
        </button>
      </div>}

      {order && <dl className={styles.facts}>
        {/* Phase 11: an independent seller's order is collected from the seller (the details page has directions). */}
        {order.pickup && <div>
          <dt><Store aria-hidden="true" />Collect from</dt>
          <dd>{order.pickup.name}<span className={styles.itemNames}>{[order.pickup.address, order.pickup.city].filter(Boolean).join(", ") || "See the delivery details"}</span></dd>
        </div>}
        <div>
          <dt><Banknote aria-hidden="true" />Payment</dt>
          <dd data-paid={order.isPaid}>{order.isPaid ? (order.payment?.provider === "paystack" ? "Paid by mobile money: no cash" : "Paid") : trip ? <>Collect <strong>{cedis(tripDue(order.total, trip))}</strong> once, for all {trip.parts.length} parts</> : <>Collect <strong>{cedis(order.total)}</strong></>}</dd>
        </div>
        <div>
          <dt><ShoppingBag aria-hidden="true" />Items</dt>
          <dd>{plural(items, "item")}<span className={styles.itemNames}>{order.items.slice(0, 3).map((item) => `${item.quantity} × ${item.name}`).join(", ")}{order.items.length > 3 && `, +${order.items.length - 3} more`}</span></dd>
        </div>
        {order.address.landmark && <div><dt><Landmark aria-hidden="true" />Landmark</dt><dd>{order.address.landmark}</dd></div>}
      </dl>}
      {(order?.deliveryInstructions || delivery.notes) && <div className={styles.note}>
        <MessageSquareText aria-hidden="true" />
        <div>
          {order?.deliveryInstructions && <p><strong>Customer:</strong> {order.deliveryInstructions}</p>}
          {delivery.notes && <p><strong>GreenFarm:</strong> {delivery.notes}</p>}
        </div>
      </div>}

      <MomoStatus delivery={delivery} actions={actions} />
      <PrimaryAction delivery={delivery} actions={actions} className={styles.primary} />
      <footer className={styles.activeFooter}>
        {status === "Assigned"
          ? <button type="button" onClick={() => actions.decline(delivery)} disabled={busy}>Decline</button>
          : <button type="button" onClick={() => actions.fail(delivery)} disabled={busy} className={styles.report}><TriangleAlert aria-hidden="true" />Report an issue</button>}
        <Link to={path}>Full details <ChevronRight aria-hidden="true" /></Link>
      </footer>
    </article>
  );
}

export default function DeliveryDashboard() {
  const { partner } = usePartner();
  const { deliveries, summary, loaded, error, reload } = useActiveDeliveries();
  const actions = useDeliveryActions(reload);
  const location = useLocationShare(deliveries);
  const [current, ...waiting] = deliveries;
  const now = new Date();
  const hour = Number(hourFormat.format(now));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const today = summary?.activity;
  const cash = summary?.cash;
  const value = (number: number | undefined) => (summary ? number ?? 0 : "…");

  const kpis = [
    { key: "today", label: "Delivered today", icon: CircleCheck, value: !today ? "…" : today.total ? `${today.completed} of ${today.total}` : "0", progress: today ? percent(today.completed, today.total) : null, tone: "done" },
    { key: "moving", label: "On the move", hint: "Accepted, picked up or on the way", icon: Truck, value: value(summary?.inProgress), tone: "moving" },
    { key: "waiting", label: "Waiting to accept", hint: "Newly assigned to you", icon: Hourglass, value: value(summary?.assigned), tone: "waiting" },
    { key: "all", label: "Delivered all-time", hint: "With GreenFarm", icon: Trophy, value: value(summary?.completed), tone: "plain" },
  ] as const;

  return (
    <div className={styles.dashboard}>
      <header className={styles.hero}>
        <div>
          <p className={styles.date}><Sun aria-hidden="true" /><time dateTime={now.toISOString()}>{dateFormat.format(now)}</time></p>
          <h1>{greeting}, {partner.fullName.trim().split(/\s+/)[0]}</h1>
          <p className={styles.dayLine}>{dayLine(summary, deliveries.length, loaded)}</p>
        </div>
        <Link to="/delivery-partner/deliveries" className={styles.heroLink}>All deliveries<ArrowRight aria-hidden="true" /></Link>
      </header>

      <section className={styles.kpis} aria-label="Today at a glance">
        {kpis.map((kpi) => (
          <div key={kpi.key} className={styles.kpi} data-tone={kpi.tone}>
            <span className={styles.kpiIcon}><kpi.icon aria-hidden="true" /></span>
            <dl>
              <dt>{kpi.label}</dt>
              <dd>{kpi.value}</dd>
            </dl>
            {"progress" in kpi && kpi.progress !== null ? <Progress value={kpi.progress} label="Today's deliveries completed" />
              : "hint" in kpi && <p className={styles.kpiHint}>{kpi.hint}</p>}
          </div>
        ))}
      </section>

      <ActionCenter cacheKey={`rider-attention:${partner._id}:${deliveries.map((delivery) => `${delivery._id}.${delivery.status}`).join(",")}`}
        load={deliveryApi.attention} scope={partner._id} description="Your deliveries and cash, newest first, with anything urgent on top." />

      <div className={styles.columns}>
        <section aria-labelledby="current-heading" className={styles.mainColumn}>
          <div className={styles.sectionHead}>
            <h2 id="current-heading">Current delivery</h2>
            {loaded && !error && deliveries.length > 0 && <span className={styles.count}>{plural(deliveries.length, "open delivery", "open deliveries")}</span>}
          </div>
          {error ? <ErrorCard message={error} onRetry={reload} />
            : !loaded ? <div className={`${styles.activeCard} ${styles.skeleton}`} role="status" aria-label="Loading your current delivery" />
            : current ? <ActiveDelivery delivery={current} actions={actions} location={location} position={1} total={deliveries.length} />
            : <div className={styles.empty}>
              <span className={styles.emptyIcon}><Package aria-hidden="true" /></span>
              <h3>You're all caught up</h3>
              <p>New deliveries appear here as soon as GreenFarm assigns them to you, and you'll get a notification.</p>
              <Link to="/delivery-partner/history" className={styles.secondaryLink}>See your delivery history</Link>
            </div>}
        </section>

        <aside className={styles.sideColumn} aria-label="Up next and cash">
          <section className={styles.card} aria-labelledby="next-heading">
            <div className={styles.cardHead}>
              <h2 id="next-heading">Up next</h2>
              {waiting.length > 0 && <span className={styles.count}>{waiting.length}</span>}
            </div>
            {waiting.length ? <ul className={styles.queue}>
              {waiting.map((delivery) => (
                <li key={delivery._id}>
                  <Link to={detailsPath(delivery._id)} className={styles.queueLink}>
                    <span className={styles.queueMain}>
                      <strong>{delivery.order?.recipient.name ?? "Delivery"}</strong>
                      <span>{delivery.order ? `#${delivery.order.number} · ${delivery.order.address.city}` : "Open for details"}</span>
                    </span>
                    <span className={styles.pill} data-tone={deliveryTone(delivery.status)} data-size="small">{deliveryStatusLabel(delivery.status)}</span>
                    <ChevronRight aria-hidden="true" className={styles.queueChevron} />
                  </Link>
                </li>
              ))}
            </ul> : <p className={styles.muted}>{error ? "Assignments are unavailable right now." : !loaded ? "Checking your assignments..." : current ? "Nothing else waiting. We'll notify you when a new delivery is assigned." : "No deliveries waiting. We'll notify you when one is assigned."}</p>}
            {waiting.length > 0 && <Link to="/delivery-partner/deliveries" className={styles.cardLink}>Manage all deliveries<ChevronRight aria-hidden="true" /></Link>}
          </section>

          <section className={styles.card} aria-labelledby="cash-heading">
            <div className={styles.cardHead}>
              <h2 id="cash-heading">Cash you hold</h2>
              <Banknote aria-hidden="true" className={styles.cardIcon} />
            </div>
            <p className={styles.cashValue}>{cash ? cedis(cash.held) : "…"}<span>{cash?.held ? `from ${plural(cash.heldOrders, "order")}, to hand in` : "to hand in"}</span></p>
            {cash && cash.held >= cash.limit && cash.held > 0 && <p className={styles.handIn}><TriangleAlert aria-hidden="true" />Hand this in at the GreenFarm office before your next delivery.</p>}
            {!!cash?.missing && <p className={styles.handIn}><TriangleAlert aria-hidden="true" />{cedis(cash.missing)} was missing from your hand-ins. Speak to the GreenFarm office about it.</p>}
            <dl className={styles.cashRows}>
              <div><dt>Cash collected today</dt><dd>{cash ? cedis(cash.collected) : "…"}</dd></div>
              <div><dt>Mobile money today</dt><dd>{cash ? cedis(cash.mobileMoney) : "…"}</dd></div>
              <div><dt>Still to collect</dt><dd>{cash ? cedis(Math.max(0, cash.expected - cash.collected - cash.mobileMoney)) : "…"}</dd></div>
            </dl>
            <p className={styles.muted}>The office counts the cash with you, and you get a message with the amount they counted.</p>
          </section>
        </aside>
      </div>
      {actions.dialogs}
    </div>
  );
}
