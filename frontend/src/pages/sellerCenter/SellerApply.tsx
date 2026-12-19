/**
 * The seller onboarding wizard (/sell/apply, inside layout/SellerOnboardingLayout.tsx). Seller onboarding redesign.
 * Module: seller onboarding. Replaces the five-step form of Seller Center Phase B.
 *
 * Seven steps: 1 account, 2 business information, 3 address and contact, 4 product categories, 5 verification,
 * 6 agreements, 7 review and submit (steps in ./onboarding/steps.tsx and ./onboarding/finalSteps.tsx).
 * - Signed out: sign in or create a GreenFarm account right here (CustomerAuthForm); shopping and selling share it.
 * - No application yet: a short "before you start" screen; starting creates the draft on the server.
 * - Each "Continue" checks the step in the browser, then saves it with every rule applied
 *   (PUT /api/vendors/application/sections/:section, complete: true) and moves on. "Previous", the step list and
 *   "Save and exit" save what is there without the rules (complete: false). Drafts are kept for 60 days.
 * - The step is in the address (?step=3), so Back/Forward and reloads keep the place; a step that can't be opened
 *   yet (past the first unfinished one, or outside the sections GreenFarm asked to change) falls back to the right one.
 * - Changes requested: GreenFarm's message and sections at the top; only those sections and the review open, and
 *   submitting resubmits.
 * - Submitting asks for confirmation, then goes to /sell/status, which shows the confirmation. Any other status
 *   (submitted, in review, decided, or an earlier application that blocks a new one) goes to /sell/status too.
 * State (Wizard): the application view from the server, the form values and the last saved values (for "unsaved
 * changes"), field errors, page error and busy. Hooks: useCustomerAuth, useResource (application, agreements,
 * categories), useSearchParams, useNavigate.
 * Accessibility: the step list is a nav with aria-current; on each step change the heading takes focus; invalid
 * fields are marked and the first one is focused; progress and errors are announced.
 * Security: the server finds the application by the session, re-validates every step, and decides what may be
 * edited and submitted; nothing here grants seller access.
 */
import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, CircleAlertIcon, ClockIcon, LockIcon, SaveIcon, SendIcon } from "lucide-react";
import CustomerAuthForm from "../../components/auth/CustomerAuthForm";
import Loading from "../../components/card/Loading";
import toast, { errorMessage } from "../../components/toast/toast";
import { useCustomerAuth } from "../../context/CustomerAuthContext";
import { useResource } from "../../hooks/useResource";
import type { AuthUser } from "../../frontApisRoute/auth";
import { categoriesApi } from "../../frontApisRoute/categories";
import { ApiError } from "../../frontApisRoute/client";
import { sellerApplicationApi, type ApplicationResponse, type SellerApplication } from "../../frontApisRoute/sellerApplication";
import { REVIEW_STEP, sectionLabels, sections, stepAllowed, stepOf, steps, type FieldErrors, type Section } from "../../utils/sellerApplicationForm";
import { AccountStep, BusinessStep, CategoriesStep, LocationStep } from "./onboarding/steps";
import { AgreementsStep, ReviewStep, VerificationStep } from "./onboarding/finalSteps";
import { errorsOf, payloadOf, sectionChanged, valuesFrom, type WizardValues } from "./onboarding/values";

const stepText: Record<number, string> = {
  1: "You apply with your GreenFarm account. Tell us who to contact about this application.",
  2: "This is how shoppers will know your business. You can add the logo and cover image now or later.",
  3: "GreenFarm riders collect orders from you, so we need to know where to find and reach you.",
  4: "Choose what you'll sell. Shoppers find your shop under these categories.",
  5: "GreenFarm confirms who runs each business before it can sell. This keeps the marketplace safe for everyone.",
  6: "Read each agreement and accept it. They explain how selling on GreenFarm works.",
  7: "Check your details before you submit. You can go back and change anything first.",
};
const longDate = (value: string) => new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
const editableStatus = (status: string) => status === "draft" || status === "changes_requested";

export default function SellerApply() {
  const { user, loading, error: sessionError, retrySession } = useCustomerAuth();
  const resource = useResource(user ? `seller-application:${user._id}` : null, sellerApplicationApi.get);

  if (loading) return <Loading label="Checking your account" />;
  if (sessionError) return <Problem message={sessionError} onRetry={retrySession} />;
  if (!user) return <SignedOut />;
  if (!resource.data) return resource.error ? <Problem message={resource.error} onRetry={resource.reload} /> : <Loading label="Loading your application" />;

  const { application, canStart } = resource.data;
  if (!application) {
    if (!canStart) return <Navigate to="/sell/status" replace />;
    return <StartScreen user={user} data={resource.data} onStarted={(started) => resource.update((data) => ({ ...data, application: started, legacy: null }))} />;
  }
  if (!editableStatus(application.status)) return <Navigate to="/sell/status" replace />;
  return <Wizard key={application.id} user={user} initial={application} />;
}

