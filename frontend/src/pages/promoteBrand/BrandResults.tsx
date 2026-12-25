/**
 * BrandResults (/promote-your-brand/results#<code>, 2026-12-25): a brand's private dashboard for one advert, written for
 * someone who has never read a report. Module: promoteBrand (brand advertising). In layout/BrandRequestLayout.tsx, no
 * sign-in: the code from the emailed link is the only key (backend/services/brandResults.ts).
 * From top to bottom: how it is doing in a sentence and how many days are left, four big numbers, a bar for every day
 * (DayChart.tsx), every place (PlaceResults.tsx), a list of the days (DayList.tsx), and how we count.
 * It only shows: nothing can be changed or paid here, and it never gets a price, contact details or another brand's
 * numbers. State: the answer; refreshing keeps the old numbers on the screen until the new ones are there.
 */
import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { CalendarDaysIcon, EyeIcon, MousePointerClickIcon, PercentIcon, RefreshCwIcon } from "lucide-react";
import BrandPicture from "../../components/brands/BrandPicture";
import Loading from "../../components/card/Loading";
import toast, { errorMessage } from "../../components/toast/toast";
import { brandsApi, type ResultsView } from "../../frontApisRoute/brands";
import { useSellerSupport } from "../../hooks/useSellerSupport";
import { everyDay, progress, verdict } from "../../utils/brandResults";
import { moment } from "../../utils/brandTimes";
import { clicksPer100 } from "../admin/lib/advertResults";
import DayChart from "./DayChart";
import DayList from "./DayList";
import PlaceResults from "./PlaceResults";
import styles from "./BrandResults.module.css";
import shared from "./PromoteBrand.module.css";

const STATE: Record<ResultsView["state"], { label: string; title: string }> = {
  waiting: { label: "Not started yet", title: "Your advert is waiting to start" }, running: { label: "Live now", title: "Your advert is on GreenFarm" },
  paused: { label: "Paused", title: "Your advert isn't shown right now" }, ended: { label: "Ended", title: "Your advert has ended" }, cancelled: { label: "Cancelled", title: "This advert was cancelled" },
};
const number = (value: number) => value.toLocaleString("en-GH");

export default function BrandResults() {
  const code = useLocation().hash.slice(1), support = useSellerSupport();
  const [loaded, setLoaded] = useState<{ code: string; view: ResultsView | null; error: string } | null>(null);
  const [busy, setBusy] = useState(false);
  /** Gives what went wrong, or "" when the new numbers are there. */
  const load = useCallback((which: string) => brandsApi.resultsView(which).then(
    (view) => { setLoaded({ code: which, view, error: "" }); return ""; },
    (failure: unknown) => {
      const error = errorMessage(failure, "We couldn't open your results. Please try again.");
      setLoaded((previous) => previous?.view && previous.code === which ? previous : { code: which, view: null, error });
      return error;
    },
  ), []);
  useEffect(() => { if (code) void load(code); }, [code, load]);
  const refresh = async () => { setBusy(true); const error = await load(code); setBusy(false); if (error) toast.error(error); };

  const current = loaded?.code === code ? loaded : null, view = current?.view;
  if (!code || (current && !view)) return (
    <section className={shared.sent}>
      <h1>We can't open this page</h1>
      <p role="alert">{current ? current.error : "Open the link in our email again. It is private, so it only works with the whole address."}</p>
      {code ? <button type="button" className={shared.primary} onClick={() => { setLoaded(null); void load(code); }}>Try again</button> : <Link to="/promote-your-brand" className={shared.primary}>Advertise your brand</Link>}
    </section>
  );
  if (!view) return <Loading label="Opening your results" />;

  const { state, results: { total, places } } = view, { label, title } = STATE[state];
  const { day, total: length, left } = progress(view), days = everyDay(view), today = days.find((entry) => entry.today);
  const call = <>Call us on <a href={support.phoneHref}>{support.phone}</a>{support.email && <> or write to <a href={`mailto:${support.email}`}>{support.email}</a></>}.</>;
  const live = state === "running" && today;
  const figures = [
    { icon: EyeIcon, name: "Times seen", value: number(total.views), text: "How often your advert was on a shopper's screen.", extra: live && `${number(live.views)} today so far` },
    { icon: MousePointerClickIcon, name: "Times opened", value: number(total.clicks), text: "How often someone tapped it to see more.", extra: live && `${number(live.clicks)} today so far` },
    { icon: PercentIcon, name: "Opened out of 100", value: clicksPer100(total), text: "Of every 100 times it was seen, this many were opened." },
    { icon: CalendarDaysIcon, name: state === "running" ? "Days left" : "Days booked", value: String(state === "running" ? left : length), text: state === "running" ? `Today is day ${day} of ${length}.` : `${moment(view.startsAt)} to ${moment(view.endsAt)}.` },
  ];
  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <div className={styles.heroText}>
          <p className={styles.state} data-state={state}><i aria-hidden="true" />{label}</p>
          <h1>{title}</h1>
          <p className={styles.verdict}>{state === "waiting" ? `It shows by itself from ${moment(view.startsAt)}, Ghana time. Open this page again after that to see how it is doing.` : verdict(view)}</p>
          {state === "running" && <div className={styles.progress}>
            <span className={styles.progressBar} aria-hidden="true"><span style={{ width: `${(day / length) * 100}%` }} /></span>
            <p>Shown until {moment(view.endsAt)}, Ghana time</p>
          </div>}
          {(state === "paused" || state === "cancelled") && <p>Do you have a question? {call}</p>}
        </div>
        <figure className={styles.picture}>
          <BrandPicture src={view.wideImage} alt={view.alt} brand={view.brand} />
          <figcaption>{view.brand}{view.packageName && `, ${view.packageName} package`}</figcaption>
        </figure>
      </header>

      {state !== "waiting" && <>
        <dl className={styles.figures}>
          {figures.map(({ icon: Icon, name, value, text, extra }) => (
            <div key={name}><dt><Icon aria-hidden="true" />{name}</dt><dd><strong>{value}</strong>{extra && <span className={styles.extra}>{extra}</span>}<span>{text}</span></dd></div>
          ))}
        </dl>
        {total.views > 0 && <section className={styles.card} aria-labelledby="by-day">
          <div className={styles.cardHead}>
            <div><h2 id="by-day">Seen, day by day</h2><p>Each bar is one day. The number on it is how often your advert was seen that day.</p></div>
          </div>
          <DayChart days={days} />
        </section>}
        <div className={styles.columns}>
          <PlaceResults places={view.places} counted={places} />
          {days.length > 0 && <DayList days={days} />}
        </div>
      </>}

      <footer className={styles.foot}>
        <div>
          <h2>How we count</h2>
          <p>Seen: at least half of your picture was on the screen for a second. Opened: someone tapped it. The numbers are a good guide, not an exact count: one person can be counted more than once.</p>
          <p>This page is private. Only share its link with people who may see these numbers.</p>
        </div>
        <div className={styles.footButtons}>
          {state === "ended" && <Link to="/promote-your-brand/start" className={shared.primary}>Advertise again</Link>}
          <button type="button" className={styles.refresh} disabled={busy} onClick={() => { void refresh(); }}><RefreshCwIcon className={busy ? shared.spin : undefined} aria-hidden="true" />{busy ? "Refreshing…" : "Refresh the numbers"}</button>
          <p role="status">Updated {moment(view.asOf)}</p>
        </div>
      </footer>
    </div>
  );
}
