/**
 * DeliveryList (/delivery-partner/deliveries): the partner's assigned deliveries (feature: delivery partner portal):
 * new ones waiting to be accepted and accepted ones being carried out, with search, the selected delivery's details,
 * the next step for it, and whether live location is on. Module: pages/delivery.
 * Hooks: useActiveDeliveries, useDeliveryActions, useLocationShare, useResource.
 * Trips (one checkout for several sellers, since 2026-12-22): a part collected with other sellers' parts for the same
 * customer says which part it is, and the amount shown is what is still due for all of them, collected once.
 */
import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Banknote, ChevronLeft, ChevronRight, Clock, Flag,
  MapPin, Navigation, Package, Phone, Search, UserRound,
} from "lucide-react";
import { PrimaryAction } from "../../components/Delivery/DeliveryCard";
import DeliverySteps from "../../components/Delivery/DeliverySteps";
import { useLocationShare } from "../../components/Delivery/useLocationShare";
import { EmptyCard, ErrorCard, LoadingCards } from "../../components/Delivery/States";
import { useDeliveryActions } from "../../components/Delivery/useDeliveryActions";
import { deliveryApi, type PartnerDelivery } from "../../frontApisRoute/delivery";
import { useResource } from "../../hooks/useResource";
import { cedis, deliveryDirections, deliveryStatusLabel, deliveryTone, time } from "../../utils/delivery";
import { paymentText, tripDue } from "../../utils/doorPayment";
import { tripStepLabel } from "../../utils/oneCheckout";
import { useActiveDeliveries } from "./useActiveDeliveries";
import { TO_ACCEPT_FILTER } from "../../utils/navBadges";
import styles from "./DeliveryList.module.css";

/** Live location is always on while an order is carried; there is nothing to switch. */
const LOCATION = {
  on: "On: customers can follow their order",
  off: "Turns on by itself at pickup",
  blocked: "Blocked: allow location in your phone's browser settings",
};

// The same groups as the dashboard: new deliveries waiting to be accepted, and accepted ones being carried out.
const filters = [
  { key: "all", label: "All" },
  { key: "toAccept", label: "To accept" },
  { key: "inProgress", label: "In progress" },
  { key: "completed", label: "Completed" },
] as const;
type Filter = (typeof filters)[number]["key"];
type Actions = ReturnType<typeof useDeliveryActions>;

const toAccept = (delivery: PartnerDelivery) => delivery.status === "Assigned";

function QueueStatus({ delivery }: { delivery: PartnerDelivery }) {
  return <span className={styles.badge} data-tone={deliveryTone(delivery.status)}>{deliveryStatusLabel(delivery.status)}</span>;
}

/** The trip this delivery is a part of, when it travels with other parts; null when it travels alone. */
const tripOf = (order: PartnerDelivery["order"]) => (order?.trip && order.trip.parts.length > 1 ? order.trip : null);
/** "Part 1 of 2: ...", or null for a delivery travelling alone. */
const tripLine = (order: PartnerDelivery["order"]) => {
  const trip = tripOf(order);
  return trip && order ? tripStepLabel(Math.max(0, trip.parts.findIndex((part) => part._id === order._id)), trip.parts.length) : null;
};

function QueueRow({ delivery, selected, onSelect }: {
  delivery: PartnerDelivery; selected: boolean; onSelect: () => void;
}) {
  const { order } = delivery;
  const address = order && (order.address.line1 || order.address.city);
  const trip = tripOf(order);
  return (
    <li>
      <button type="button" className={styles.queueRow} aria-pressed={selected} onClick={onSelect}>
        <span className={styles.queueTop}>
          <span className={styles.queueName}><strong>{order ? "Order #" + order.number : "Delivery"}</strong>
            {order && <span>{order.recipient.name}</span>}
          </span>
          <QueueStatus delivery={delivery} />
        </span>
        {address && <span className={styles.queueAddress}><MapPin aria-hidden="true" /><span>{address}</span></span>}
        {trip && <span className={styles.queueTrip}>{tripLine(order)}</span>}
        <span className={styles.queueMeta}>
          {order && <strong><Banknote aria-hidden="true" />{trip ? `${cedis(tripDue(order.total, trip))} for all ${trip.parts.length}` : cedis(order.total)}</strong>}
          <span><Clock aria-hidden="true" />Assigned at {time(delivery.assignedAt)}</span>
          <ChevronRight className={styles.rowChevron} aria-hidden="true" />
        </span>
      </button>
    </li>
  );
}

