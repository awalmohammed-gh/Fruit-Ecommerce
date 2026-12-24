/**
 * BrandPay (/promote-your-brand/pay#<code>, 2026-12-22): a brand's private page for one advert: what it is, its price,
 * paying for it, and renewing it. Module: promoteBrand (brand advertising). In layout/BrandRequestLayout.tsx, no sign-in:
 * the code from the emailed link is the key (backend/services/brandEmails.ts), and it shows no contact details.
 * Paying happens on Paystack's own page (mobile money or card); nothing of it is typed here. The browser forgets the part
 * after # on the way back, so the code waits in this tab's sessionStorage. What the browser says about the payment is
 * never believed: the server asks Paystack, and this page only asks the server, for a minute after coming back.
 * Nothing is ever charged by itself; renewing makes a new advert that is paid here too.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Loader2Icon } from "lucide-react";
import BrandPicture from "../../components/brands/BrandPicture";
import Loading from "../../components/card/Loading";
import { errorMessage } from "../../components/toast/toast";
import { brandsApi, placeName, type PayView } from "../../frontApisRoute/brands";
import { useSellerSupport } from "../../hooks/useSellerSupport";
import { cedis, daysBetween, moment } from "../../utils/brandTimes";
import styles from "./PromoteBrand.module.css";

const KEPT = "gf-brand-pay", CHECKS = 15, EVERY = 4000;
const PAGE = "/promote-your-brand/pay";
const keep = (code: string) => { try { sessionStorage.setItem(KEPT, code); } catch { /* the emailed link still works */ } };
const kept = () => { try { return sessionStorage.getItem(KEPT) ?? ""; } catch { return ""; } };
const isPaystack = (url: string) => { try { const { protocol, hostname } = new URL(url); return protocol === "https:" && hostname.endsWith(".paystack.com"); } catch { return false; } };

/** The heading and what it means, in the brand's words. */
function wording(view: PayView): [string, string] {
  const from = moment(view.startsAt), until = moment(view.endsAt);
  switch (view.state) {
    case "awaiting-payment": return ["Your advert is approved", "Pay, and it shows by itself. If you pay after the start, it starts then and keeps all its days."];
    case "scheduled": return ["Your advert is paid", `It shows by itself from ${from}. You don't need to do anything.`];
    case "running": return ["Your advert is on GreenFarm", `Shoppers see it until ${until}.`];
    case "unpaid": return ["The time to pay is over", "You can still pay if no other brand has taken the place. It then keeps all its days."];
    case "ended": return view.paid ? ["Your advert has ended", `It ran until ${until}. Thank you for advertising with us.`] : ["The time to pay is over", "You can still pay if no other brand has taken the place. It then starts now and keeps all its days."];
    case "draft": case "submitted": return ["We are changing your advert", "We email you as soon as it is ready."];
    case "cancelled": return ["This advert was cancelled", "Please call us if you have a question."];
    default: return ["Your advert is paused", "Please call us if you have a question."];
  }
}

