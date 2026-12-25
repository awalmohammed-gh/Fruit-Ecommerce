/**
 * RecentActivity: the latest steps of every delivery, beside the Delivery Assignments table, and a window with the last
 * fifty by day. Module: pages/admin/delivery. Tapping one opens its delivery, or the order when no rider has it yet.
 * Props: events (null while loading), error, onRetry, onOpen. API: deliveryAdminApi.activity (the window asks for more).
 */
import { useState } from "react";
import { ArrowRightIcon, BikeIcon, CheckIcon, HistoryIcon, PackageIcon, RepeatIcon, XIcon } from "lucide-react";
import Modal from "../../../components/admin/Modal";
import { EmptyState, ErrorState, LoadingState } from "../../../components/admin/States";
import { deliveryAdminApi, type DeliveryEvent } from "../../../frontApisRoute/delivery";
import { useResource } from "../../../hooks/useResource";
import { eventText } from "../lib/deliveryPage";
import { date, relativeDate, time } from "../lib/format";
import styles from "./delivery.module.css";

const MORE = 50;
const LOOK = { good: CheckIcon, moving: BikeIcon, bad: XIcon, quiet: RepeatIcon };
const day = (at: string) => { const today = new Date().toDateString(), yesterday = new Date(Date.now() - 86_400_000).toDateString(), that = new Date(at).toDateString(); return that === today ? "Today" : that === yesterday ? "Yesterday" : date(at); };

function Event({ event, whole = false, onOpen }: { event: DeliveryEvent; whole?: boolean; onOpen: (event: DeliveryEvent) => void }) {
  const { verb, detail, look } = eventText(event), Icon = event.kind === "Ready" ? PackageIcon : LOOK[look];
  return (
    <li>
      <button type="button" onClick={() => onOpen(event)}>
        <i data-look={look} aria-hidden="true"><Icon /></i>
        <span><b>Order #{event.number} {verb}</b><small>{detail}</small></span>
        <time dateTime={event.at} title={date(event.at, true)}>{whole || day(event.at) === "Today" ? time(event.at) : relativeDate(event.at)}</time>
      </button>
    </li>
  );
}

function AllActivity({ onClose, onOpen }: { onClose: () => void; onOpen: (event: DeliveryEvent) => void }) {
  const { data, error, reload } = useResource("delivery-activity:more", () => deliveryAdminApi.activity(MORE));
  const days = [...new Set(data?.events.map((event) => day(event.at)))];
  return (
    <Modal open onClose={onClose} title="Delivery activity" description={`The last ${data ? data.events.length : MORE} things that happened`}>
      {error && !data ? <ErrorState message={error} onRetry={reload} /> : !data ? <LoadingState label="Loading the activity" /> : days.map((name) => (
        <section key={name} className={styles.activityDay}><h3>{name}</h3>
          <ul className={styles.activity}>{data.events.filter((event) => day(event.at) === name).map((event, index) => <Event key={`${event.orderId}-${event.at}-${index}`} event={event} whole onOpen={onOpen} />)}</ul></section>
      ))}
    </Modal>
  );
}

export default function RecentActivity({ events, error, onRetry, onOpen }: { events: DeliveryEvent[] | null; error: string | null; onRetry: () => void; onOpen: (event: DeliveryEvent) => void }) {
  const [all, setAll] = useState(false);
  return (
    <section className={styles.side} aria-labelledby="activity-title">
      <h2 id="activity-title"><HistoryIcon aria-hidden="true" />Recent Delivery Activity</h2>
      {error && !events ? <ErrorState message={error} onRetry={onRetry} /> : !events ? <LoadingState label="Loading the activity" />
        : !events.length ? <EmptyState icon={HistoryIcon} title="Nothing yet" text="Every step of a delivery shows here as it happens." /> : <>
          <ul className={styles.activity}>{events.map((event, index) => <Event key={`${event.orderId}-${event.at}-${index}`} event={event} onOpen={onOpen} />)}</ul>
          <button type="button" className={styles.more} onClick={() => setAll(true)}>View all activity <ArrowRightIcon aria-hidden="true" /></button>
        </>}
      {all && <AllActivity onClose={() => setAll(false)} onOpen={(event) => { setAll(false); onOpen(event); }} />}
    </section>
  );
}
