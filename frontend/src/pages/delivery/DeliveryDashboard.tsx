import { Link } from "react-router-dom";
import {
  ArrowRight, Banknote, Check, ChevronRight, CircleCheck, Clock, Hourglass, Landmark, MapPin, MessageSquareText,
  Navigation, Package, Phone, ShoppingBag, Sun, TriangleAlert, Trophy, Truck,
} from "lucide-react";
import { PrimaryAction } from "../../components/Delivery/DeliveryCard";
import { useLocationShare } from "../../components/Delivery/LocationShare";
import { ErrorCard } from "../../components/Delivery/States";
import { useDeliveryActions } from "../../components/Delivery/useDeliveryActions";
import type { DeliverySummary, PartnerDelivery } from "../../frontApisRoute/delivery";
import type { DeliveryStatus } from "../../types";
import { cedis, deliveryDirections, deliveryStatusLabel, time } from "../../utils/delivery";
import { useActiveDeliveries } from "./useActiveDeliveries";
import { usePartner } from "./DeliveryLayout";
import styles from "./DeliveryDashboard.module.css";

// The whole journey of a delivery, so the rider always sees how far along it is.
const STEPS: { status: DeliveryStatus; label: string }[] = [
  { status: "Assigned", label: "Assigned" },
  { status: "Accepted", label: "Accepted" },
  { status: "Picked Up", label: "Picked up" },
  { status: "On The Way", label: "On the way" },
  { status: "Delivered", label: "Delivered" },
];
const stepOf = (status: DeliveryStatus) => Math.max(0, STEPS.findIndex((step) => step.status === status));
// Colour family of a status: waiting for the rider, moving, done.
const tone = (status: DeliveryStatus) => (status === "Assigned" ? "waiting" : status === "Delivered" ? "done" : "moving");

const dateFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Accra", weekday: "long", day: "numeric", month: "long" });
const hourFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Accra", hour: "numeric", hourCycle: "h23" });
const detailsPath = (id: string) => `/delivery-partner/deliveries/${id}`;
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const percent = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0);

/** One line about the day, from the live numbers only. */
function dayLine(summary: DeliverySummary | null, open: number, loaded: boolean) {
  if (!summary || !loaded) return "Loading your deliveries for today.";
  const moving = summary.inProgress;
  if (!open) return summary.activity?.completed ? `All done for now: ${plural(summary.activity.completed, "delivery")} completed today.` : "No deliveries assigned to you right now.";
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
  const step = stepOf(status);
  const path = detailsPath(delivery._id);
  const phone = order?.recipient.phone;
  const items = order?.items.reduce((count, item) => count + item.quantity, 0) ?? 0;
  const street = order ? [order.address.line1, order.address.line2].filter(Boolean).join(", ") : "";
  const area = order ? [order.address.city, order.address.region].filter(Boolean).join(", ") : "";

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
        </div>
        <span className={styles.pill} data-tone={tone(status)}>{status === "On The Way" ? "On the way" : deliveryStatusLabel(status)}</span>
      </header>

      <ol className={styles.steps} aria-label="Delivery progress">
        {STEPS.map(({ label }, index) => (
          <li key={label} data-state={index < step ? "done" : index === step ? "current" : "upcoming"} aria-current={index === step ? "step" : undefined}>
            <span className={styles.stepDot}>{index < step ? <Check aria-hidden="true" /> : index + 1}</span>
            <span className={styles.stepLabel}>{label}</span>
          </li>
        ))}
      </ol>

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
        <div>
          <dt><Banknote aria-hidden="true" />Payment</dt>
          <dd data-paid={order.isPaid}>{order.isPaid ? "Paid" : <>Collect <strong>{cedis(order.total)}</strong> cash</>}</dd>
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
                    <span className={styles.pill} data-tone={tone(delivery.status)} data-size="small">{deliveryStatusLabel(delivery.status)}</span>
                    <ChevronRight aria-hidden="true" className={styles.queueChevron} />
                  </Link>
                </li>
              ))}
            </ul> : <p className={styles.muted}>{error ? "Assignments are unavailable right now." : !loaded ? "Checking your assignments..." : current ? "Nothing else waiting. We'll notify you when a new delivery is assigned." : "No deliveries waiting. We'll notify you when one is assigned."}</p>}
            {waiting.length > 0 && <Link to="/delivery-partner/deliveries" className={styles.cardLink}>Manage all deliveries<ChevronRight aria-hidden="true" /></Link>}
          </section>

          <section className={styles.card} aria-labelledby="cash-heading">
            <div className={styles.cardHead}>
              <h2 id="cash-heading">Cash today</h2>
              <Banknote aria-hidden="true" className={styles.cardIcon} />
            </div>
            <p className={styles.cashValue}>{cash ? cedis(cash.collected) : "…"}<span>collected</span></p>
            {cash && <Progress value={percent(cash.collected, cash.expected)} label="Cash collected of expected" />}
            <dl className={styles.cashRows}>
              <div><dt>Still to collect</dt><dd>{cash ? cedis(Math.max(0, cash.expected - cash.collected)) : "…"}</dd></div>
              <div><dt>Expected today</dt><dd>{cash ? cedis(cash.expected) : "…"}</dd></div>
            </dl>
            <p className={styles.muted}>Cash from orders delivered today, plus unpaid orders you're carrying.</p>
          </section>
        </aside>
      </div>
      {actions.dialogs}
    </div>
  );
}
