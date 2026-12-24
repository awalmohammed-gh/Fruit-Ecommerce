/**
 * Seller application status (/sell/status, inside layout/SellerCenterLayout.tsx and CustomerRoute).
 * Seller onboarding redesign. Module: seller onboarding.
 *
 * Shows the signed-in account's application (GET /api/vendors/application) and what happens next:
 *   - draft: where the applicant stopped, until when it's kept, "Continue", and "Discard" (with confirmation)
 *   - pending / under_review: the confirmation message, the business name, reference and submission date, a progress
 *     tracker and what happens next
 *   - changes_requested: the sections GreenFarm flagged, its message, and "Update application"
 *   - rejected: GreenFarm's reason and how to contact the seller team
 *   - approved: the welcome message and "Access Seller Dashboard" (/seller/:slug/overview)
 *   - an application made before the redesign (legacy, on the vendor record): its status and note
 *   - none: a link to start one
 * plus the history (submitted, review started, changes requested, decisions) with dates, and seller support.
 * Props: none. Hooks: useCustomerAuth, useResource, useLocation (state.submitted after submitting), useNavigate,
 * useSellerSupport. States: loading, error with retry, and "Check again".
 * Reusable: no. Security: display only; the server returns only this account's application and never names the
 * GreenFarm operator who acted.
 */
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  ArrowRightIcon, BadgeCheckIcon, CircleAlertIcon, ClipboardListIcon, ClockIcon, MailIcon, PauseCircleIcon, PencilIcon, PhoneIcon,
  RefreshCwIcon, type LucideIcon,
} from "lucide-react";
import Loading from "../../components/card/Loading";
import { errorMessage } from "../../components/toast/toast";
import { useCustomerAuth } from "../../context/CustomerAuthContext";
import { useResource } from "../../hooks/useResource";
import { useSellerSupport } from "../../hooks/useSellerSupport";
import { sellerApplicationApi, type LegacyApplication, type SellerApplication } from "../../frontApisRoute/sellerApplication";
import { sellerStatusLabel } from "../../frontApisRoute/vendors";
import { REVIEW_STEP, SUBMITTED_MESSAGE, applicationStatusLabels, sectionLabels, steps } from "../../utils/sellerApplicationForm";
import "./onboarding.css";
import ConfirmDialog from "../../components/common/ConfirmDialog";

const eventLabels: Record<string, string> = {
  submitted: "Application submitted",
  resubmitted: "Updated application submitted",
  "review-started": "Review started",
  "changes-requested": "Changes requested",
  approved: "Approved",
  rejected: "Not approved",
  reopened: "Reopened for review",
};
const longDate = (value: string) => new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
const dateTime = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export default function SellerStatus() {
  const { user } = useCustomerAuth();
  const status = useResource(user ? `seller-application-status:${user._id}` : null, sellerApplicationApi.get, user?._id ?? null);
  const data = status.data;

  let body;
  if (!data) {
    body = status.error ? (
      <div className="sc-form-card" role="alert">
        <p>{status.error}</p>
        <button type="button" className="sc-button sc-button-ghost" onClick={status.reload}>Try again</button>
      </div>
    ) : <Loading label="Loading your application" />;
  } else if (data.application?.status === "draft") {
    body = <Draft application={data.application} onDiscarded={() => status.update(() => ({ application: null, legacy: null, canStart: true }))} />;
  } else if (data.application) {
    body = <Submitted application={data.application} checking={status.loading} onCheck={status.reload} />;
  } else if (data.legacy) {
    body = <Legacy application={data.legacy} canStart={data.canStart} checking={status.loading} onCheck={status.reload} />;
  } else {
    body = (
      <section className="sc-form-card sc-status" aria-labelledby="sc-status-title">
        <span className="sc-status-icon"><ClipboardListIcon aria-hidden="true" /></span>
        <h2 id="sc-status-title" className="sc-step-title">You haven't applied to sell yet</h2>
        <p className="sc-step-text">Apply with your business details. It takes about 15 minutes, and you can save and finish later.</p>
        <div className="sc-actions">
          <Link className="sc-button sc-button-primary" to="/sell/apply">Start your application <ArrowRightIcon aria-hidden="true" /></Link>
          <Link className="sc-button sc-button-ghost" to="/sell">How selling works</Link>
        </div>
      </section>
    );
  }

  const name = data?.application?.business.name || data?.legacy?.name;
  return (
    <div className="sc-page sc-apply">
      <header className="sc-apply-head">
        <p className="sc-kicker">Seller Center</p>
        <h1>Application status</h1>
        {name && <p className="sc-auth-text">{name}</p>}
      </header>
      {body}
      {data && (data.application || data.legacy) && <Support />}
    </div>
  );
}

