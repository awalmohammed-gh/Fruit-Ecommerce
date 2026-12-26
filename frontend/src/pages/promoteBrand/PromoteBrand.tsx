/**
 * PromoteBrand (/promote-your-brand/start, 2026-12-22): the page where a business that doesn't sell on GreenFarm asks to
 * advertise. Module: promoteBrand (brand advertising). Public, in its own layout without the store's header and footer
 * (layout/BrandRequestLayout.tsx).
 * The last of three pages: /promote-your-brand shows how it looks, /promote has the plans, and this is the form. The plan
 * is chosen only there and comes in the address (?package=premium, or "unsure": we choose); without one, the plans open.
 * The name and picture tried on the first page come from draft.ts, which also keeps the answers while the plan is changed.
 * Two steps: the pictures or GIFs (or GreenFarm designs them), and the start with the business's details. The plan
 * (ChosenPlan.tsx) and the total are always in view.
 * Sending starts nothing: the Super Admin approves it in Admin → Brand Advertising → Requests, the business gets a private
 * payment link by email (BrandPay.tsx), and once it has paid the advert shows by itself.
 * State: the answers, the step, the pictures, sending, and sent (a thank-you in its place). API: brandsApi.options and
 * brandsApi.enquire; the server works out the price again and refuses the request if it has changed meanwhile.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { ArrowLeftIcon, CheckIcon, CircleCheckIcon, Loader2Icon } from "lucide-react";
import { errorMessage } from "../../components/toast/toast";
import { ApiError } from "../../frontApisRoute/client";
import { brandsApi, type BrandOptions } from "../../frontApisRoute/brands";
import { useUploadRule } from "../../hooks/useUploadRule";
import { cedis, endOf, priceOf, startOf } from "../../utils/brandTimes";
import { firstAnswers, packageOf, PLANS, problemsOf, STEPS, webAddress, type Answers, type Key, type Pictures, type Problems } from "./form";
import ChosenPlan from "./ChosenPlan";
import { clearDraft, readDraft, saveDraft } from "./draft";
import { DetailsStep, PictureStep } from "./Steps";
import styles from "./PromoteBrand.module.css";

const TITLES = ["Your picture", "When it starts, and who you are"];

export default function PromoteBrand() {
  const [options, setOptions] = useState<BrandOptions | null>(null);
  const [address] = useSearchParams();
  const [form, setForm] = useState<Answers>(() => firstAnswers(address.get("package"), readDraft().name, readDraft().answers));
  const [step, setStep] = useState(0);
  const [pictures, setPictures] = useState<Pictures>(() => ({ wide: readDraft().picture, phone: readDraft().phone ?? null }));
  useEffect(() => { saveDraft({ name: form.company, picture: pictures.wide, phone: pictures.phone, answers: form }); }, [form, pictures]);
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
  // The plan in the address was taken off sale: nothing can be sent for it.
  const gone = !!options && !pack && form.package !== "unsure";
  const total = pack && priceOf(pack.price, design, options!.designFee);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending.current || !options || gone) return;
    // Every step up to this one again: the plans may have changed since.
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
      clearDraft();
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

  if (!form.package) return <Navigate to={PLANS} replace />;
  if (sent) return (
    <section className={`${styles.sent} ${styles.thanks}`}>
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
        <h1>Send us your advert</h1>
        <p>We check it first. You pay only when we have approved it, and then it shows by itself. <Link to="/promote-your-brand">See how it will look</Link></p>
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
          {gone && <p role="alert" className={styles.alert}>The plan you chose isn't on sale any more. <Link to={PLANS}>Choose another plan</Link></p>}
          {step === 0 && <PictureStep {...shared} pictures={pictures} onPictures={changePictures} />}
          {step === 1 && <DetailsStep {...shared} />}
          {error && <p role="alert" className={styles.alert}>{error}</p>}
        </section>

        {options && !gone && <ChosenPlan plan={pack} designed={design} designFee={options.designFee} start={start} end={end} />}

        {/* The total and the way on: under the plan on wide screens, at the bottom of the screen on phones. */}
        <div className={styles.bar}>
          <p className={styles.total}><span>Total{total && pack ? ` for ${pack.days} day${pack.days === 1 ? "" : "s"}` : ""}</span><strong aria-live="polite">{totalText}</strong></p>
          <div className={styles.buttons}>
            {step > 0 && <button type="button" className={styles.back} disabled={busy} onClick={() => go(step - 1)} aria-label="Back"><ArrowLeftIcon aria-hidden="true" /></button>}
            <button type="submit" className={styles.primary} disabled={busy || !options || gone}>
              {busy ? <><Loader2Icon className={styles.spin} aria-hidden="true" />{(pictures.wide || pictures.phone) && progress < 100 ? `Sending ${progress}%` : "Sending…"}</> : step < STEPS.length - 1 ? "Continue" : "Send for approval"}
            </button>
          </div>
          <p className={styles.note}>Marked Advertisement. Never renewed or charged by itself.</p>
        </div>
      </form>
    </div>
  );
}
