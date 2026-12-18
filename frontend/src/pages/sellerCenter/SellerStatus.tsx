/**
 * Seller application status (/sell/status, inside layout/SellerCenterLayout.tsx and CustomerRoute). Seller Center
 * Phase D. Module: seller onboarding.
 *
 * Shows the signed-in user's application and what to do next:
 *   - pending: under review, what happens next
 *   - approved: links to the seller dashboard and to adding a first product (a paused shop is mentioned)
 *   - rejected: GreenFarm's note and "Update and resubmit" (/sell/apply) for the owner
 *   - suspended: GreenFarm's note and a link to the dashboard, where order history stays available
 *   - no application: an unfinished draft to continue (with its expiry), or a link to apply
 * plus the application's history (submitted, decisions, resubmissions) with dates.
 *
 * Props: none. Hooks: useCustomerAuth (the account keys the request), useResource (GET
 * /api/vendors/application/status). States: loading spinner, error with retry, and a "Check again" button.
 * Reusable: no. Security: display only; the server returns only this account's application, gives GreenFarm's note
 * and the history to the owner alone, and decides who may resubmit or open the workspace.
 */
import { Link } from "react-router-dom";
import {
  ArrowRightIcon, BadgeCheckIcon, CircleAlertIcon, ClipboardListIcon, ClockIcon, PauseCircleIcon, RefreshCwIcon, type LucideIcon,
} from "lucide-react";
import Loading from "../../components/card/Loading";
import { useCustomerAuth } from "../../context/CustomerAuthContext";
import { useResource } from "../../hooks/useResource";
import { sellerApplicationApi, type ApplicationEvent, type ApplicationStatus } from "../../frontApisRoute/sellerApplication";
import { sellerStatusLabel } from "../../frontApisRoute/vendors";
import { applicationSteps } from "../../utils/sellerApplicationForm";

const eventLabels: Record<ApplicationEvent["event"], string> = {
  submitted: "Application submitted",
  resubmitted: "Application updated and resubmitted",
  reopened: "Reopened for review by GreenFarm",
  approved: "Approved",
  rejected: "Not approved",
  suspended: "Suspended",
  reinstated: "Reinstated",
};
const longDate = (value: string) => new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
const dateTime = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export default function SellerStatus() {
  const { user } = useCustomerAuth();
  const status = useResource(user ? `seller-application-status:${user._id}` : null, sellerApplicationApi.status);

  let body;
  if (!status.data) {
    body = status.error ? (
      <div className="sc-form-card" role="alert">
        <p>{status.error}</p>
        <button type="button" className="sc-button sc-button-ghost" onClick={status.reload}>Try again</button>
      </div>
    ) : <Loading label="Loading your application" />;
  } else if (!status.data.application) {
    body = <NoApplication draft={status.data.draft} />;
  } else {
    body = <ApplicationState application={status.data.application} checking={status.loading} onCheck={status.reload} />;
  }

  return (
    <div className="sc-page sc-apply">
      <header className="sc-apply-head">
        <p className="sc-kicker">Seller Center</p>
        <h1>Application status</h1>
        {status.data?.application && <p className="sc-auth-text">{status.data.application.name}</p>}
      </header>
      {body}
    </div>
  );
}

/** No application yet: continue a saved draft, or start one. */
function NoApplication({ draft }: { draft: ApplicationStatus["draft"] }) {
  return (
    <section className="sc-form-card sc-status" aria-labelledby="sc-status-title">
      <span className="sc-status-icon"><ClipboardListIcon aria-hidden="true" /></span>
      {draft ? (
        <>
          <h2 id="sc-status-title" className="sc-step-title">You have an unfinished application</h2>
          <p className="sc-step-text">
            You stopped at step {draft.step} of {applicationSteps.length} ({applicationSteps[draft.step - 1]?.title ?? "Review"})
            {draft.updatedAt ? ` on ${longDate(draft.updatedAt)}` : ""}. It's saved until {longDate(draft.expiresAt)}.
          </p>
          <div className="sc-actions">
            <Link className="sc-button sc-button-primary" to="/sell/apply">Continue your application <ArrowRightIcon aria-hidden="true" /></Link>
          </div>
        </>
      ) : (
        <>
          <h2 id="sc-status-title" className="sc-step-title">You haven't applied to sell yet</h2>
          <p className="sc-step-text">Apply with your business details. It takes about 10 minutes, and you can save and finish later.</p>
          <div className="sc-actions">
            <Link className="sc-button sc-button-primary" to="/sell/apply">Start your application <ArrowRightIcon aria-hidden="true" /></Link>
            <Link className="sc-button sc-button-ghost" to="/sell">How selling works</Link>
          </div>
        </>
      )}
    </section>
  );
}