/** An unfinished application: continue it, or discard it. */
function Draft({ application, onDiscarded }: { application: SellerApplication; onDiscarded: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Discarding asks first in Seller Center's own ConfirmDialog look (Phase 15, instead of the browser's box).
  const [confirming, setConfirming] = useState(false);
  const at = Math.max(1, Math.min(application.step, application.nextStep));
  async function discard() {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await sellerApplicationApi.discard(); onDiscarded(); }
    catch (failure) { setError(errorMessage(failure, "We couldn't discard your application. Please try again.")); setBusy(false); setConfirming(false); }
  }
  return (
    <section className="sc-form-card sc-status" aria-labelledby="sc-status-title">
      <div className="sc-status-head">
        <span className="sc-status-icon"><ClipboardListIcon aria-hidden="true" /></span>
        <span className="sc-status-badge">Draft</span>
      </div>
      <h2 id="sc-status-title" className="sc-step-title">Your application isn't finished yet</h2>
      <p className="sc-step-text">
        You're at step {at} of {REVIEW_STEP} ({steps[at - 1]?.title}){application.updatedAt ? `, last saved on ${longDate(application.updatedAt)}` : ""}.
        {application.expiresAt && ` It's kept until ${longDate(application.expiresAt)}.`}
      </p>
      {error && <p className="sc-alert" role="alert">{error}</p>}
      <div className="sc-actions">
        <Link className="sc-button sc-button-primary" to={`/sell/apply?step=${at}`}>Continue your application <ArrowRightIcon aria-hidden="true" /></Link>
        <button type="button" className="sc-button sc-button-ghost" onClick={() => setConfirming(true)} disabled={busy}>{busy ? "Discarding…" : "Discard application"}</button>
      </div>
      <ConfirmDialog look="sellerCenter" open={confirming} title="Discard your application?"
        message="Your answers, uploaded pictures and documents are deleted. This can't be undone."
        confirmLabel="Discard application" cancelLabel="Keep it" busyLabel="Discarding…" busy={busy}
        onConfirm={() => { void discard(); }} onClose={() => setConfirming(false)} />
    </section>
  );
}

const tones: Record<string, { icon: LucideIcon; tone: string }> = {
  pending: { icon: ClockIcon, tone: "is-pending" },
  under_review: { icon: ClockIcon, tone: "is-pending" },
  changes_requested: { icon: PencilIcon, tone: "is-suspended" },
  approved: { icon: BadgeCheckIcon, tone: "is-approved" },
  rejected: { icon: CircleAlertIcon, tone: "is-rejected" },
};

/** Where a submitted application is: Submitted → Review → Decision → Selling. */
function Tracker({ status }: { status: SellerApplication["status"] }) {
  const review = status === "pending" ? "Waiting for review" : "Under review";
  const items: { label: string; state: "" | "is-done" | "is-current" | "is-stopped" }[] =
    status === "approved" ? [{ label: "Submitted", state: "is-done" }, { label: "Reviewed", state: "is-done" }, { label: "Approved", state: "is-done" }, { label: "Start selling", state: "is-current" }]
    : status === "rejected" ? [{ label: "Submitted", state: "is-done" }, { label: "Reviewed", state: "is-done" }, { label: "Not approved", state: "is-stopped" }, { label: "Start selling", state: "" }]
    : status === "changes_requested" ? [{ label: "Submitted", state: "is-done" }, { label: "Reviewed", state: "is-done" }, { label: "Changes requested", state: "is-current" }, { label: "Start selling", state: "" }]
    : [{ label: "Submitted", state: "is-done" }, { label: review, state: "is-current" }, { label: "Decision", state: "" }, { label: "Start selling", state: "" }];
  return (
    <ol className="ob-tracker" aria-label="Application progress">
      {items.map((item) => (
        <li key={item.label} className={item.state} aria-current={item.state === "is-current" ? "step" : undefined}>{item.label}</li>
      ))}
    </ol>
  );
}

