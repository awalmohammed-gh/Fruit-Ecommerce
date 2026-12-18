/**
 * The guided seller application (/sell/apply, inside layout/SellerCenterLayout.tsx). Seller Center Phase B.
 * Module: seller onboarding. Replaces the single form in pages/SellerApplication.tsx.
 *
 * Five steps with a progress indicator: 1 account, 2 business, 3 location, 4 verification (optional documents),
 * 5 review and submit. Step components live in ./ApplySteps.tsx; the form rules in utils/sellerApplicationForm.ts.
 *
 * - Account: signed-out visitors sign in or create an account right here (the store's own CustomerAuthForm), so
 *   shopping and selling share one GreenFarm account. Seller access later comes from the vendor membership the
 *   server creates on approval, never from this page.
 * - Saving: each Continue checks the step, then saves the draft on the server (PUT /api/vendors/application/draft);
 *   "Save and finish later" does the same without moving on. Coming back resumes at the saved step, with a way to
 *   start over (DELETE …/draft). Drafts are kept for 30 days.
 * - Shop address: suggested from the business name until edited, and checked for availability as it is typed
 *   (GET …/application/slug, debounced), and again on Continue.
 * - Submitting: all steps are checked, the terms must be accepted, the button is disabled while sending (no double
 *   submission), and success goes to the new business's Seller Center page.
 * - An account that has already applied sees its application's status and a link instead of the form.
 * - Seller Center Phase C: the owner of a rejected application gets the form again, filled in from what they sent
 *   (the server creates the draft), with GreenFarm's note at the top; submitting resubmits the same application.
 *
 * State (ApplicationWizard): form values, step, documents, field errors, the shop address answer, terms acceptance,
 * busy (save / later / submit / discard) and page-level errors. Hooks: useCustomerAuth, useResource (draft and
 * store categories), useNavigate. Loading: spinners while the session and draft load; errors offer a retry.
 * Accessibility: on each step change the step heading takes focus; invalid fields are marked and the first one is
 * focused; status messages use role="status" or role="alert". Reusable: no.
 * Security: the server validates everything again and decides who the owner is from the session.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, CircleAlertIcon, ClockIcon, SaveIcon } from "lucide-react";
import CustomerAuthForm from "../../components/auth/CustomerAuthForm";
import Loading from "../../components/card/Loading";
import { errorMessage } from "../../components/toast/toast";
import { useCustomerAuth } from "../../context/CustomerAuthContext";
import { useResource } from "../../hooks/useResource";
import type { AuthUser } from "../../frontApisRoute/auth";
import { categoriesApi } from "../../frontApisRoute/categories";
import { ApiError } from "../../frontApisRoute/client";
import {
  sellerApplicationApi, type ApplicationDocument, type ApplicationDraft, type ExistingApplication,
} from "../../frontApisRoute/sellerApplication";
import { sellerStatusLabel } from "../../frontApisRoute/vendors";
import {
  LAST_STEP, applicationFieldNames, applicationSteps, emptyApplication, firstIncompleteStep, slugFromName, stepErrors, usableSlug,
  type ApplicationData, type ApplicationField, type FieldErrors,
} from "../../utils/sellerApplicationForm";
import { BusinessStep, LocationStep, ReviewStep, VerificationStep, type SlugStatus } from "./ApplySteps";

const stepHeadings: Record<number, { title: string; text: string }> = {
  1: { title: "Your GreenFarm account", text: "You apply with the account you already use on GreenFarm. No second login is needed." },
  2: { title: "Tell us about your business", text: "This is what shoppers will see on your shop page." },
  3: { title: "Where is your business?", text: "GreenFarm riders collect orders from you, so we need to know where to find you." },
  4: { title: "Verify your business", text: "Optional. Documents can help GreenFarm review your application sooner." },
  5: { title: "Review and submit", text: "Check your details. You can go back and change anything before you submit." },
};

const savedDate = (value: string) => new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

/** The step indicator: completed, current and upcoming steps, with a short line for phones. */
function Progress({ step }: { step: number }) {
  return (
    <nav aria-label="Application progress">
      <ol className="sc-progress">
        {applicationSteps.map((item) => {
          const state = item.id < step ? "is-done" : item.id === step ? "is-current" : "";
          return (
            <li key={item.id} className={state} aria-current={item.id === step ? "step" : undefined}>
              <span className="sc-progress-dot" aria-hidden="true">{item.id < step ? <CheckIcon /> : item.id}</span>
              <span className="sc-progress-text">
                <strong>{item.title}</strong>
                <small>{item.hint}</small>
                {item.id < step && <span className="sc-visually-hidden"> (done)</span>}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="sc-progress-compact">Step {step} of {LAST_STEP}: {applicationSteps[step - 1].title}</p>
    </nav>
  );
}

export default function SellerApply() {
  const { user, loading, error: sessionError, retrySession } = useCustomerAuth();
  const application = useResource(user ? `seller-application:${user._id}` : null, sellerApplicationApi.draft);
  const categories = useResource("seller-application:categories", () => categoriesApi.list());
  const categoryNames = (categories.data?.categories ?? []).filter((item) => item.isActive).map((item) => item.name);

  let body;
  if (loading) body = <Loading label="Checking your account" />;
  else if (sessionError) {
    body = (
      <div className="sc-form-card" role="alert">
        <p>{sessionError}</p>
        <button type="button" className="sc-button sc-button-ghost" onClick={retrySession}>Try again</button>
      </div>
    );
  } else if (!user) {
    body = (
      <>
        <Progress step={1} />
        <section className="sc-form-card" aria-labelledby="sa-account-heading">
          <h2 id="sa-account-heading" className="sc-step-title">{stepHeadings[1].title}</h2>
          <p className="sc-step-text">
            Sign in with the account you shop with, or create one for your business. You'll use the same account to
            shop and to run your shop on GreenFarm.
          </p>
          <div className="sc-auth-inline">
            <CustomerAuthForm heading="h2" />
          </div>
        </section>
      </>
    );
  } else if (!application.data) {
    body = application.error ? (
      <div className="sc-form-card" role="alert">
        <p>{application.error}</p>
        <button type="button" className="sc-button sc-button-ghost" onClick={application.reload}>Try again</button>
      </div>
    ) : <Loading label="Loading your application" />;
  } else if (application.data.application && !application.data.application.canResubmit) {
    body = <AlreadyApplied application={application.data.application} />;
  } else {
    body = <ApplicationWizard key={user._id} user={user} initial={application.data.draft} categories={categoryNames}
      rejected={application.data.application} />;
  }
  const resubmitting = Boolean(application.data?.application?.canResubmit);

  return (
    <div className="sc-page sc-apply">
      <header className="sc-apply-head">
        <p className="sc-kicker">Seller Center</p>
        <h1>{resubmitting ? "Update your application" : "Apply to sell on GreenFarm"}</h1>
        <p className="sc-auth-text">
          {resubmitting ? "Change what's needed and send it back. GreenFarm reviews it again." : "It takes about 10 minutes. Your progress is saved as you go."}
        </p>
      </header>
      {body}
    </div>
  );
}

/** For an account that has already applied: where the application stands and where to follow it. */
function AlreadyApplied({ application }: { application: ExistingApplication }) {
  return (
    <section className="sc-form-card" aria-labelledby="sa-applied-heading">
      <h2 id="sa-applied-heading" className="sc-step-title">You've already applied</h2>
      <p className="sc-step-text">
        <strong>{application.name}</strong> is linked to your account. Status: <strong>{sellerStatusLabel[application.status]}</strong>.
      </p>
      <p className="sc-step-text">Each GreenFarm account can apply for one business. Follow your application in Seller Center.</p>
      <div className="sc-actions">
        <Link className="sc-button sc-button-primary" to={`/seller/${application.slug}`}>Open Seller Center <ArrowRightIcon aria-hidden="true" /></Link>
        <Link className="sc-button sc-button-ghost" to="/seller">Your businesses</Link>
      </div>
    </section>
  );
}

/**
 * The form itself, for a signed-in account that hasn't applied yet, or whose application was rejected (rejected:
 * that application, with GreenFarm's note; submitting then resubmits it). Starts from the saved draft, if any.
 */
function ApplicationWizard({ user, initial, categories, rejected }: {
  user: AuthUser; initial: ApplicationDraft | null; categories: string[]; rejected: ExistingApplication | null;
}) {
  const navigate = useNavigate();
  const { logout } = useCustomerAuth();
  const [data, setData] = useState<ApplicationData>(() => ({ ...emptyApplication(), ...initial?.data }));
  const [step, setStep] = useState(() => (initial ? Math.min(Math.max(initial.step, 2), LAST_STEP) : 1));
  const [documents, setDocuments] = useState<ApplicationDocument[]>(initial?.documents ?? []);
  const [slugEdited, setSlugEdited] = useState(Boolean(initial?.data.slug));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [accepted, setAccepted] = useState(false);
  const [termsError, setTermsError] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "later" | "submit" | "discard">("");
  const [formError, setFormError] = useState("");
  const [savedAt, setSavedAt] = useState<string | null>(initial?.updatedAt ?? null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [resumed, setResumed] = useState(Boolean(initial) && !rejected);
  const [slugAnswer, setSlugAnswer] = useState<{ slug: string; available: boolean; message?: string } | null>(null);
  const [slugFailed, setSlugFailed] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const slug = data.slug.trim().toLowerCase();

  // Ask whether the shop address is free once typing pauses.
  useEffect(() => {
    if (!usableSlug(slug)) return;
    let active = true;
    const timer = window.setTimeout(() => {
      sellerApplicationApi.checkSlug(slug).then(
        (answer) => { if (active) setSlugAnswer(answer); },
        () => { if (active) setSlugFailed(slug); },
      );
    }, 450);
    return () => { active = false; window.clearTimeout(timer); };
  }, [slug]);

  // A new step: back to the top, and its heading is announced.
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    window.scrollTo({ top: 0 });
    headingRef.current?.focus();
  }, [step]);

  const slugStatus: SlugStatus = !usableSlug(slug) ? { state: "idle" }
    : slugAnswer?.slug === slug ? (slugAnswer.available ? { state: "available" } : { state: "unavailable", message: slugAnswer.message })
    : slugFailed === slug ? { state: "error", message: "We couldn't check this address right now. We'll check it again when you submit." }
    : { state: "checking" };

  function change(field: ApplicationField, value: string) {
    setData((current) => ({
      ...current, [field]: value,
      ...(field === "businessName" && !slugEdited ? { slug: slugFromName(value) } : {}),
    }));
    setErrors((current) => ({ ...current, [field]: undefined, ...(field === "businessName" && !slugEdited ? { slug: undefined } : {}) }));
    setSavedNotice(false);
  }
  function changeSlug(value: string) {
    setSlugEdited(value !== "");
    change("slug", value.toLowerCase().replace(/\s+/g, "-"));
  }

  function show(next: number) {
    setStep(next);
    setErrors({});
    setFormError("");
    setSavedNotice(false);
  }
  function focusFirst(found: FieldErrors) {
    const first = applicationFieldNames.find((name) => found[name]);
    if (first) window.requestAnimationFrame(() => document.getElementById(`sa-${first}`)?.focus());
  }

  async function saveDraft(atStep: number) {
    const { draft } = await sellerApplicationApi.saveDraft(atStep, data);
    setSavedAt(draft.updatedAt ?? new Date().toISOString());
  }

  async function next() {
    if (busy) return;
    setBusy("save");
    setFormError("");
    try {
      const found = stepErrors(step, data);
      if (step === 2 && !found.slug) {
        let answer = slugAnswer?.slug === slug ? slugAnswer : null;
        if (!answer) {
          try { answer = await sellerApplicationApi.checkSlug(slug); setSlugAnswer(answer); }
          catch { /* checked again on submission */ }
        }
        if (answer && !answer.available) found.slug = answer.message ?? "That shop address is taken. Try another.";
      }
      if (Object.keys(found).length) {
        setErrors(found);
        focusFirst(found);
        return;
      }
      if (step > 1) await saveDraft(step + 1);
      show(step + 1);
    } catch (failure) {
      setFormError(errorMessage(failure, "We couldn't save your progress. Check your connection and try again."));
    } finally { setBusy(""); }
  }

  async function saveForLater() {
    if (busy) return;
    setBusy("later");
    setFormError("");
    try { await saveDraft(step); setSavedNotice(true); }
    catch (failure) { setFormError(errorMessage(failure, "We couldn't save your progress. Please try again.")); }
    finally { setBusy(""); }
  }

  async function startOver() {
    if (busy || !window.confirm("Discard your saved application, including any uploaded documents, and start again?")) return;
    setBusy("discard");
    try {
      await sellerApplicationApi.discardDraft();
      setData(emptyApplication());
      setDocuments([]);
      setSlugEdited(false);
      setSavedAt(null);
      setAccepted(false);
      setResumed(false);
      show(2);
    } catch (failure) { setFormError(errorMessage(failure, "We couldn't discard your application. Please try again.")); }
    finally { setBusy(""); }
  }

  async function submit() {
    if (busy) return;
    const incomplete = firstIncompleteStep(data);
    if (incomplete) {
      show(incomplete);
      const found = stepErrors(incomplete, data);
      setErrors(found);
      focusFirst(found);
      return;
    }
    if (!accepted) {
      setTermsError("Read and accept the seller terms to apply");
      document.getElementById("sa-terms")?.focus();
      return;
    }
    setBusy("submit");
    setFormError("");
    try {
      const { vendor } = await sellerApplicationApi.submit(data);
      navigate(`/seller/${vendor.slug}`, { replace: true });
    } catch (failure) {
      const message = errorMessage(failure, "Your application could not be submitted. Please try again.");
      if (failure instanceof ApiError && failure.status === 409 && /shop address|slug/i.test(message)) {
        show(2);
        setErrors({ slug: message });
        focusFirst({ slug: message });
      } else setFormError(message);
      setBusy("");
    }
  }

  const heading = stepHeadings[step];
  return (
    <>
      <Progress step={step} />
      {rejected && (
        <div className="sc-notice sc-notice-warning" role="status">
          <CircleAlertIcon aria-hidden="true" />
          <div>
            <p><strong>GreenFarm couldn't approve {rejected.name} yet.</strong> Your details are filled in below. Update what's
              needed, then resubmit from the last step.</p>
            {rejected.reviewReason && <p>Note from GreenFarm: {rejected.reviewReason}</p>}
          </div>
        </div>
      )}
      {resumed && savedAt && (
        <div className="sc-notice sc-notice-quiet" role="status">
          <ClockIcon aria-hidden="true" />
          <p>Welcome back. You saved this application on {savedDate(savedAt)}; pick up where you left off.</p>
          <button type="button" className="sc-link-button" onClick={startOver} disabled={Boolean(busy)}>
            {busy === "discard" ? "Discarding…" : "Start over"}
          </button>
        </div>
      )}
      <section className="sc-form-card" aria-labelledby="sa-step-heading">
        <h2 id="sa-step-heading" className="sc-step-title" ref={headingRef} tabIndex={-1}>{heading.title}</h2>
        <p className="sc-step-text">{heading.text}</p>

        {step === 1 && (
          <div className="sc-account">
            <span className="sc-account-avatar" aria-hidden="true">{user.fullName.charAt(0).toUpperCase()}</span>
            <div>
              <p className="sc-account-name">{user.fullName}</p>
              <p className="sc-account-email">{user.email}</p>
            </div>
            <button type="button" className="sc-link-button" onClick={() => void logout()}>Not you? Sign out</button>
          </div>
        )}
        {step === 1 && (
          <p className="sc-hint">
            You can follow your application in Seller Center and your notifications. Your seller access is added to this account once
            you're approved; your shopping, orders and saved addresses stay as they are.
          </p>
        )}
        {step === 2 && <BusinessStep data={data} errors={errors} onChange={change} slugStatus={slugStatus} onSlugChange={changeSlug} categories={categories} />}
        {step === 3 && <LocationStep data={data} errors={errors} onChange={change} />}
        {step === 4 && <VerificationStep documents={documents} onDocuments={setDocuments} />}
        {step === 5 && (
          <ReviewStep data={data} documents={documents} accepted={accepted} termsError={termsError}
            onAccept={(value) => { setAccepted(value); setTermsError(""); }} onEdit={show} />
        )}

        {Object.values(errors).some(Boolean) && (
          <p className="sc-alert" role="alert">Some details need your attention. Check the highlighted fields.</p>
        )}
        {formError && <p className="sc-alert" role="alert">{formError}</p>}
        {savedNotice && (
          <p className="sc-saved" role="status">
            <CheckIcon aria-hidden="true" /> Saved. Come back to this page any time in the next 30 days to finish.
          </p>
        )}

        <div className="sc-form-actions">
          {step > 1 ? (
            <button type="button" className="sc-button sc-button-ghost" onClick={() => show(step - 1)} disabled={busy === "submit"}>
              <ArrowLeftIcon aria-hidden="true" /> Back
            </button>
          ) : <span />}
          <div className="sc-form-actions-end">
            {step > 1 && step < LAST_STEP && (
              <button type="button" className="sc-link-button" onClick={saveForLater} disabled={Boolean(busy)}>
                <SaveIcon aria-hidden="true" /> {busy === "later" ? "Saving…" : "Save and finish later"}
              </button>
            )}
            {step < LAST_STEP ? (
              <button type="button" className="sc-button sc-button-primary" onClick={next} disabled={Boolean(busy)}>
                {busy === "save" ? "Saving…" : step === 4 && !documents.length ? "Skip for now" : "Continue"} <ArrowRightIcon aria-hidden="true" />
              </button>
            ) : (
              <button type="button" className="sc-button sc-button-primary" onClick={submit} disabled={Boolean(busy)} aria-busy={busy === "submit"}>
                {busy === "submit" ? (rejected ? "Resubmitting…" : "Submitting…") : rejected ? "Resubmit application" : "Submit application"}
              </button>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