function SelectedDelivery({ delivery, actions }: { delivery: PartnerDelivery; actions: Actions }) {
  const { order, status } = delivery;
  const detailsPath = "/delivery-partner/deliveries/" + encodeURIComponent(delivery._id);
  const complete = status === "Delivered";
  const trip = tripOf(order);
  return (
    <>
      <header className={styles.detailHeading}>
        <div><h2>Delivery details</h2>{order && <p>Order #{order.number}</p>}</div>
        <QueueStatus delivery={delivery} />
      </header>
      <div className={styles.detailBody}>
        <DeliverySteps status={delivery.status} className={styles.progress} />
        {trip && order && <p className={styles.queueTrip}>{tripLine(order)}: {trip.parts.map((part) => `${part.seller} (#${part.number})`).join(", ")}</p>}
        {order ? <>
          <div className={styles.infoRow}>
            <span className={styles.iconTile}><UserRound aria-hidden="true" /></span>
            <div><p className={styles.fieldLabel}>Customer</p><p className={styles.value}>{order.recipient.name}</p></div>
            {order.recipient.phone && <a className={styles.outlineButton} href={"tel:" + order.recipient.phone}><Phone aria-hidden="true" />{order.recipient.phone}</a>}
          </div>
          <div className={styles.infoRow}>
            <span className={styles.iconTile}><MapPin aria-hidden="true" /></span>
            <div><p className={styles.fieldLabel}>Delivery address</p>
              <p className={styles.value}>{[order.address.line1, order.address.line2].filter(Boolean).join(", ")}</p>
              <p className={styles.muted}>{[order.address.city, order.address.region].filter(Boolean).join(", ")}</p>
            </div>
            <a className={styles.outlineButton} href={deliveryDirections(order.address)} target="_blank" rel="noreferrer"><Navigation aria-hidden="true" />Get directions</a>
          </div>
          <div className={styles.cash} data-paid={order.isPaid}>
            <span className={styles.iconTile}><Banknote aria-hidden="true" /></span>
            <div><h3>{paymentText(order)}</h3><p>{order.isPaid ? order.payment?.reference ? `Transaction ID ${order.payment.reference}` : "Paid" : complete ? "Unpaid" : trip ? `Amount to collect once, for all ${trip.parts.length} parts` : "Amount to collect"}</p></div>
            <strong>{cedis(order.isPaid || complete ? order.total : tripDue(order.total, trip))}</strong>
          </div>
          {(order.deliveryInstructions || delivery.notes) && <div className={styles.instructions}>
            {order.deliveryInstructions && <p><strong>Customer instructions</strong> {order.deliveryInstructions}</p>}
            {delivery.notes && <p><strong>Delivery notes</strong> {delivery.notes}</p>}
          </div>}
          {!complete && <PrimaryAction delivery={delivery} actions={actions} className={styles.primary} />}
        </> : <p className={styles.muted}>The order information is unavailable.</p>}
        <footer className={styles.detailActions}>
          {!complete && <button type="button" className={styles.report} disabled={actions.working !== null} onClick={() => {
            if (status === "Assigned") actions.decline(delivery);
            else actions.fail(delivery);
          }}><Flag aria-hidden="true" />{status === "Assigned" ? "Decline delivery" : "Report an issue"}</button>}
          <Link to={detailsPath}>View order details <ChevronRight aria-hidden="true" /></Link>
        </footer>
      </div>
    </>
  );
}

export default function DeliveryList() {
  const { deliveries, summary, loaded, error, reload } = useActiveDeliveries({ liveSummary: false });
  // The menu's "to accept" badge opens this page with ?show=to-accept: start on that tab (also when already here).
  const [params, setParams] = useSearchParams();
  const askedToAccept = `show=${params.get("show")}` === TO_ACCEPT_FILTER;
  const [filter, setFilter] = useState<Filter>(askedToAccept ? "toAccept" : params.get("show") === "in-progress" ? "inProgress" : "all");
  const [asked, setAsked] = useState(askedToAccept);
  const [search, setSearch] = useState("");
  const [historySearch, setHistorySearch] = useState("");
  const [page, setPage] = useState(1);
  if (asked !== askedToAccept) {
    setAsked(askedToAccept);
    if (askedToAccept) { setFilter("toAccept"); setPage(1); }
  }
  const [selectedId, setSelectedId] = useState<string>();
  const detail = useRef<HTMLElement>(null);
  const location = useLocationShare(deliveries, loaded);
  const completed = filter === "completed";
  const query = search.trim().replace(/^#/, "").trim();
  const history = useResource(completed ? "delivery-queue:" + historySearch + ":" + page : null, () =>
    deliveryApi.history({ status: "Delivered", q: historySearch, page }));
  const actions = useDeliveryActions(() => {
    reload();
    history.reload();
  });

  const submitHistorySearch = () => {
    if (!completed || query === historySearch) return;
    setHistorySearch(query);
    setPage(1);
  };

  const waiting = deliveries.filter(toAccept);
  const moving = deliveries.filter((delivery) => !toAccept(delivery));
  const counts = { all: deliveries.length, toAccept: waiting.length, inProgress: moving.length, completed: summary?.completed };
  const searchTerm = query.toLowerCase();
  const openQueue = filter === "toAccept" ? waiting : filter === "inProgress" ? moving : deliveries;
  const filtered = openQueue.filter((delivery) => !searchTerm ||
    [delivery.order?.number, delivery.order?.recipient.name].some((field) => field?.toLowerCase().includes(searchTerm)));
  const pending = completed ? history.loading : !loaded && !error;
  const failure = completed ? history.error : error;
  const rows = completed ? (pending ? [] : history.data?.deliveries ?? []) : filtered;
  const total = completed ? history.data?.pagination.total : rows.length;
  const pager = completed && !pending && !failure ? history.data?.pagination : null;
  const selection = rows.find((delivery) => delivery._id === selectedId) ?? rows[0];
  const select = (id: string) => {
    setSelectedId(id);
    if (window.matchMedia("(max-width: 53rem), (min-width: 64rem) and (max-width: 71rem)").matches) {
      detail.current?.focus();
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.toolbar}>
        <div><h1>Deliveries</h1><p>Manage and complete your assigned orders.</p></div>
        <section className={styles.location} aria-labelledby="queue-location-heading">
          <span className={styles.iconTile}><MapPin aria-hidden="true" /></span>
          <div role="status"><h2 id="queue-location-heading">Live location</h2>
            <p>{LOCATION[location.state]}</p>
          </div>
          {location.state === "blocked" && <button className={styles.outlineButton} type="button" onClick={location.retry}>Try again</button>}
        </section>
        <div className={styles.filters} role="group" aria-label="Filter deliveries">
          {filters.map(({ key, label }) => <button key={key} type="button" aria-pressed={filter === key}
            onClick={() => {
              setFilter(key); setPage(1); if (key === "completed") setHistorySearch(query);
              // Another tab: drop the badge's filter from the address, so the menu link can open "To accept" again.
              if (asked && key !== "toAccept") setParams({}, { replace: true });
            }}>
            {label} ({(key === "completed" || loaded) ? counts[key] ?? "–" : "–"})
          </button>)}
        </div>
      </div>

      <div className={styles.columns}>
        <section className={styles.panel} aria-labelledby="queue-heading">
          <form className={styles.searchBar} role="search" onSubmit={(event) => {
            event.preventDefault();
            submitHistorySearch();
          }}>
            <label className="sr-only" htmlFor="queue-search">Search by order ID or customer name</label>
            {completed ? <button type="submit" aria-label="Search completed deliveries"><Search aria-hidden="true" /></button> : <Search aria-hidden="true" />}
            <input id="queue-search" type="search" placeholder="Search by order ID or customer name…" value={search} maxLength={100}
              enterKeyHint="search" onChange={(event) => setSearch(event.target.value)} />
          </form>
          <div className={styles.queue}>
            <h2 id="queue-heading">Delivery queue
              {!pending && !failure && total != null && <span> · {total} {total === 1 ? "order" : "orders"}</span>}
            </h2>
            {failure && !pending ? <ErrorCard message={failure} onRetry={completed ? history.reload : reload} />
              : pending ? <LoadingCards count={1} />
              : rows.length ? <ul className={styles.queueList}>
                {rows.map((delivery) => <QueueRow key={delivery._id} delivery={delivery} selected={selection?._id === delivery._id}
                  onSelect={() => select(delivery._id)} />)}
              </ul> : <EmptyCard icon={Package} title={(completed ? historySearch : query) ? "No matching deliveries" : completed ? "No completed deliveries" : "No deliveries to show"}
                text={(completed ? historySearch : query) ? "Try another order ID or customer name." : completed ? "Completed orders appear here." : "Assigned orders appear here as soon as they're available."} />}
            {pager && pager.totalPages > 1 && <div className={styles.pagination}>
              <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft aria-hidden="true" /></button>
              <span>Page {pager.page} of {pager.totalPages}</span>
              <button type="button" aria-label="Next page" disabled={page >= pager.totalPages} onClick={() => setPage(page + 1)}><ChevronRight aria-hidden="true" /></button>
            </div>}
          </div>
        </section>

        <section className={styles.panel + " " + styles.details} ref={detail} tabIndex={-1} aria-label="Selected delivery">
          {selection && !pending && !failure ? <SelectedDelivery key={selection._id} delivery={selection} actions={actions} /> : <>
            <header className={styles.detailHeading}><h2>Delivery details</h2></header>
            <div className={styles.detailBody}>
              {pending ? <LoadingCards count={1} /> : <p className={styles.muted}>Select a delivery to see its details.</p>}
            </div>
          </>}
        </section>
      </div>
      {actions.dialogs}
    </div>
  );
}
