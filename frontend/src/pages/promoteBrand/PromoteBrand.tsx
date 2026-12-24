/**
 * PromoteBrand (/promote-your-brand/start, 2026-12-22): the page where a business that doesn't sell on GreenFarm asks to
 * advertise. Module: promoteBrand (brand advertising). Reached from
 * /promote-your-brand (BrandLanding.tsx), which explains it first: a package chosen there comes in the address
 * (?package=premium), and the name and picture tried there come from draft.ts. Public, in its own layout without the store's header and footer
 * (layout/BrandRequestLayout.tsx).
 * Three steps: the package (or we choose), the pictures or GIFs (or GreenFarm designs them), and the start with the
 * business's details. The price is always in view.
 * Sending starts nothing: the Super Admin approves it in Admin → Brand Advertising → Requests, the business gets a private
 * payment link by email (BrandPay.tsx), and once it has paid the advert shows by itself.
 * State: the answers, the step, the pictures, sending, and sent (a thank-you in its place). API: brandsApi.options and
 * brandsApi.enquire; the server works out the price again and refuses the request if it has changed meanwhile.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeftIcon, CheckIcon, CircleCheckIcon, Loader2Icon } from "lucide-react";
import { errorMessage } from "../../components/toast/toast";
import { ApiError } from "../../frontApisRoute/client";
import { brandsApi, placeName, type BrandOptions } from "../../frontApisRoute/brands";
import { useUploadRule } from "../../hooks/useUploadRule";
import { cedis, endOf, moment, priceOf, startOf } from "../../utils/brandTimes";
import { firstAnswers, packageOf, problemsOf, STEPS, webAddress, type Answers, type Key, type Pictures, type Problems } from "./form";
import { readDraft } from "./draft";
import { DetailsStep, PackageStep, PictureStep } from "./Steps";
import styles from "./PromoteBrand.module.css";

const TITLES = ["Choose your package", "Your picture", "When it starts, and who you are"];

export default function PromoteBrand() {
  const [options, setOptions] = useState<BrandOptions | null>(null);
  const [address] = useSearchParams();
  const [form, setForm] = useState<Answers>(() => firstAnswers(address.get("package"), readDraft().name));
  const [step, setStep] = useState(0);
  const [pictures, setPictures] = useState<Pictures>(() => ({ wide: readDraft().picture, phone: null }));
  const { maxBytes } = useUploadRule("brand-picture");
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
    setProblems((previous) => ({ ...previous, [key]: undefined, ...(key === "time" && { day: undefined }), ...(key === "design" && { picture: undefined }) }));
  };
  const changePictures = (next: Partial<Pictures>) => {
    setPictures((previous) => ({ ...previous, ...next }));
    setProblems((previous) => ({ ...previous, picture: undefined }));
  };
  const go = (next: number) => {
    setStep(next);
    setProblems({});
    setError("");
    window.scrollTo({ top: 0 });
    // Screen readers and the keyboard follow to the new step.
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  };

  const pack = packageOf(form, options), design = form.design === "yes";
  const start = startOf(form.day, form.time), end = pack && endOf(start, pack.days);
  const total = pack && priceOf(pack.price, design, options!.designFee);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending.current || !options) return;
    // Every step up to this one again: the packages may have changed since.
    for (let check = 0; check <= step; check += 1) {
      const found = problemsOf(check, form, pictures, options, maxBytes), first = Object.keys(found)[0];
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
      const { day, time, website, ...rest } = form; void day; void time;
      await brandsApi.enquire({ ...rest, package: pack?.key ?? "", design, start, days: pack?.days ?? null, price: total, website: webAddress(website) }, pictures.wide, design ? null : pictures.phone, setProgress);
      setSent(true);
      window.scrollTo({ top: 0 });
    } catch (failure) {
      setError(errorMessage(failure, "We couldn't send your request. Please try again."));
      // The package changed while the form was open: show it as it is now.
      if (failure instanceof ApiError && failure.status === 409) setTries((count) => count + 1);
    } finally {
      sending.current = false;
      setProgress(null);
    }
  };

  if (sent) return (
    <section className={styles.sent}>
      <span className={styles.sentIcon}><CircleCheckIcon aria-hidden="true" /></span>
      <h1>Thank you, we have your advert</h1>
      <p role="status">{design ? "We design your picture and then" : "We check it and then"} email {form.email.trim()} a private link to pay. When you have paid, your advert shows by itself. Nothing is charged before that.</p>
      <Link to="/" className={styles.primary}>Go to the store</Link>
    </section>
  );

  const totalText = total ? cedis(total) : form.package && options ? "We send you the price" : "–";
  const shared = { form, problems, busy, options, change };
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1>Advertise your brand on GreenFarm</h1>
        <p>You don't need to sell here. Choose a package and send your picture. When we approve it, you pay and it shows by itself. <Link to="/promote-your-brand">See how it will look</Link></p>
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
          {step === 0 && <PackageStep {...shared} />}
          {step === 1 && <PictureStep {...shared} pictures={pictures} onPictures={changePictures} />}
          {step === 2 && <DetailsStep {...shared} />}
          {error && <p role="alert" className={styles.alert}>{error}</p>}
        </section>

        <aside className={styles.summary} aria-label="Your advert">
          <h2>Your advert</h2>
          <dl>
            <div><dt>Package</dt><dd>{pack ? `${pack.name}, ${pack.days} days` : form.package === "unsure" ? "We choose for you" : "Not chosen yet"}</dd></div>
            {pack && <div><dt>Where</dt><dd>{pack.places.map(placeName).join(", ")}</dd></div>}
            {design && <div><dt>Picture</dt><dd>GreenFarm designs it</dd></div>}
            <div><dt>Starts</dt><dd>{start ? moment(`${start}:00Z`) : "Not chosen yet"}</dd></div>
            {end && <div><dt>Ends</dt><dd>{moment(end)}</dd></div>}
          </dl>
          <p className={styles.note}>You pay only after we have approved your picture. Every paid picture is marked Advertisement. It is never renewed or charged by itself.</p>
        </aside>

        {/* The total and the way on: under the summary on wide screens, at the bottom of the screen on phones. */}
        <div className={styles.bar}>
          <p className={styles.total}><span>Total{total && pack ? ` for ${pack.days} day${pack.days === 1 ? "" : "s"}` : ""}</span><strong aria-live="polite">{totalText}</strong></p>
          <div className={styles.buttons}>
            {step > 0 && <button type="button" className={styles.back} disabled={busy} onClick={() => go(step - 1)} aria-label="Back"><ArrowLeftIcon aria-hidden="true" /></button>}
            <button type="submit" className={styles.primary} disabled={busy || !options}>
              {busy ? <><Loader2Icon className={styles.spin} aria-hidden="true" />{(pictures.wide || pictures.phone) && progress < 100 ? `Sending ${progress}%` : "Sending…"}</> : step < STEPS.length - 1 ? "Continue" : "Send for approval"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
