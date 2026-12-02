import { Link } from "react-router-dom";
import {
  Banknote, CalendarDays, ChartNoAxesColumnIncreasing, Check, ChevronRight, CircleCheck,
  Clock, MapPin, Navigation, Package, Phone, Sun, TriangleAlert, Truck, UserRound,
} from "lucide-react";
import { PrimaryAction } from "../../components/Delivery/DeliveryCard";
import { useLocationShare } from "../../components/Delivery/LocationShare";
import { EmptyCard, ErrorCard, LoadingCards } from "../../components/Delivery/States";
import { useDeliveryActions } from "../../components/Delivery/useDeliveryActions";
import type { PartnerDelivery } from "../../frontApisRoute/delivery";
import { cedis, deliveryStatusLabel, time } from "../../utils/delivery";
import { useActiveDeliveries } from "./useActiveDeliveries";
import { usePartner } from "./DeliveryLayout";
import styles from "./DeliveryDashboard.module.css";

const stats = [
  { key: "today", label: "Today", icon: CalendarDays },
  { key: "assigned", label: "Assigned", icon: Package },
  { key: "inProgress", label: "In progress", icon: Truck },
  { key: "completed", label: "Completed", icon: CircleCheck },
] as const;
const activityRows = [
  { key: "total", label: "Total deliveries", icon: Truck },
  { key: "completed", label: "Completed", icon: CircleCheck },
  { key: "inProgress", label: "In progress", icon: Truck },
] as const;
const steps = [
  { label: "Assigned", icon: Check },
  { label: "On the way", icon: Truck },
  { label: "Delivered", icon: Check },
];
const dateFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Accra", weekday: "long", day: "numeric", month: "long" });
const hourFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Accra", hour: "numeric", hourCycle: "h23" });
const money = (value?: number) => value == null ? "—" : cedis(value);
const detailsPath = (id: string) => `/delivery-partner/deliveries/${id}`;

