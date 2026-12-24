/**
 * DeliveryList (/delivery-partner/deliveries): the rider's deliveries. Module: pages/delivery.
 *
 * Four cards on top (to accept, in progress, completed, today's earnings), the queue on the left and the chosen
 * delivery on the right with everything needed to carry it out. On a phone the chosen delivery takes the whole page,
 * and the phone's back button returns to the queue.
 *
 * The address holds what is on screen: ?show= is the list (utils/deliveryQueue.ts; the menu's badge and the dashboard's
 * cards link to one) and &order= the chosen delivery. So a reload, a link and the back button all show the same thing.
 * A chosen delivery stays open when a step moves it to another list; nothing chosen means the first one is shown.
 * Completed deliveries are searched and paged by the server; the open ones are few and are sorted here.
 * Parts: deliveries/QueueCard and deliveries/DeliveryPanel. Hooks: useActiveDeliveries, useDeliveryActions,
 * useLocationShare, useResource.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, CircleCheck, ClipboardCheck, Funnel, Package, Search, Truck, Wallet } from "lucide-react";
import { EmptyCard, ErrorCard, LoadingCards } from "../../components/Delivery/States";
import { useDeliveryActions } from "../../components/Delivery/useDeliveryActions";
import { useLocationShare } from "../../components/Delivery/useLocationShare";
import { deliveryApi, type PartnerDelivery } from "../../frontApisRoute/delivery";
import { useResource } from "../../hooks/useResource";
import { cedis } from "../../utils/delivery";
import { cleanSearch, inQueue, QUEUE_ORDERS, viewFrom, type QueueOrder, type QueueView } from "../../utils/deliveryQueue";
import DeliveryPanel from "./deliveries/DeliveryPanel";
import QueueCard from "./deliveries/QueueCard";
import LocationPill, { BlockedLocation } from "./LocationPill";
import { useActiveDeliveries } from "./useActiveDeliveries";
import styles from "./DeliveryList.module.css";

const TABS: { view: QueueView; label: string }[] = [
  { view: "", label: "All" },
  { view: "to-accept", label: "To Accept" },
  { view: "in-progress", label: "In Progress" },
];

export default function DeliveryList() {
  const { deliveries, summary, loaded, error, reload } = useActiveDeliveries();
  const location = useLocationShare(deliveries, loaded);
  const [params, setParams] = useSearchParams();
  const route = useLocation();
  const navigate = useNavigate();
  const view = viewFrom(params.get("show"));
  const chosen = params.get("order");
  const completed = view === "completed";

  const [search, setSearch] = useState("");
  const [historySearch, setHistorySearch] = useState("");
  const [order, setOrder] = useState<QueueOrder>("urgent");
  const [sorting, setSorting] = useState(false);
  const [page, setPage] = useState(1);
  const history = useResource(completed ? `delivery-queue:${historySearch}:${page}` : null, () =>
    deliveryApi.history({ status: "Delivered", q: historySearch, page }));
  const actions = useDeliveryActions(() => { reload(); history.reload(); });

  const listed = completed ? history.data?.deliveries ?? [] : inQueue(deliveries, view, search, order);
  const pending = completed ? history.loading : !loaded && !error;
  const failure = completed ? history.error : error;
  const pages = completed && !pending && !failure ? history.data?.pagination : null;
  const total = completed ? history.data?.pagination.total : listed.length;
  const known = completed ? listed : deliveries;
  const opened = known.find(({ _id }) => _id === chosen);
  const shown = opened ?? listed[0];

  const waiting = deliveries.filter(({ status }) => status === "Assigned").length;
  const counts: Partial<Record<QueueView, number>> = { "": deliveries.length, "to-accept": waiting, "in-progress": deliveries.length - waiting };

  const address = (show: QueueView, id?: string) => ({ ...(show && { show }), ...(id && { order: id }) });
  const openList = (next: QueueView) => {
    setPage(1);
    if (next === "completed") setHistorySearch(cleanSearch(search));
    setParams(address(next), { replace: true });
  };
  // The first choice adds a step to the browser's history, so "back" returns to the queue; later ones replace it.
  const choose = (id: string) => setParams(address(view, id), chosen ? { replace: true, state: route.state } : { state: { fromQueue: true } });
  const backToQueue = () => {
    if ((route.state as { fromQueue?: boolean } | null)?.fromQueue) navigate(-1);
    else setParams(address(view), { replace: true });
  };
  // Working on a delivery chooses it, so the same one stays on screen after its status changes.
  const keep = (delivery: PartnerDelivery) => { if (delivery._id !== chosen) choose(delivery._id); };
  const typeSearch = (text: string) => {
    setSearch(text);
    if (chosen) setParams(address(view), { replace: true });
  };

  // Where the queue is hidden (phones), a chosen delivery opens at its top, and going back returns to the same card.
  const queue = useRef<HTMLElement>(null);
  const panel = useRef<HTMLElement>(null);
  const queueTop = useRef(0);
  const alone = useRef(false);
  const openedId = opened?._id;
  useEffect(() => {
    if (openedId && !queue.current?.offsetParent) {
      alone.current = true;
      window.scrollTo(0, 0);
      panel.current?.focus({ preventScroll: true });
    } else if (alone.current) {
      alone.current = false;
      window.scrollTo(0, queueTop.current);
    }
  }, [openedId]);

  const noMatch = Boolean(completed ? historySearch : cleanSearch(search));
  const cards = [
    { view: "to-accept" as const, label: "To Accept", value: loaded ? waiting : null, icon: ClipboardCheck, tone: "amber" },
    { view: "in-progress" as const, label: "In Progress", value: loaded ? deliveries.length - waiting : null, icon: Truck, tone: "blue" },
    { view: "completed" as const, label: "Completed", value: summary?.completed, icon: CircleCheck, tone: "green" },
  ];

  return (
    <>
      <LocationPill state={location.state} />
      <div className={styles.page} data-open={opened ? "" : undefined}>
        <header className={styles.top}>
          <span aria-hidden="true"><Truck /></span>
          <div><h1>My Deliveries</h1><p>Manage your assigned deliveries, pick up orders, collect payments and complete deliveries.</p></div>
        </header>
        <BlockedLocation {...location} />

        <div className={styles.cards}>
          {cards.map(({ view: opens, label, value, icon: Icon, tone }) => (
            <button key={opens} type="button" data-tone={tone} aria-pressed={view === opens} onClick={() => openList(opens)}>
              <i aria-hidden="true"><Icon /></i><span>{label}<strong>{value ?? "–"}</strong></span>
            </button>
          ))}
          <Link to="/delivery-partner/earnings" data-tone="green">
            <i aria-hidden="true"><Wallet /></i><span>Today's Earnings<strong>{summary?.earnings ? cedis(summary.earnings.total) : "–"}</strong></span>
          </Link>
        </div>

        <div className={styles.columns}>
          <section ref={queue} className={styles.queue} aria-labelledby="queue-heading">
            <div className={styles.queueHead}>
              <h2 id="queue-heading">{completed ? "Completed" : "Delivery Queue"}{!pending && !failure && total != null && ` (${total})`}</h2>
              {!completed && <button type="button" aria-expanded={sorting} aria-controls="queue-sort" aria-label="Sort the queue" title="Sort the queue"
                data-changed={order !== "urgent" || undefined} onClick={() => setSorting(!sorting)}><Funnel aria-hidden="true" /></button>}
            </div>
            {sorting && !completed && <fieldset id="queue-sort" className={styles.sort}>
              <legend>Show first</legend>
              {QUEUE_ORDERS.map(({ key, label }) => <label key={key}>
                <input type="radio" name="queue-order" value={key} checked={order === key} onChange={() => setOrder(key)} />{label}
              </label>)}
            </fieldset>}
            <div className={styles.tabs} role="group" aria-label="Filter the queue">
              {TABS.map(({ view: opens, label }) => <button key={label} type="button" aria-pressed={view === opens} onClick={() => openList(opens)}>
                {label} ({loaded ? counts[opens] : "–"})
              </button>)}
            </div>
            <form className={styles.search} role="search" onSubmit={(event) => {
              event.preventDefault();
              if (completed) { setHistorySearch(cleanSearch(search)); setPage(1); }
            }}>
              <Search aria-hidden="true" />
              <label className="sr-only" htmlFor="queue-search">{completed ? "Search by order ID" : "Search by order ID or customer name"}</label>
              <input id="queue-search" type="search" enterKeyHint="search" maxLength={100} value={search}
                placeholder={completed ? "Search by order ID…" : "Search by order ID or customer name…"} onChange={(event) => typeSearch(event.target.value)} />
              {completed && <button type="submit">Search</button>}
            </form>

            {failure && !pending ? <ErrorCard message={failure} onRetry={completed ? history.reload : reload} />
              : pending ? <LoadingCards />
              : listed.length ? <ul className={styles.list} onClickCapture={() => { if (!chosen) queueTop.current = window.scrollY; }}>
                {listed.map((delivery) => <QueueCard key={delivery._id} delivery={delivery} selected={shown?._id === delivery._id} onSelect={() => choose(delivery._id)} />)}
              </ul>
              : <EmptyCard icon={Package} title={noMatch ? "No matching deliveries" : completed ? "Nothing completed yet" : "No deliveries here"}
                  text={noMatch ? completed ? "Check the order ID and try again." : "Try another order ID or customer name." : completed ? "Orders you deliver appear here." : "Orders given to you appear here by themselves."} />}

            {pages && pages.totalPages > 1 && <div className={styles.pages}>
              <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft aria-hidden="true" /></button>
              <span>Page {pages.page} of {pages.totalPages}</span>
              <button type="button" aria-label="Next page" disabled={page >= pages.totalPages} onClick={() => setPage(page + 1)}><ChevronRight aria-hidden="true" /></button>
            </div>}
          </section>

          <section ref={panel} className={styles.panel} tabIndex={-1} aria-label="Chosen delivery">
            {shown && !pending && !failure
              ? <DeliveryPanel key={shown._id} delivery={shown} onBack={backToQueue}
                  actions={{ ...actions, next: (delivery) => { keep(delivery); actions.next(delivery); } }} />
              : <div className={styles.nothing}><Truck aria-hidden="true" /><p>{pending ? "Loading your deliveries…" : "Choose a delivery to see where to go and what to collect."}</p></div>}
          </section>
        </div>
      </div>
      {actions.dialogs}
    </>
  );
}