function Problem({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="ob-narrow">
      <div className="sc-form-card" role="alert">
        <p>{message}</p>
        <button type="button" className="sc-button sc-button-ghost" onClick={onRetry}>Try again</button>
      </div>
    </div>
  );
}

/** The step list: done, current, and the steps that can't be opened yet. Phones get a compact bar instead. */
function StepList({ current, application, onOpen }: { current: number; application: SellerApplication | null; onOpen: (step: number) => void }) {
  const done = (section: Section | "review") => section !== "review" && Boolean(application?.sections[section].complete);
  return (
    <nav className="ob-steps" aria-label="Application steps">
      <div className="ob-steps-compact" aria-hidden="true">
        <p>Step {current} of {REVIEW_STEP}<strong>{steps[current - 1]!.title}</strong></p>
        <span className="ob-steps-bar"><span style={{ width: `${(current / REVIEW_STEP) * 100}%` }} /></span>
      </div>
      <ol>
        {steps.map((item) => {
          const open = application ? stepAllowed(item.id, application) : item.id === 1;
          const state = item.id === current ? "is-current" : done(item.section) ? "is-done" : "";
          const flagged = application?.status === "changes_requested" && item.section !== "review" && application.editableSections.includes(item.section);
          const content = (
            <>
              <span className="ob-step-dot" aria-hidden="true">{state === "is-done" ? <CheckIcon /> : open || item.id === current ? item.id : <LockIcon />}</span>
              <span className="ob-step-text">
                <strong>{item.title}</strong>
                <small>{flagged ? "Changes requested" : item.hint}</small>
                {state === "is-done" && <span className="sc-visually-hidden"> (complete)</span>}
                {!open && item.id !== current && <span className="sc-visually-hidden"> (not available yet)</span>}
              </span>
            </>
          );
          return (
            <li key={item.id} className={`${state}${flagged ? " is-flagged" : ""}`}>
              {item.id === current || !open ? (
                <span className="ob-step" aria-current={item.id === current ? "step" : undefined}>{content}</span>
              ) : (
                <button type="button" className="ob-step" onClick={() => onOpen(item.id)}>{content}</button>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Signed out: the steps, and the store's own sign-in or sign-up form. */
function SignedOut() {
  return (
    <div className="ob-page">
      <StepList current={1} application={null} onOpen={() => undefined} />
      <div className="ob-panel">
        <section className="sc-form-card" aria-labelledby="ob-signin-title">
          <p className="sc-kicker">Step 1 of {REVIEW_STEP}</p>
          <h1 id="ob-signin-title" className="sc-step-title">Sign in to apply</h1>
          <p className="sc-step-text">
            Use the GreenFarm account you shop with, or create one for your business. The same account runs your shop once
            you're approved.
          </p>
          <div className="sc-auth-inline"><CustomerAuthForm heading="h2" /></div>
        </section>
      </div>
    </div>
  );
}

/** Before the first step: what the applicant needs, and the start button that creates the draft. */
function StartScreen({ user, data, onStarted }: { user: AuthUser; data: ApplicationResponse; onStarted: (application: SellerApplication) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function start() {
    setBusy(true);
    setError("");
    try { onStarted((await sellerApplicationApi.save("account", { fullName: user.fullName, phone: "" }, false, 1)).application); }
    catch (failure) { setError(errorMessage(failure, "We couldn't start your application. Please try again.")); setBusy(false); }
  }
  return (
    <div className="ob-narrow">
      <section className="sc-form-card ob-start" aria-labelledby="ob-start-title">
        <p className="sc-kicker">Become a GreenFarm seller</p>
        <h1 id="ob-start-title" className="ob-title">Before you start</h1>
        {data.legacy?.status === "rejected" && (
          <div className="sc-notice sc-notice-warning" role="status">
            <CircleAlertIcon aria-hidden="true" />
            <div>
              <p><strong>Your earlier application for {data.legacy.name} wasn't approved.</strong> Start a new one: the details you
                gave before are filled in, and your shop keeps its address.</p>
              {data.legacy.reviewReason && <p>Note from GreenFarm: {data.legacy.reviewReason}</p>}
            </div>
          </div>
        )}
        <p className="sc-step-text">The application has seven short steps and takes about 15 minutes. Your progress is saved at every step, so you can stop and come back.</p>
        <h2 className="ob-subheading">Have these ready</h2>
        <ul className="ob-checklist">
          <li><CheckIcon aria-hidden="true" /> Your business name, a short description and how it's registered</li>
          <li><CheckIcon aria-hidden="true" /> The business address, phone, WhatsApp number and email</li>
          <li><CheckIcon aria-hidden="true" /> The owner's ID (Ghana Card, passport, driver's licence or voter ID), as a photo or scan</li>
          <li><CheckIcon aria-hidden="true" /> Your business registration certificate, if the business is a registered company, partnership or cooperative</li>
          <li><CheckIcon aria-hidden="true" /> Optional: your logo and a cover image (1600 × 600 works best)</li>
        </ul>
        {error && <p className="sc-alert" role="alert">{error}</p>}
        <div className="sc-actions">
          <button type="button" className="sc-button sc-button-primary" onClick={start} disabled={busy}>
            {busy ? "Starting…" : "Start application"} <ArrowRightIcon aria-hidden="true" />
          </button>
          <Link className="sc-button sc-button-ghost" to="/sell">How selling works</Link>
        </div>
      </section>
    </div>
  );
}

/** The editable application: the step list, the current step and its controls. */
function Wizard({ user, initial }: { user: AuthUser; initial: SellerApplication }) {
  const navigate = useNavigate();
  const { logout } = useCustomerAuth();
  const [params, setParams] = useSearchParams();
  const [application, setApplication] = useState(initial);
  const [values, setValues] = useState<WizardValues>(() => valuesFrom(initial));
  const [saved, setSaved] = useState<WizardValues>(() => valuesFrom(initial));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [slugError, setSlugError] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState<"" | "continue" | "move" | "exit" | "submit">("");
  const [confirming, setConfirming] = useState(false);
  const agreements = useResource("seller-agreements", sellerApplicationApi.agreements);
  const categories = useResource("seller-application:categories", () => categoriesApi.list());
  const categoryList = categories.data?.categories.filter((item) => item.isActive).map(({ slug, name }) => ({ slug, name })) ?? null;
  const headingRef = useRef<HTMLHeadingElement>(null);

  const editable = application.editableSections;
  const firstStep = application.status === "changes_requested"
    ? Math.min(...sections.filter((section) => editable.includes(section)).map(stepOf), REVIEW_STEP)
    : Math.max(1, Math.min(application.step, application.nextStep));
  const requested = Number(params.get("step"));
  const step = Number.isInteger(requested) && requested >= 1 && stepAllowed(requested, application) ? requested : firstStep;
  const section: Section | null = step < REVIEW_STEP ? sections[step - 1]! : null;
  const canEdit = section !== null && editable.includes(section);

  // A new step: back to the top, and its heading is announced.
  const shownStep = useRef(step);
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    window.scrollTo({ top: 0 });
    headingRef.current?.focus();
  }, [step]);

  function show(next: number) {
    setErrors({});
    setSlugError("");
    setFormError("");
    setParams({ step: String(next) });
  }
  /** Applies an answer from the server (uploads, email confirmation) without touching unsaved typing. */
  function received(next: SellerApplication) {
    setApplication(next);
    setErrors((current) => {
      const rest = { ...current };
      for (const document of next.verification.documents) delete rest[document.kind];
      if (next.account.emailVerified) delete rest.email;
      return rest;
    });
  }
  function update<K extends keyof WizardValues>(key: K, patch: Partial<WizardValues[K]> | WizardValues[K]) {
    setValues((current) => ({ ...current, [key]: Array.isArray(patch) ? patch : { ...(current[key] as object), ...patch } }));
    setErrors((current) => {
      const rest = { ...current };
      if (!Array.isArray(patch)) for (const field of Object.keys(patch)) delete rest[field];
      else delete rest.agreements;
      return rest;
    });
    if (key === "business") setSlugError("");
  }

  /** Saves the current section without the completeness rules (only when it changed). */
  async function saveDraft(atStep: number) {
    if (!section || !canEdit) return;
    if (!sectionChanged(section, values, saved) && application.step === atStep) return;
    const { application: next } = await sellerApplicationApi.save(section, payloadOf(section, values), false, atStep);
    setApplication(next);
    setSaved((current) => ({ ...current, [section]: values[section] }));
  }

  /** Previous, or a step in the list: keep what was typed, then open that step. */
  async function move(target: number) {
    if (busy) return;
    setBusy("move");
    try { await saveDraft(target); show(target); }
    catch (failure) { setFormError(errorMessage(failure, "We couldn't save this step. Check the highlighted details and try again.")); }
    finally { setBusy(""); }
  }

  const following = (from: number) => application.status === "changes_requested"
    ? Math.min(...sections.filter((item) => editable.includes(item) && stepOf(item) > from).map(stepOf), REVIEW_STEP)
    : from + 1;
  const preceding = (from: number) => {
    const before = application.status === "changes_requested"
      ? sections.filter((item) => editable.includes(item) && stepOf(item) < from).map(stepOf)
      : from > 1 ? [from - 1] : [];
    return before.length ? Math.max(...before) : null;
  };

  async function next() {
    if (busy || !section) return;
    const found = errorsOf(section, values, application, agreements.data?.agreements.map((item) => item.key) ?? values.agreements);
    if (Object.keys(found).length) {
      setErrors(found);
      window.requestAnimationFrame(() => (document.querySelector('.ob-panel [aria-invalid="true"]') as HTMLElement | null)?.focus());
      return;
    }
    setBusy("continue");
    setFormError("");
    const target = following(step);
    try {
      const { application: stored } = await sellerApplicationApi.save(section, payloadOf(section, values), true, target);
      setApplication(stored);
      setSaved((current) => ({ ...current, [section]: values[section] }));
      show(target);
    } catch (failure) {
      const message = errorMessage(failure, "We couldn't save this step. Please try again.");
      if (section === "business" && failure instanceof ApiError && failure.status === 409 && /shop address/i.test(message)) {
        setSlugError(message);
        window.requestAnimationFrame(() => document.getElementById("ob-slug")?.focus());
      } else setFormError(message);
    } finally { setBusy(""); }
  }

  async function saveAndExit() {
    if (busy) return;
    setBusy("exit");
    try {
      await saveDraft(step);
      toast.success("Your application is saved", { description: "Come back any time to finish it." });
      navigate("/sell/status");
    } catch (failure) {
      setFormError(errorMessage(failure, "We couldn't save your progress. Please try again."));
      setBusy("");
    }
  }

  async function submit() {
    setBusy("submit");
    setFormError("");
    try {
      await sellerApplicationApi.submit();
      navigate("/sell/status", { replace: true, state: { submitted: true } });
    } catch (failure) {
      setConfirming(false);
      setFormError(errorMessage(failure, "Your application could not be submitted. Please try again."));
      // Show what the server says still needs attention.
      try { const fresh = (await sellerApplicationApi.get()).application; if (fresh) setApplication(fresh); } catch { /* the message above is enough */ }
      setBusy("");
    }
  }

  const resubmitting = application.status === "changes_requested";
  const ready = sections.every((item) => application.sections[item].complete);
  const previous = preceding(step);
  const unsaved = section !== null && canEdit && sectionChanged(section, values, saved);

  let content;
  if (section === "account") {
    content = <AccountStep values={values.account} errors={errors} update={(patch) => update("account", patch)} application={application}
      onApplication={received} user={user} onSignOut={() => void logout()} />;
  } else if (section === "business") {
    content = <BusinessStep values={values.business} errors={errors} update={(patch) => update("business", patch)} application={application}
      onApplication={received} slugError={slugError} />;
  } else if (section === "location") {
    content = <LocationStep values={values.location} errors={errors} update={(patch) => update("location", patch)} application={application} onApplication={received} />;
  } else if (section === "categories") {
    content = <CategoriesStep values={values.categories} errors={errors} update={(patch) => update("categories", patch)} application={application}
      onApplication={received} categories={categoryList} loadError={categories.error} onRetry={categories.reload} />;
  } else if (section === "verification") {
    content = <VerificationStep values={values.verification} errors={errors} update={(patch) => update("verification", patch)}
      application={application} onApplication={received} business={values.business} />;
  } else if (section === "agreements") {
    content = <AgreementsStep accepted={values.agreements} onChange={(accepted) => update("agreements", accepted)} agreements={agreements.data?.agreements ?? null}
      loadError={agreements.error} onRetry={agreements.reload} error={errors.agreements} />;
  } else {
    content = <ReviewStep values={saved} application={application} agreements={agreements.data?.agreements ?? null} onEdit={(target) => void move(target)}
      categoryName={(slug) => categoryList?.find((item) => item.slug === slug)?.name ?? application.categories.names[slug] ?? slug} />;
  }

  return (
    <div className="ob-page">
      <StepList current={step} application={application} onOpen={(target) => void move(target)} />
      <div className="ob-panel">
        {resubmitting && application.changeRequest && (
          <div className="sc-notice sc-notice-warning" role="status">
            <CircleAlertIcon aria-hidden="true" />
            <div>
              <p><strong>GreenFarm asked you to update: {application.changeRequest.sections.map((item) => sectionLabels[item]).join(", ")}.</strong></p>
              <p className="ob-quote">{application.changeRequest.message}</p>
              <p>Change what's needed, then resubmit from the review step. Other sections stay as they are.</p>
            </div>
          </div>
        )}
        <section className="sc-form-card" aria-labelledby="ob-step-title">
          <p className="sc-kicker">Step {step} of {REVIEW_STEP}</p>
          <h1 id="ob-step-title" className="sc-step-title" ref={headingRef} tabIndex={-1}>{steps[step - 1]!.title}</h1>
          <p className="sc-step-text">{stepText[step]}</p>
          {section && !canEdit && <p className="sc-notice sc-notice-quiet">GreenFarm didn't ask for changes to this section.</p>}

          {content}

          {Object.keys(errors).length > 0 && <p className="sc-alert" role="alert">Some details need your attention. Check the highlighted fields.</p>}
          {formError && <p className="sc-alert" role="alert">{formError}</p>}
          {step === REVIEW_STEP && !ready && (
            <p className="sc-alert" role="status">Complete the sections marked above before you submit.</p>
          )}

          <div className="sc-form-actions ob-actions">
            {previous ? (
              <button type="button" className="sc-button sc-button-ghost" onClick={() => void move(previous)} disabled={Boolean(busy)}>
                <ArrowLeftIcon aria-hidden="true" /> Previous
              </button>
            ) : <span />}
            <div className="sc-form-actions-end">
              <button type="button" className="sc-link-button" onClick={saveAndExit} disabled={Boolean(busy)}>
                <SaveIcon aria-hidden="true" /> {busy === "exit" ? "Saving…" : unsaved || step < REVIEW_STEP ? "Save and exit" : "Exit"}
              </button>
              {step < REVIEW_STEP ? (
                <button type="button" className="sc-button sc-button-primary" onClick={next} disabled={Boolean(busy) || !canEdit}>
                  {busy === "continue" ? "Saving…" : "Continue"} <ArrowRightIcon aria-hidden="true" />
                </button>
              ) : (
                <button type="button" className="sc-button sc-button-primary" onClick={() => setConfirming(true)} disabled={Boolean(busy) || !ready}>
                  <SendIcon aria-hidden="true" /> {resubmitting ? "Resubmit application" : "Submit application"}
                </button>
              )}
            </div>
          </div>
          {application.status === "draft" && application.expiresAt && (
            <p className="ob-saved"><ClockIcon aria-hidden="true" /> Your progress is saved until {longDate(application.expiresAt)}.</p>
          )}
        </section>
      </div>
      {confirming && (
        <ConfirmDialog title={resubmitting ? "Resubmit your application?" : "Submit your application?"}
          text={resubmitting
            ? "GreenFarm will review your updated application. You can't change it while it's being reviewed."
            : "GreenFarm's seller team will review it and let you know the decision by email and in your notifications. You can't change it while it's being reviewed."}
          confirm={resubmitting ? "Resubmit" : "Submit"} busy={busy === "submit"} onConfirm={submit} onCancel={() => setConfirming(false)} />
      )}
    </div>
  );
}

/** A modal confirmation (native <dialog>: focus stays inside, Escape cancels). */
function ConfirmDialog({ title, text, confirm, busy, onConfirm, onCancel }: {
  title: string; text: string; confirm: string; busy: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} className="ob-dialog" aria-labelledby="ob-dialog-title" aria-describedby="ob-dialog-text"
      onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}>
      <h2 id="ob-dialog-title">{title}</h2>
      <p id="ob-dialog-text">{text}</p>
      <div className="ob-dialog-actions">
        <button type="button" className="sc-button sc-button-ghost" onClick={onCancel} disabled={busy}>Go back</button>
        <button type="button" className="sc-button sc-button-primary" onClick={onConfirm} disabled={busy} aria-busy={busy}>
          {busy ? "Submitting…" : confirm}
        </button>
      </div>
    </dialog>
  );
}
