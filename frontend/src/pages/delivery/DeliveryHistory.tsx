/**
 * DeliveryHistory (/delivery-partner/history): every delivery this rider finished. Module: pages/delivery.
 *
 * The period on top decides everything below it: the totals (history/HistoryTotals) and the list, day by day, each
 * delivery opening in place (history/HistoryRow). The list is also narrowed by how the delivery ended and by order ID;
 * the totals are not, so they always describe the whole period.
 * The address holds what is on screen (?period=, &from=, &to=, &status=, &q=, &page=), so a reload, a link and the back
 * button all show the same thing. The server filters, adds up and pages. Words and dates: utils/riderHistory.ts.
 */
import { useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, History, Search } from "lucide-react";
import { ErrorCard } from "../../components/Delivery/States";
import { deliveryApi } from "../../frontApisRoute/delivery";
import { riderLive, useLiveChanges } from "../../hooks/useLiveChanges";
import { useResource } from "../../hooks/useResource";
import { cedis } from "../../utils/delivery";
import { cleanSearch } from "../../utils/deliveryQueue";
import { byDay, dayName, OUTCOMES, outcomeFrom, periodFrom, periodName, periodRange, PERIODS } from "../../utils/riderHistory";
import { usePartner } from "./DeliveryLayout";
import HistoryRow from "./history/HistoryRow";
import HistoryTotals from "./history/HistoryTotals";
import { PageTop, PeriodTabs } from "./PageTop";
import styles from "./DeliveryHistory.module.css";

export default function DeliveryHistory() {
  const { partner } = usePartner();
  const [params, setParams] = useSearchParams();
  const chosen = { from: params.get("from") ?? "", to: params.get("to") ?? "" };
  const period = periodFrom(params.get("period"));
  const range = periodRange(period, chosen);
  const status = outcomeFrom(params.get("status"));
  const q = cleanSearch(params.get("q") ?? "");
  const page = Math.max(1, Math.floor(Number(params.get("page"))) || 1);
  const [search, setSearch] = useState(q);
  const listed = useRef<HTMLElement>(null);

  const days = `${range.from ?? ""}:${range.to ?? ""}`;
  const list = useResource(`partner-history:${partner._id}:${days}:${status}:${q}:${page}`, () => deliveryApi.history({ ...range, status, q, page }), partner._id);
  const sums = useResource(`partner-history-totals:${partner._id}:${days}`, () => deliveryApi.historyTotals(range), partner._id);
  useLiveChanges(riderLive(partner._id), "deliveries", () => { list.reload(); sums.reload(); });

  /** Changes part of the address; anything but another page starts again at the first page. */
  const show = (change: Record<string, string>) => {
    const next = { period, ...(period === "dates" && chosen), status, q, ...change };
    setParams(Object.fromEntries(Object.entries(next).filter(([, value]) => value)), { replace: true });
  };
  const openPage = (next: number) => { show({ page: String(next) }); listed.current?.scrollIntoView(); };
  const chooseDates = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const dates = new FormData(event.currentTarget);
    show({ from: String(dates.get("from")), to: String(dates.get("to")) });
  };
  const everything = () => { setSearch(""); setParams({}, { replace: true }); };

  const rows = list.data?.deliveries;
  const pages = list.data?.pagination;
  // The previous period's numbers never stand under the new period's name.
  const totals = sums.loading && !sums.data ? null : sums.data?.totals ?? null;
  const counts = { "": totals && totals.delivered + totals.failed + totals.closed, Delivered: totals?.delivered, "Failed Delivery": totals?.failed, Closed: totals?.closed };
  const today = new Date().toISOString().slice(0, 10);
  const narrowed = Boolean(q || status || period);

  return (
    <div className={styles.page}>
      <PageTop icon={History} title="Delivery History" text="Every delivery you finished, what you took at the door and what you earned." />
      <PeriodTabs periods={PERIODS} chosen={period} onChoose={(key) => show({ period: key, from: "", to: "" })} />
      {period === "dates" && <form key={days} className={styles.dates} onSubmit={chooseDates}>
        <label>From<input type="date" name="from" defaultValue={chosen.from} max={today} /></label>
        <label>To<input type="date" name="to" defaultValue={chosen.to} max={today} /></label>
        <button type="submit">Show</button>
      </form>}

      <div className={styles.columns}>
        <div className={sums.loading ? styles.waiting : undefined}><HistoryTotals totals={totals} period={periodName(range)} /></div>

        <section ref={listed} className={styles.list} aria-label="Finished deliveries">
          <div className={styles.tools}>
            <div className={styles.tabs} role="group" aria-label="How it ended">
              {OUTCOMES.map((outcome) => <button key={outcome.label} type="button" aria-pressed={status === outcome.status} onClick={() => show({ status: outcome.status })}>
                {outcome.label}<span>{counts[outcome.status] ?? "–"}</span>
              </button>)}
            </div>
            <form className={styles.search} role="search" onSubmit={(event) => { event.preventDefault(); show({ q: cleanSearch(search) }); }}>
              <Search aria-hidden="true" />
              <label className="sr-only" htmlFor="history-search">Search by order ID</label>
              <input id="history-search" type="search" enterKeyHint="search" maxLength={100} placeholder="Search by order ID…" value={search}
                onChange={(event) => { setSearch(event.target.value); if (!event.target.value && q) show({ q: "" }); }} />
              <button type="submit">Search</button>
            </form>
          </div>

          {list.error && !rows ? <ErrorCard message={list.error} onRetry={list.reload} />
            : !rows ? <ul className={styles.loading} role="status" aria-label="Loading your history">{[1, 2, 3, 4].map((line) => <li key={line} />)}</ul>
            : !rows.length ? <div className={styles.empty}>
              <History aria-hidden="true" />
              <strong>{q ? `No order matches "${q}"` : narrowed ? "Nothing here" : "No finished deliveries yet"}</strong>
              <p>{q ? "Check the order ID, or search in all your deliveries." : narrowed ? "No delivery ended this way in this period." : "A delivery appears here once you complete it."}</p>
              {narrowed && <button type="button" onClick={everything}>Show everything</button>}
            </div>
            : <div className={list.loading ? styles.waiting : undefined} aria-busy={list.loading}>
              {byDay(rows).map(({ date, rows: ofDay }) => {
                const day = totals?.days.find((entry) => entry.date === date);
                return <section key={date} className={styles.day} aria-label={dayName(date)}>
                  <header><h3>{dayName(date)}</h3>{day && <p>{day.delivered} delivered · <b>{cedis(day.earned)}</b> earned</p>}</header>
                  {ofDay.map((delivery) => <HistoryRow key={delivery._id} delivery={delivery} />)}
                </section>;
              })}
            </div>}

          {pages && pages.totalPages > 1 && <div className={styles.pages}>
            <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => openPage(page - 1)}><ChevronLeft aria-hidden="true" /></button>
            <span>Page {pages.page} of {pages.totalPages}</span>
            <button type="button" aria-label="Next page" disabled={page >= pages.totalPages} onClick={() => openPage(page + 1)}><ChevronRight aria-hidden="true" /></button>
          </div>}
        </section>
      </div>
    </div>
  );
}