function ActiveDelivery({ delivery, actions, location }: {
  delivery: PartnerDelivery;
  actions: ReturnType<typeof useDeliveryActions>;
  location: ReturnType<typeof useLocationShare>;
}) {
  const { order, status } = delivery;
  const busy = actions.working === delivery._id;
  const step = status === "Delivered" ? 2 : status === "On The Way" ? 1 : 0;
  const path = detailsPath(delivery._id);
  const phone = order?.recipient.phone;
  const onRoad = step === 1;

  return (
    <article className={`${styles.panel} ${styles.delivery}`} aria-labelledby="active-order">
      <header className={styles.orderHeader}>
        <div>
          <h3 id="active-order"><Link to={path}>{order ? `Order #${order.number}` : "Delivery details"}</Link></h3>
          <p><Clock aria-hidden="true" />Assigned at {time(delivery.assignedAt)}</p>
        </div>
        <span className={styles.status} data-moving={onRoad || status === "Picked Up"}>
          <Truck aria-hidden="true" />{onRoad ? "On the Way" : deliveryStatusLabel(status)}
        </span>
      </header>

      <ol className={styles.steps} aria-label="Delivery progress">
        {steps.map(({ label, icon: Icon }, index) => (
          <li key={label} data-state={index < step ? "done" : index === step ? "current" : "upcoming"}
            aria-current={index === step ? "step" : undefined}>
            <span className={styles.stepIcon}><Icon aria-hidden="true" /></span>
            <span>{label}</span>
          </li>
        ))}
      </ol>

      {order && <div className={styles.orderInfo}>
        <div className={styles.infoRow}>
          <span className={styles.iconTile}><UserRound aria-hidden="true" /></span>
          <p className={styles.recipient}>{order.recipient.name}</p>
          {phone && <a className={styles.phone} href={`tel:${phone}`}><Phone aria-hidden="true" />{phone}</a>}
        </div>
        <div className={styles.infoRow}>
          <span className={styles.iconTile} data-accent="true"><MapPin aria-hidden="true" /></span>
          <div>
            <p className={styles.street}>{[order.address.line1, order.address.line2].filter(Boolean).join(", ")}</p>
            <p className={styles.muted}>{[order.address.city, order.address.region].filter(Boolean).join(", ")}</p>
            {order.address.digitalAddress && <p className={styles.gps}>GPS {order.address.digitalAddress}</p>}
          </div>
        </div>
        <div className={styles.infoRow}>
          <span className={styles.iconTile}><Banknote aria-hidden="true" /></span>
          <p className={styles.payment}>Cash on delivery <span aria-hidden="true">·</span> <strong data-paid={order.isPaid}>{order.isPaid ? "Paid" : `Collect ${cedis(order.total)}`}</strong></p>
        </div>
        {delivery.notes && <p className={styles.notes}>{delivery.notes}</p>}
      </div>}

      <PrimaryAction delivery={delivery} actions={actions} className={styles.primary} />
      <footer className={styles.orderActions}>
        {phone && <a href={`tel:${phone}`}><Phone aria-hidden="true" />Call customer</a>}
        {location.available && <button type="button" onClick={location.toggle} aria-pressed={location.sharing}>
          <Navigation aria-hidden="true" />{location.sharing ? "Sharing location" : "Share location"}
        </button>}
        {status === "Assigned"
          ? <button type="button" onClick={() => actions.decline(delivery)} disabled={busy}>Decline</button>
          : <button type="button" onClick={() => actions.fail(delivery)} disabled={busy} className={styles.report}>
            <TriangleAlert aria-hidden="true" />Report issue
          </button>}
        <Link to={path}>Details <ChevronRight aria-hidden="true" /></Link>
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

  return (
    <div className={styles.dashboard}>
      <div className={styles.greeting}>
        <span className={styles.iconTile} data-accent="true"><Sun aria-hidden="true" /></span>
        <p><strong>{greeting}, {partner.fullName.trim().split(/\s+/)[0]}</strong><span aria-hidden="true">·</span>
          <time dateTime={now.toISOString()}>{dateFormat.format(now)}</time>
        </p>
      </div>

      <div className={styles.columns}>
        <div className={styles.mainColumn}>
          <section className={styles.stats} aria-label="Delivery summary">
            {stats.map(({ key, label, icon: Icon }) => (
              <div className={`${styles.panel} ${styles.stat}`} key={key} data-accent={key === "inProgress"}>
                <span className={styles.iconTile} data-accent={key === "inProgress"}><Icon aria-hidden="true" /></span>
                <dl><dt>{label}</dt><dd>{summary?.[key] ?? "—"}</dd></dl>
              </div>
            ))}
          </section>

          <section aria-labelledby="current-heading" className={styles.active}>
            <h2 id="current-heading">Active delivery</h2>
            {error ? <ErrorCard message={error} onRetry={reload} />
              : !loaded ? <LoadingCards count={1} />
              : current ? <ActiveDelivery delivery={current} actions={actions} location={location} />
              : <EmptyCard icon={Package} title="No assigned deliveries" text="You currently have no deliveries assigned to you." />}
          </section>
        </div>

        <aside className={styles.sideColumn} aria-label="Delivery overview">
          <section className={styles.location}>
            <MapPin aria-hidden="true" />
            <div><h2>Location sharing</h2><p>{!location.available ? "Available once you pick up an order" : location.sharing ? "Sharing your live location for deliveries" : "Share your live location for deliveries"}</p></div>
            <button type="button" role="switch" aria-label="Location sharing" aria-checked={location.sharing}
              disabled={!location.available} onClick={location.toggle} className={styles.switch} />
          </section>

          <section className={`${styles.panel} ${styles.sidePanel}`} aria-labelledby="activity-heading">
            <h2 id="activity-heading">
              <Link className={styles.panelHeading} to="/delivery-partner/history">
                <ChartNoAxesColumnIncreasing aria-hidden="true" />Today's activity <ChevronRight className={styles.chevron} aria-hidden="true" />
              </Link>
            </h2>
            <dl className={styles.activity}>
              {activityRows.map(({ key, label, icon: Icon }) => (
                <div key={key} data-accent={key === "inProgress"}>
                  <dt><Icon aria-hidden="true" />{label}</dt><dd>{summary?.activity?.[key] ?? "—"}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className={`${styles.panel} ${styles.sidePanel}`} aria-labelledby="cash-heading">
            <h2 id="cash-heading" className={styles.panelHeading}><span className={styles.iconTile}><Banknote aria-hidden="true" /></span>Cash collection (Today)</h2>
            <dl className={styles.cash}>
              <div><dt className="sr-only">Collected</dt><dd>{money(summary?.cash?.collected)}</dd></div>
              <div><dt>Expected</dt><dd>{money(summary?.cash?.expected)}</dd></div>
            </dl>
          </section>

          <section className={`${styles.panel} ${styles.sidePanel}`} aria-labelledby="next-heading">
            <h2 id="next-heading" className={styles.panelHeading}><span className={styles.iconTile}><CalendarDays aria-hidden="true" /></span>Next assignment</h2>
            {waiting.length ? <ul className={styles.nextList}>
              {waiting.map((delivery) => <li key={delivery._id}>
                <Link to={detailsPath(delivery._id)} className={styles.nextLink}>
                  <span><strong>{delivery.order ? `Order #${delivery.order.number}` : "Delivery details"}</strong>
                    {delivery.order && <span>{delivery.order.recipient.name} · {delivery.order.address.city}</span>}</span>
                  <ChevronRight aria-hidden="true" />
                </Link>
              </li>)}
            </ul> : loaded && !error ? <div className={styles.nextEmpty}>
              <p>No next assignment yet</p><p>We'll notify you when a new delivery is assigned.</p>
            </div> : <p className={styles.nextEmpty}>{error ? "Assignments are unavailable." : "Checking assignments…"}</p>}
          </section>
        </aside>
      </div>
      {actions.dialogs}
    </div>
  );
}