export default function BrandPay() {
  const { hash, search } = useLocation(), navigate = useNavigate(), support = useSellerSupport();
  const [returned] = useState(() => new URLSearchParams(search).has("reference"));
  const code = hash.slice(1) || (returned ? kept() : "");
  const [loaded, setLoaded] = useState<{ code: string; view: PayView | null; error: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [checks, setChecks] = useState(returned ? CHECKS : 0);
  const heading = useRef<HTMLHeadingElement>(null);

  // Paystack's address goes, and the code comes back, so a refresh or a bookmark opens this advert.
  useEffect(() => { if (code && (search || !hash)) void navigate(`${PAGE}#${code}`, { replace: true }); }, [code, hash, search, navigate]);

  const load = useCallback(async (which: string) => {
    try { const view = await brandsApi.payView(which); setLoaded({ code: which, view, error: "" }); }
    // A check that fails while the page is open changes nothing on it.
    catch (failure) { setLoaded((previous) => previous?.view && previous.code === which ? previous : { code: which, view: null, error: errorMessage(failure, "We couldn't open your advert. Please try again.") }); }
  }, []);
  useEffect(() => { if (code) void load(code); }, [code, load]);

  const view = loaded?.code === code ? loaded.view : null;
  const waiting = !!view && view.started && checks > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => { setChecks((left) => left - 1); void load(code); }, EVERY);
    return () => clearTimeout(timer);
  }, [waiting, checks, code, load]);

  const pay = async () => {
    if (busy) return;
    setBusy(true); setProblem("");
    try {
      const { url } = await brandsApi.startPay(code);
      if (!isPaystack(url)) throw new Error("not Paystack");
      keep(code);
      window.location.assign(url);
      // Stays busy while the browser leaves; back from Paystack with the Back button starts afresh.
      setTimeout(() => setBusy(false), 8000);
    } catch (failure) {
      setProblem(errorMessage(failure, "We couldn't open the payment. Please try again."));
      setBusy(false);
      void load(code);
    }
  };
  const open = (next: string) => { setChecks(0); setProblem(""); void navigate(`${PAGE}#${next}`); window.scrollTo({ top: 0 }); requestAnimationFrame(() => heading.current?.focus({ preventScroll: true })); };
  const renew = async () => {
    if (busy) return;
    setBusy(true); setProblem("");
    try { open((await brandsApi.renew(code)).code); }
    catch (failure) { setProblem(errorMessage(failure, "We couldn't renew your advert. Please try again.")); void load(code); }
    finally { setBusy(false); }
  };

  const call = <>Call us on <a href={support.phoneHref}>{support.phone}</a>{support.email && <> or write to <a href={`mailto:${support.email}`}>{support.email}</a></>}.</>;
  if (!code || (loaded?.code === code && !view)) return (
    <section className={styles.sent}>
      <h1>We can't open this page</h1>
      <p role="alert">{code ? loaded!.error : "Open the link in our email again. It is private, so it only works with the whole address."}</p>
      {code ? <button type="button" className={styles.primary} onClick={() => { setLoaded(null); void load(code); }}>Try again</button> : <Link to="/promote-your-brand" className={styles.primary}>Advertise your brand</Link>}
    </section>
  );
  if (!view) return <Loading label="Opening your advert" />;

  const [title, text] = wording(view), payable = !view.paid && ["awaiting-payment", "unpaid", "ended"].includes(view.state), days = daysBetween(view.startsAt, view.endsAt);
  const spinner = <Loader2Icon className={styles.spin} aria-hidden="true" />;
  return (
    <div className={styles.page}>
      <header className={styles.head}><h1 ref={heading} tabIndex={-1} style={{ outline: "none" }}>{title}</h1><p role="status">{text}</p></header>
      <div className={styles.pay}>
        <section className={styles.panel} aria-label="Your advert">
          <div className={styles.shapes}>
            <figure><BrandPicture src={view.wideImage} alt={view.alt} brand={view.brand} /><figcaption>Computers and tablets</figcaption></figure>
            <figure><BrandPicture phone src={view.phoneImage} alt="" brand={view.brand} /><figcaption>Phones</figcaption></figure>
          </div>
          <dl className={styles.facts}>
            <div><dt>Brand</dt><dd>{view.brand}</dd></div>
            <div><dt>Package</dt><dd>{view.packageName && `${view.packageName}, `}{days} day{days === 1 ? "" : "s"}</dd></div>
            <div><dt>Where</dt><dd>{view.places.map(placeName).join(", ")}</dd></div>
            <div><dt>Runs (Ghana time)</dt><dd>{moment(view.startsAt)} to {moment(view.endsAt)}</dd></div>
          </dl>
        </section>
        <aside className={styles.payCard} aria-label="Payment">
          <p className={styles.total}><span>{view.paid ? "Paid" : "To pay"}</span><strong>{cedis(view.price)}</strong></p>
          {payable && (view.online ? <>
            {waiting ? <p className={styles.good} role="status">{spinner} Checking your payment…</p> : view.started && returned && <p role="status">We haven't received your payment yet. If you approved it, this page updates when it comes. <button type="button" className={styles.quiet} onClick={() => setChecks(CHECKS)}>Check again</button></p>}
            <button type="button" className={styles.primary} disabled={busy || waiting} onClick={() => { void pay(); }}>{busy ? <>{spinner} Opening…</> : `Pay ${cedis(view.price)}`}</button>
            <p>Mobile money or card, on Paystack's safe page.{view.payBy && view.state === "awaiting-payment" && <> Please pay by <strong>{moment(view.payBy)}</strong>.</>}</p>
            <p>Do you want to pay another way? {call}</p>
          </> : <p>To pay: {call}{view.payBy && view.state === "awaiting-payment" && <> Please pay by <strong>{moment(view.payBy)}</strong>.</>}</p>)}
          {view.renew && <>
            <p>Keep it on GreenFarm: {view.renew.days} more days from {moment(view.renew.startsAt)} for <strong>{cedis(view.renew.price)}</strong>, with the same picture.</p>
            <button type="button" className={styles.primary} disabled={busy} onClick={() => { void renew(); }}>{busy ? <>{spinner} One moment…</> : "Renew"}</button>
            <p>You pay on the next page. If you don't renew, it ends by itself and nothing is charged.</p>
          </>}
          {view.next && <button type="button" className={styles.primary} onClick={() => open(view.next!)}>See your next advert</button>}
          {view.paid && !view.renew && !view.next && view.state === "ended" && <Link to="/promote-your-brand/start" className={styles.primary}>Advertise again</Link>}
          {problem && <p role="alert" className={styles.alert}>{problem}</p>}
        </aside>
      </div>
    </div>
  );
}
