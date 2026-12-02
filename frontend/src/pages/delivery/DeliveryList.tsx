import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Banknote, Check, ChevronLeft, ChevronRight, CircleCheck, Clock, Flag, LoaderCircle,
  MapPin, Navigation, Package, Phone, Search, ShieldCheck, UserRound,
} from "lucide-react";
import { PrimaryAction } from "../../components/Delivery/DeliveryCard";
import { useLocationShare } from "../../components/Delivery/LocationShare";
import { EmptyCard, ErrorCard, LoadingCards } from "../../components/Delivery/States";
import { useDeliveryActions } from "../../components/Delivery/useDeliveryActions";
import { deliveryApi, type PartnerDelivery } from "../../frontApisRoute/delivery";
import { useResource } from "../../hooks/useResource";
import { cedis, deliveryDirections, deliveryStatusLabel, time } from "../../utils/delivery";
import { useActiveDeliveries } from "./useActiveDeliveries";
import styles from "./DeliveryList.module.css";

const filters = [
  { key: "all", label: "All" },
  { key: "assigned", label: "Assigned" },
  { key: "onWay", label: "On the Way" },
  { key: "completed", label: "Completed" },
] as const;
type Filter = (typeof filters)[number]["key"];
type Actions = ReturnType<typeof useDeliveryActions>;

const onWay = (delivery: PartnerDelivery) => delivery.status === "On The Way" || delivery.status === "Picked Up";
const steps = ["Assigned", "On the way", "Delivered"];

function QueueStatus({ delivery }: { delivery: PartnerDelivery }) {
  return <span className={styles.badge} data-tone={onWay(delivery) ? "moving" : "green"}>
    {delivery.status === "On The Way" ? "On the Way" : deliveryStatusLabel(delivery.status)}
  </span>;
}

function QueueRow({ delivery, selected, onSelect }: {
  delivery: PartnerDelivery; selected: boolean; onSelect: () => void;
}) {
  const { order } = delivery;
  const address = order && (order.address.line1 || order.address.city);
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
        <span className={styles.queueMeta}>
          {order && <strong><Banknote aria-hidden="true" />{cedis(order.total)}</strong>}
          <span><Clock aria-hidden="true" />Assigned at {time(delivery.assignedAt)}</span>
          <ChevronRight className={styles.rowChevron} aria-hidden="true" />
        </span>
      </button>
    </li>
  );
}

function DeliveryProgress({ delivery }: { delivery: PartnerDelivery }) {
  const current = delivery.status === "Delivered" ? 2 : onWay(delivery) ? 1 : 0;
  return (
    <ol className={styles.progress} aria-label="Delivery progress">
      {steps.map((label, index) => (
        <li key={label} data-step={index < current || current === 2 ? "done" : index === current ? "current" : "pending"}
          aria-current={index === current ? "step" : undefined}>
          <span className={styles.node}>{(index < current || current === 2) && <Check aria-hidden="true" />}</span>
          <span>{label}</span>
        </li>
      ))}
    </ol>
  );
}

function DeliveryVerification({ delivery, actions }: { delivery: PartnerDelivery; actions: Actions }) {
  const [code, setCode] = useState("");
  const busy = actions.working !== null;

  return (
    <form className={styles.verification} onSubmit={async (event) => {
      event.preventDefault();
      if (!busy && code.length === 6 && await actions.verify(delivery, code)) setCode("");
    }}>
      <div className={styles.verificationPanel}>
        <span className={styles.iconTile}><ShieldCheck aria-hidden="true" /></span>
        <div>
          <label htmlFor="queue-delivery-code">Delivery verification</label>
          <p id="queue-delivery-hint">Ask the customer for the 6-digit verification code on their order page.</p>
        </div>
        <div className={styles.codeField}>
          <input id="queue-delivery-code" type="text" autoComplete="one-time-code" inputMode="numeric"
            aria-describedby="queue-delivery-hint" value={code} spellCheck={false} disabled={busy}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} />
          <div className={styles.codeCells} aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => <span key={index} data-next={index === Math.min(code.length, 5)}>{code[index] ?? "–"}</span>)}
          </div>
        </div>
      </div>
      <button type="submit" className={styles.primary} disabled={busy || code.length !== 6} aria-busy={busy}>
        {busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
        Verify &amp; Mark as Delivered
      </button>
    </form>
  );
}

function SelectedDelivery({ delivery, actions }: { delivery: PartnerDelivery; actions: Actions }) {
  const { order, status } = delivery;
  const detailsPath = "/delivery-partner/deliveries/" + encodeURIComponent(delivery._id);
  const complete = status === "Delivered";
  return (
    <>
      <header className={styles.detailHeading}>
        <div><h2>Delivery Details</h2>{order && <p>Order #{order.number}</p>}</div>
        <QueueStatus delivery={delivery} />
      </header>
      <div className={styles.detailBody}>
        <DeliveryProgress delivery={delivery} />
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
            <div><h3>Cash on delivery</h3><p>{order.isPaid ? "Paid" : complete ? "Unpaid" : "Amount to collect"}</p></div>
            <strong>{cedis(order.total)}</strong>
          </div>
          {(order.deliveryInstructions || delivery.notes) && <div className={styles.instructions}>
            {order.deliveryInstructions && <p><strong>Customer instructions</strong> {order.deliveryInstructions}</p>}
            {delivery.notes && <p><strong>Delivery notes</strong> {delivery.notes}</p>}
          </div>}
          {!complete && (status === "On The Way"
            ? <DeliveryVerification key={delivery._id} delivery={delivery} actions={actions} />
            : <PrimaryAction delivery={delivery} actions={actions} className={styles.primary} />)}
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
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [historySearch, setHistorySearch] = useState("");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string>();
  const detail = useRef<HTMLElement>(null);
  const location = useLocationShare(deliveries);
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

  const moving = deliveries.filter(onWay);
  const assigned = deliveries.filter((delivery) => !onWay(delivery));
  const counts = { all: deliveries.length, assigned: assigned.length, onWay: moving.length, completed: summary?.completed };
  const searchTerm = query.toLowerCase();
  const openQueue = filter === "assigned" ? assigned : filter === "onWay" ? moving : deliveries;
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
        <div><h1>Assigned Deliveries</h1><p>Manage and complete your assigned orders.</p></div>
        <section className={styles.location} aria-labelledby="queue-location-heading">
          <span className={styles.iconTile}><MapPin aria-hidden="true" /></span>
          <div><h2 id="queue-location-heading">Location sharing</h2>
            <p>{!location.available ? "Available after pickup" : location.sharing ? "Your live location is being shared" : "Share your live location with customers"}</p>
          </div>
          <button className={styles.switch} type="button" role="switch" aria-label="Location sharing"
            aria-checked={location.sharing} disabled={!location.available} onClick={location.toggle} />
        </section>
        <div className={styles.filters} role="group" aria-label="Filter deliveries">
          {filters.map(({ key, label }) => <button key={key} type="button" aria-pressed={filter === key}
            onClick={() => { setFilter(key); setPage(1); if (key === "completed") setHistorySearch(query); }}>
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
            <header className={styles.detailHeading}><h2>Delivery Details</h2></header>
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