const tones: Record<string, { icon: LucideIcon; tone: string }> = {
  pending: { icon: ClockIcon, tone: "is-pending" },
  approved: { icon: BadgeCheckIcon, tone: "is-approved" },
  rejected: { icon: CircleAlertIcon, tone: "is-rejected" },
  suspended: { icon: PauseCircleIcon, tone: "is-suspended" },
};

/** The application's state, what to do next, and its history. */
function ApplicationState({ application, checking, onCheck }: {
  application: NonNullable<ApplicationStatus["application"]>; checking: boolean; onCheck: () => void;
}) {
  const { icon: Icon, tone } = tones[application.status]!;
  const workspace = `/seller/${encodeURIComponent(application.slug)}`;
  const note = application.reviewReason && (
    <p className="sc-status-note"><strong>Note from GreenFarm:</strong> {application.reviewReason}</p>
  );
  let content;
  if (application.status === "pending") {
    content = <>
      <h2 id="sc-status-title" className="sc-step-title">Your application is under review</h2>
      <p className="sc-step-text">
        GreenFarm is checking the details for {application.name}. You'll get a notification on GreenFarm and an email
        when there's a decision.
      </p>
      <ol className="sc-status-next">
        <li>GreenFarm reviews your business details and any documents you added.</li>
        <li>If something needs changing, we'll tell you why, and you can update and resubmit your application.</li>
        <li>Once you're approved, you can add products straight away.</li>
      </ol>
      <div className="sc-actions">
        <button type="button" className="sc-button sc-button-ghost" onClick={onCheck} disabled={checking}>
          <RefreshCwIcon aria-hidden="true" /> {checking ? "Checking…" : "Check again"}
        </button>
      </div>
    </>;
  } else if (application.status === "approved") {
    content = <>
      <h2 id="sc-status-title" className="sc-step-title">You're approved to sell on GreenFarm</h2>
      <p className="sc-step-text">
        {application.operationalStatus === "paused"
          ? `${application.name} is approved, but your shop is paused, so your listings are hidden from shoppers. Contact GreenFarm to resume selling.`
          : `${application.name} is a GreenFarm seller. Add your products and they'll appear to shoppers once they're live.`}
      </p>
      <div className="sc-actions">
        <Link className="sc-button sc-button-primary" to={`${workspace}/overview`}>Open your seller dashboard <ArrowRightIcon aria-hidden="true" /></Link>
        <Link className="sc-button sc-button-ghost" to={`${workspace}/products/new`}>Add a product</Link>
      </div>
    </>;
  } else if (application.status === "rejected") {
    content = <>
      <h2 id="sc-status-title" className="sc-step-title">Your application wasn't approved</h2>
      <p className="sc-step-text">
        {application.canResubmit
          ? "Read GreenFarm's note, update your application and send it back. Your details are kept, so you only change what's needed."
          : "Contact the owner of this business about GreenFarm's decision."}
      </p>
      {note}
      {application.canResubmit && (
        <div className="sc-actions">
          <Link className="sc-button sc-button-primary" to="/sell/apply">Update and resubmit <ArrowRightIcon aria-hidden="true" /></Link>
        </div>
      )}
    </>;
  } else {
    content = <>
      <h2 id="sc-status-title" className="sc-step-title">Your business is suspended</h2>
      <p className="sc-step-text">
        Your listings are hidden and new orders are paused. GreenFarm handles orders already in progress, and your order
        history stays available in your dashboard.
      </p>
      {note}
      <div className="sc-actions">
        <Link className="sc-button sc-button-ghost" to={`${workspace}/overview`}>Open your dashboard</Link>
      </div>
    </>;
  }

  return (
    <>
      <section className={`sc-form-card sc-status ${tone}`} aria-labelledby="sc-status-title">
        <div className="sc-status-head">
          <span className="sc-status-icon"><Icon aria-hidden="true" /></span>
          <span className="sc-status-badge">{sellerStatusLabel[application.status]}</span>
        </div>
        {content}
      </section>
      {application.history.length > 0 && (
        <section className="sc-form-card" aria-labelledby="sc-history-title">
          <h2 id="sc-history-title" className="sc-step-title sc-status-subtitle">History</h2>
          <ol className="sc-timeline">
            {[...application.history].reverse().map((item, index) => (
              <li key={`${item.event}-${item.at}-${index}`}>
                <span className={`sc-timeline-dot is-${item.event}`} aria-hidden="true" />
                <div>
                  <p className="sc-timeline-title">{eventLabels[item.event]}</p>
                  <p className="sc-hint"><time dateTime={item.at}>{dateTime(item.at)}</time></p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
