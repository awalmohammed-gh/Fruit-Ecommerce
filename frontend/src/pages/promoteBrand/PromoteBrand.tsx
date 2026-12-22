/**
 * PromoteBrand (/promote-your-brand, 2026-12-22): the page where a business that doesn't sell on GreenFarm asks to
 * advertise. Module: promoteBrand (brand advertising). Linked from "Advertise with us" (pages/sellerCenter/
 * SellerWelcome.tsx) and the footer. Public, in its own layout without the store's header and footer
 * (layout/BrandRequestLayout.tsx).
 * Three steps: where (each place with its price a day, or a budget and we choose), which days (a start and a number of
 * days; the end follows), and the picture or GIF with the business's details. The total is always in view.
 * Sending starts nothing: staff read it in Admin → Brand Adverts → Requests and contact the business.
 * State: the answers, the step, the picture, sending, and sent (a thank-you in its place). API: brandsApi.options and
 * brandsApi.enquire; the server works out the price again and refuses the request if it has changed meanwhile.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowLeftIcon, CheckIcon, CircleCheckIcon, Loader2Icon } from "lucide-react";
import { errorMessage } from "../../components/toast/toast";
import { ApiError } from "../../frontApisRoute/client";
import { brandsApi, placeName, type BrandOptions } from "../../frontApisRoute/brands";
import { cedis, endOf, moment, startOf, totalFor } from "../../utils/brandTimes";
import { EMPTY, problemsOf, STEPS, webAddress, type Answers, type Key, type Problems } from "./form";
import { DaysStep, DetailsStep, PlaceStep } from "./Steps";
import styles from "./PromoteBrand.module.css";

const TITLES = ["Where do you want your advert?", "Which days?", "Your picture and details"];

export default function PromoteBrand() {
  const [options, setOptions] = useState<BrandOptions | null>(null);
  const [form, setForm] = useState<Answers>(EMPTY);
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [problems, setProblems] = useState<Problems>({});
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const busy = progress !== null;
  const heading = useRef<HTMLHeadingElement>(null);
  // A second tap while the first request is on its way does nothing.
  const sending = useRef(false);

  const [tries, setTries] = useState(0);
  const [optionsError, setOptionsError] = useState("");
  useEffect(() => {
    let current = true;
    brandsApi.options().then((next) => { if (current) { setOptions(next); setOptionsError(""); } })
      .catch((failure: unknown) => { if (current) setOptionsError(errorMessage(failure, "We couldn't load the prices.")); });
    return () => { current = false; };
  }, [tries]);

  const change = (key: Key, value: string) => {
    setForm((previous) => ({ ...previous, [key]: value }));
    // A change to the days or the start can also settle the other boxes' problem (a full place).
    setProblems((previous) => key === "days" || key === "day" || key === "time" ? {} : { ...previous, [key]: undefined });
  };
  const go = (next: number) => {
    setStep(next);
    setProblems({});
    setError("");
    window.scrollTo({ top: 0 });
    // Screen readers and the keyboard follow to the new step.
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  };

  const days = Number(form.days), start = startOf(form.day, form.time), end = endOf(start, days);
  const dayPrice = options?.places.find((entry) => entry.place === form.place)?.dayPrice ?? null;
  const total = totalFor(dayPrice, days);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending.current || !options) return;
    // Every step up to this one again: time may have passed since the days were chosen.
    for (let check = 0; check <= step; check += 1) {
      const found = problemsOf(check, form, options), first = Object.keys(found)[0];
      if (!first) continue;
      if (check !== step) go(check);
      setProblems(found);
      requestAnimationFrame(() => document.getElementById(`brand-${first}`)?.focus());
      return;
    }
    if (step < STEPS.length - 1) return go(step + 1);
    sending.current = true;
    setProgress(0);
    setError("");
    try {
      const { day, time, days: count, website, ...rest } = form; void day; void time;
      await brandsApi.enquire({ ...rest, start, days: Number(count), price: total, website: webAddress(website) }, file, setProgress);
      setSent(true);
      window.scrollTo({ top: 0 });
    } catch (failure) {
      setError(errorMessage(failure, "We couldn't send your request. Please try again."));
      // The price changed while the form was open: show the new one.
      if (failure instanceof ApiError && failure.status === 409) setTries((count) => count + 1);
    } finally {
      sending.current = false;
      setProgress(null);
    }
  };

  if (sent) return (
    <section className={styles.sent}>
      <span className={styles.sentIcon}><CircleCheckIcon aria-hidden="true" /></span>
      <h1>Thank you, we have your request</h1>
      <p role="status">We check it and contact you on {form.phone.trim()} or {form.email.trim()}. Nothing is shown and nothing is charged before you agree.</p>
      <Link to="/" className={styles.primary}>Go to the store</Link>
    </section>
  );

  const totalText = form.place === "unsure" ? form.budget.trim() || "Your budget" : total !== null ? cedis(total) : form.place && options ? "We send you the price" : "–";
  const shared = { form, problems, busy, options, change };
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1>Advertise your brand on GreenFarm</h1>
        <p>You don't need to sell here. Choose a place and your days, and send us your picture.</p>
      </header>
      <form onSubmit={(event) => { void submit(event); }} noValidate aria-busy={busy} className={styles.layout}>
        <section className={styles.panel} aria-labelledby="brand-step-title">
          <ol className={styles.steps} aria-label="Steps">
            {STEPS.map((name, index) => (
              <li key={name} className={index === step ? styles.now : index < step ? styles.done : ""} aria-current={index === step ? "step" : undefined}>
                <span className={styles.dot} aria-hidden="true">{index < step ? <CheckIcon /> : index + 1}</span>{name}
              </li>
            ))}
          </ol>
          <h2 id="brand-step-title" ref={heading} tabIndex={-1}>{TITLES[step]}</h2>
          {optionsError && !options && <p role="alert" className={styles.alert}>{optionsError} <button type="button" onClick={() => setTries((count) => count + 1)}>Try again</button></p>}
          {step === 0 && <PlaceStep {...shared} />}
          {step === 1 && <DaysStep {...shared} />}
          {step === 2 && <DetailsStep {...shared} file={file} onFile={setFile} />}
          {error && <p role="alert" className={styles.alert}>{error}</p>}
        </section>

        <aside className={styles.summary} aria-label="Your advert">
          <h2>Your advert</h2>
          <dl>
            <div><dt>Where</dt><dd>{form.place === "unsure" ? "We choose for you" : form.place ? placeName(form.place) : "Not chosen yet"}</dd></div>
            <div><dt>Starts</dt><dd>{start ? moment(`${start}:00Z`) : "Not chosen yet"}</dd></div>
            <div><dt>Ends</dt><dd>{end ? moment(end) : "Not chosen yet"}</dd></div>
          </dl>
          <p className={styles.note}>You pay only after we have approved your picture. Every paid picture is marked Advertisement.</p>
        </aside>

        {/* The total and the way on: under the summary on wide screens, at the bottom of the screen on phones. */}
        <div className={styles.bar}>
          <p className={styles.total}><span>{form.place === "unsure" ? "Budget" : "Total"}{total !== null && ` for ${days} day${days === 1 ? "" : "s"}`}</span><strong aria-live="polite">{totalText}</strong></p>
          <div className={styles.buttons}>
            {step > 0 && <button type="button" className={styles.back} disabled={busy} onClick={() => go(step - 1)} aria-label="Back"><ArrowLeftIcon aria-hidden="true" /></button>}
            <button type="submit" className={styles.primary} disabled={busy || !options}>
              {busy ? <><Loader2Icon className={styles.spin} aria-hidden="true" />{file && progress < 100 ? `Sending ${progress}%` : "Sending…"}</> : step < STEPS.length - 1 ? "Continue" : "Send request"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