/** A submitted application: confirmation, progress, what to do next, and the history. */
function Submitted({ application, checking, onCheck }: { application: SellerApplication; checking: boolean; onCheck: () => void }) {
  const location = useLocation();
  const justSubmitted = Boolean((location.state as { submitted?: boolean } | null)?.submitted);
  const { icon: Icon, tone } = tones[application.status] ?? tones.pending!;
  const waiting = application.status === "pending" || application.status === "under_review";
  const workspace = application.vendor ? `/seller/${encodeURIComponent(application.vendor.slug)}` : "/seller";
  const check = (
    <button type="button" className="sc-button sc-button-ghost" onClick={onCheck} disabled={checking}>
      <RefreshCwIcon aria-hidden="true" /> {checking ? "Checking…" : "Check again"}
    </button>
  );

  let content;
  if (waiting) {
    content = <>
      <h2 id="sc-status-title" className="sc-step-title">{application.status === "pending" ? "Application submitted" : "Your application is being reviewed"}</h2>
      <p className="ob-thanks" role={justSubmitted ? "status" : undefined}>{SUBMITTED_MESSAGE}</p>
      <ol className="sc-status-next">
        <li>GreenFarm's seller team checks your business details and documents.</li>
        <li>If something needs changing, we'll tell you which sections and why, and you can update them.</li>
        <li>You'll get an email and a notification on GreenFarm with the decision.</li>
      </ol>
      <div className="sc-actions">{check}</div>
    </>;
  } else if (application.status === "changes_requested") {
    content = <>
      <h2 id="sc-status-title" className="sc-step-title">GreenFarm needs a few changes</h2>
      <p className="sc-step-text">Update these sections and resubmit. Everything else stays as it is.</p>
      {application.changeRequest && <>
        <ul className="ob-section-list" aria-label="Sections to update">
          {application.changeRequest.sections.map((section) => <li key={section}>{sectionLabels[section]}</li>)}
        </ul>
        <p className="sc-status-note"><strong>Message from GreenFarm:</strong> <span className="ob-quote">{application.changeRequest.message}</span></p>
      </>}
      <div className="sc-actions">
        <Link className="sc-button sc-button-primary" to="/sell/apply">Update application <ArrowRightIcon aria-hidden="true" /></Link>
      </div>
    </>;
  } else if (application.status === "approved") {
    content = <>
      <h2 id="sc-status-title" className="sc-step-title">Congratulations!</h2>
      <p className="sc-step-text">
        Your GreenFarm seller application for {application.vendor?.name ?? application.business.name} has been successfully reviewed and approved.
        You can now access your seller dashboard, list products, manage inventory, receive customer orders, and grow your business on the
        GreenFarm marketplace.
      </p>
      <p className="sc-step-text"><strong>Welcome to GreenFarm!</strong></p>
      <div className="sc-actions">
        <Link className="sc-button sc-button-primary" to={`${workspace}/overview`}>Access Seller Dashboard <ArrowRightIcon aria-hidden="true" /></Link>
        {application.vendor && <Link className="sc-button sc-button-ghost" to={`${workspace}/products/new`}>Add your first product</Link>}
      </div>
    </>;
  } else {
    content = <>
      <h2 id="sc-status-title" className="sc-step-title">Your application wasn't approved</h2>
      <p className="sc-step-text">GreenFarm reviewed your application and couldn't approve it at this time.</p>
      {application.decision?.reason && <p className="sc-status-note"><strong>Reason:</strong> {application.decision.reason}</p>}
      <p className="sc-step-text">If you have questions or your situation has changed, contact GreenFarm's seller team below. They can reopen your application for review.</p>
    </>;
  }

  return (
    <>
      <section className={`sc-form-card sc-status ${tone}`} aria-labelledby="sc-status-title">
        <div className="sc-status-head">
          <span className="sc-status-icon"><Icon aria-hidden="true" /></span>
          <span className="sc-status-badge">{applicationStatusLabels[application.status]}</span>
        </div>
        <dl className="ob-facts">
          <div><dt>Business</dt><dd>{application.business.name}</dd></div>
          <div><dt>Reference</dt><dd className="sc-mono">{application.reference ?? "—"}</dd></div>
          <div><dt>Submitted</dt><dd>{application.submittedAt ? longDate(application.submittedAt) : "—"}</dd></div>
        </dl>
        <Tracker status={application.status} />
        {content}
      </section>
      {application.history.length > 0 && (
        <section className="sc-form-card" aria-labelledby="sc-history-title">
          <h2 id="sc-history-title" className="sc-step-title sc-status-subtitle">History</h2>
          <ol className="sc-timeline">
            {[...application.history].reverse().map((item, index) => (
              <li key={`${item.action}-${item.at}-${index}`}>
                <span className={`sc-timeline-dot is-${item.action === "changes-requested" ? "suspended" : item.action}`} aria-hidden="true" />
                <div>
                  <p className="sc-timeline-title">{eventLabels[item.action] ?? item.action}</p>
                  <p className="sc-hint"><time dateTime={item.at}>{dateTime(item.at)}</time></p>
                  {item.sections && item.sections.length > 0 && <p className="sc-hint">{item.sections.map((section) => sectionLabels[section]).join(", ")}</p>}
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
      {application.status === "rejected" && <div className="sc-actions">{check}</div>}
    </>
  );
}

const legacyTones: Record<string, { icon: LucideIcon; tone: string }> = {
  pending: { icon: ClockIcon, tone: "is-pending" },
  approved: { icon: BadgeCheckIcon, tone: "is-approved" },
  rejected: { icon: CircleAlertIcon, tone: "is-rejected" },
  suspended: { icon: PauseCircleIcon, tone: "is-suspended" },
};

/** An application made before the redesign, kept on its business record. */
function Legacy({ application, canStart, checking, onCheck }: { application: LegacyApplication; canStart: boolean; checking: boolean; onCheck: () => void }) {
  const { icon: Icon, tone } = legacyTones[application.status]!;
  const workspace = `/seller/${encodeURIComponent(application.slug)}/overview`;
  const text: Record<LegacyApplication["status"], string> = {
    pending: `GreenFarm is checking the details for ${application.name}. You'll get a notification and an email when there's a decision.`,
    approved: `${application.name} is a GreenFarm seller.`,
    rejected: canStart ? "Read GreenFarm's note, then start a new application. Your earlier details are filled in for you." : "Contact the owner of this business about GreenFarm's decision.",
    suspended: "Your listings are hidden and new orders are paused. Your order history stays available in your dashboard.",
  };
  return (
    <section className={`sc-form-card sc-status ${tone}`} aria-labelledby="sc-status-title">
      <div className="sc-status-head">
        <span className="sc-status-icon"><Icon aria-hidden="true" /></span>
        <span className="sc-status-badge">{sellerStatusLabel[application.status]}</span>
      </div>
      <h2 id="sc-status-title" className="sc-step-title">{application.name}</h2>
      <p className="sc-step-text">{text[application.status]}</p>
      {application.submittedAt && <p className="sc-hint">Applied on {longDate(application.submittedAt)}</p>}
      {application.reviewReason && <p className="sc-status-note"><strong>Note from GreenFarm:</strong> {application.reviewReason}</p>}
      <div className="sc-actions">
        {application.status === "pending" && (
          <button type="button" className="sc-button sc-button-ghost" onClick={onCheck} disabled={checking}>
            <RefreshCwIcon aria-hidden="true" /> {checking ? "Checking…" : "Check again"}
          </button>
        )}
        {(application.status === "approved" || application.status === "suspended") && (
          <Link className="sc-button sc-button-primary" to={workspace}>Access Seller Dashboard <ArrowRightIcon aria-hidden="true" /></Link>
        )}
        {application.status === "rejected" && canStart && (
          <Link className="sc-button sc-button-primary" to="/sell/apply">Start a new application <ArrowRightIcon aria-hidden="true" /></Link>
        )}
      </div>
    </section>
  );
}

/** GreenFarm's seller support contacts. */
function Support() {
  const support = useSellerSupport();
  return (
    <section className="sc-form-card" aria-labelledby="sc-support-title">
      <h2 id="sc-support-title" className="sc-step-title sc-status-subtitle">Questions about your application?</h2>
      <div className="sc-actions">
        <a className="sc-button sc-button-ghost" href={support.phoneHref}><PhoneIcon aria-hidden="true" /> {support.phone}</a>
        <a className="sc-button sc-button-ghost" href={`mailto:${support.email}`}><MailIcon aria-hidden="true" /> {support.email}</a>
      </div>
    </section>
  );
}
