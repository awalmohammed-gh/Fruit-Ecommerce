/**
 * Admin: one seller application (/admin/seller-applications/:id). Seller onboarding redesign.
 * Module: admin, seller review.
 *
 * Shows everything the applicant sent, section by section, with what is still incomplete: the applicant and
 * account, the business (with logo and cover), address and contact, categories, verification (owner, ID, and the
 * private documents, opened one at a time through a five-minute link) and the accepted agreements with versions and
 * times. The side column has the decision actions the status allows, the current change request or decision, and
 * the full history (including which operator acted and every document opening).
 * Actions (each confirmed in a dialog, and recorded and notified by the server):
 *   start review · approve (creates the shop and the owner's seller access, emails the applicant) ·
 *   request changes (choose the sections and write a message, at least 10 characters) ·
 *   reject (a reason, at least 10 characters, shown to the applicant) · reopen a rejected application.
 * State: the application (useResource, replaced by each action's answer), the open dialog, document links.
 * Security: the server requires vendors:read to view and vendors:manage (plus the vendor-change gate) for actions
 * and document links, masks ID numbers for read-only operators, and decides which actions a status allows; the
 * buttons here only mirror that.
 * Phase 14: an approved application links to its seller's page (/admin/vendors/:vendorId).
 */
import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeftIcon, BadgeCheckIcon, CircleAlertIcon, ClipboardCheckIcon, ExternalLinkIcon, FileTextIcon, LoaderCircleIcon, PencilLineIcon,
  RotateCcwIcon, XCircleIcon,
} from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import Modal from "../../components/admin/Modal";
import toast, { errorMessage } from "../../components/toast/toast";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useResource } from "../../hooks/useResource";
import { adminCan } from "../../frontApisRoute/auth";
import {
  adminSellerApplicationsApi, type AdminApplicationAction, type AdminSellerApplication,
} from "../../frontApisRoute/adminSellerApplications";
import { confirmUnscanned, type DocumentCheck } from "../../frontApisRoute/vendors";
import {
  businessTypes, documentLabels, fileSize, idTypes, labelOf, operationTypes, registrationStatuses, sectionLabels, sections, type Section,
} from "../../utils/sellerApplicationForm";
import { ApplicationBadge } from "./lib/sellerApplications";
import { date } from "./lib/format";
import ui from "../../components/admin/ui.module.css";
import styles from "./pages.module.css";

const eventLabels: Record<string, string> = {
  created: "Application started", submitted: "Submitted", resubmitted: "Resubmitted with changes", "review-started": "Review started",
  "changes-requested": "Changes requested", approved: "Approved", rejected: "Rejected", reopened: "Reopened for review", "document-viewed": "Document opened",
};
const MIN_TEXT = 10;

export default function AdminSellerApplicationDetail() {
  const { id = "" } = useParams();
  const { admin } = useAdminAuth();
  const canManage = adminCan(admin, "vendors:manage");
  // Scoped to the application: a decision is always made on the application that is shown.
  const resource = useResource(`seller-application:${id}`, () => adminSellerApplicationsApi.get(id), id || null);
  const [dialog, setDialog] = useState<AdminApplicationAction | null>(null);
  const application = resource.data?.application;

  if (!application) {
    return (
      <>
        <PageHeader title="Seller application" description="One business's application to sell on GreenFarm." />
        <Panel>
          {resource.error ? (
            <div className={ui.state} role="alert">
              <p className={ui.stateTitle}>{resource.errorStatus === 404 ? "This application doesn't exist or is still a draft" : resource.error}</p>
              <div className={styles.badgeRow}>
                {resource.errorStatus !== 404 && <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={resource.reload}>Try again</button>}
                <Link className={`${ui.button} ${ui.ghost}`} to="/admin/seller-applications">Back to applications</Link>
              </div>
            </div>
          ) : <p className={ui.hint} role="status">Loading the application…</p>}
        </Panel>
      </>
    );
  }

  const changed = (next: AdminSellerApplication, message: string) => {
    resource.update(() => ({ application: next }));
    setDialog(null);
    toast.success(message);
  };
  const incomplete = sections.filter((section) => !application.sections[section].complete);

  return (
    <>
      <PageHeader title={application.business.name || "Seller application"} count={application.reference}
        description={`Application from ${application.applicant.fullName || application.applicant.email}${application.replacesEarlierApplication ? ", replacing their earlier application that wasn't approved" : ""}.`}
        actions={<Link className={`${ui.button} ${ui.ghost}`} to="/admin/seller-applications"><ArrowLeftIcon aria-hidden="true" /> All applications</Link>} />

      <div className={styles.mainGrid}>
        <div className={styles.stack16}>
          {incomplete.length > 0 && (
            <div className={`${ui.notice} ${ui.noticeError}`} role="status">
              <CircleAlertIcon aria-hidden="true" />
              <span>Incomplete: {incomplete.map((section) => `${sectionLabels[section]} (${application.sections[section].problem})`).join("; ")}. It can't be approved until the applicant fixes this.</span>
            </div>
          )}
          <ApplicationSections application={application} canOpen={canManage} />
        </div>

        <div className={styles.stack16}>
          <Panel title="Decision">
            <dl className={styles.summaryList}>
              <div><dt>Status</dt><dd><ApplicationBadge status={application.status} /></dd></div>
              <div><dt>Submitted</dt><dd>{dateTime(application.submittedAt)}</dd></div>
              {application.firstSubmittedAt !== application.submittedAt && <div><dt>First submitted</dt><dd>{dateTime(application.firstSubmittedAt)}</dd></div>}
              {application.reviewStartedAt && <div><dt>Review started</dt><dd>{dateTime(application.reviewStartedAt)}</dd></div>}
              {application.approvedAt && <div><dt>Approved</dt><dd>{dateTime(application.approvedAt)}</dd></div>}
            </dl>
            {application.changeRequest && application.status === "changes_requested" && (
              <div className={styles.detailBlock} style={{ marginTop: 14 }}>
                <h3>Changes requested</h3>
                <p><strong>{application.changeRequest.sections.map((section) => sectionLabels[section]).join(", ")}</strong></p>
                <p style={{ whiteSpace: "pre-line" }}>{application.changeRequest.message}</p>
                <p className={ui.hint}>{dateTime(application.changeRequest.requestedAt)}{application.changeRequest.requestedByEmail ? ` · ${application.changeRequest.requestedByEmail}` : ""}</p>
              </div>
            )}
            {application.decision && (
              <div className={styles.detailBlock} style={{ marginTop: 14 }}>
                <h3>{application.decision.outcome === "approved" ? "Approved" : "Rejected"}</h3>
                {application.decision.reason && <p style={{ whiteSpace: "pre-line" }}>{application.decision.reason}</p>}
                <p className={ui.hint}>{dateTime(application.decision.decidedAt)}{application.decision.decidedByEmail ? ` · ${application.decision.decidedByEmail}` : ""}</p>
              </div>
            )}
            {application.status === "approved" && application.business.slug && (
              <p style={{ marginTop: 14 }}>
                <Link className={styles.textLink} to={`/vendors/${encodeURIComponent(application.business.slug)}`} target="_blank" rel="noopener">
                  View the shop <ExternalLinkIcon aria-hidden="true" />
                </Link>
              </p>
            )}
            {application.actions.length > 0 ? (
              <div className={styles.stack16} style={{ marginTop: 16 }}>
                {application.actions.includes("start-review") && (
                  <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => setDialog("start-review")}><ClipboardCheckIcon aria-hidden="true" /> Start review</button>
                )}
                {application.actions.includes("approve") && (
                  <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setDialog("approve")} disabled={incomplete.length > 0}>
                    <BadgeCheckIcon aria-hidden="true" /> Approve seller
                  </button>
                )}
                {application.actions.includes("request-changes") && (
                  <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => setDialog("request-changes")}><PencilLineIcon aria-hidden="true" /> Request changes</button>
                )}
                {application.actions.includes("reject") && (
                  <button type="button" className={`${ui.button} ${ui.dangerOutline}`} onClick={() => setDialog("reject")}><XCircleIcon aria-hidden="true" /> Reject</button>
                )}
                {application.actions.includes("reopen") && (
                  <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => setDialog("reopen")}><RotateCcwIcon aria-hidden="true" /> Reopen for review</button>
                )}
              </div>
            ) : (
              <p className={ui.hint} style={{ marginTop: 14 }}>
                {!canManage ? "You can view applications. Deciding on them needs the Manage sellers permission."
                  : application.status === "changes_requested" ? "Waiting for the applicant to update and resubmit."
                  : application.status === "approved" ? <>This seller is active. {application.vendorId
                    ? <Link to={`/admin/vendors/${application.vendorId}`} className="font-semibold underline">Manage the business on its vendor page</Link>
                    : "Manage the business on the Vendors page."}</> : "No actions for this status."}
              </p>
            )}
          </Panel>

          <Panel title="History">
            <ol className={styles.timeline}>
              {[...application.history].reverse().map((item, index) => (
                <li key={`${item.action}-${item.at}-${index}`}>
                  <strong>{eventLabels[item.action] ?? item.action}{item.documentKind ? `: ${documentLabels[item.documentKind as keyof typeof documentLabels] ?? item.documentKind}` : ""}</strong>
                  <span className={ui.hint}>{dateTime(item.at)} · {item.actor === "admin" ? item.actorEmail ?? "GreenFarm" : "Applicant"}</span>
                  {item.sections && item.sections.length > 0 && <span className={ui.hint}>{item.sections.map((section) => sectionLabels[section]).join(", ")}</span>}
                  {item.reason && <span style={{ whiteSpace: "pre-line" }}>{item.reason}</span>}
                </li>
              ))}
            </ol>
          </Panel>
        </div>
      </div>

      {dialog && <ActionDialog action={dialog} application={application} onClose={() => setDialog(null)} onDone={changed} />}
    </>
  );
}

const dateTime = (value: string) => date(value, true);

/** A label and value; empty values read "Not given". */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.detailBlock}>
      <h3>{label}</h3>
      <p>{children === "" || children === null || children === undefined ? <span className={ui.hint}>Not given</span> : children}</p>
    </div>
  );
}

/** One section's panel title, marked when it's incomplete. */
const sectionTitle = (application: AdminSellerApplication, section: Section) =>
  `${sectionLabels[section]}${application.sections[section].complete ? "" : " · incomplete"}`;

/** Every section of the application. */
function ApplicationSections({ application, canOpen }: { application: AdminSellerApplication; canOpen: boolean }) {
  const { applicant, business, location, categories, verification } = application;
  return (
    <>
      <Panel title={sectionTitle(application, "account")}>
        <div className={styles.detailGrid}>
          <Fact label="Contact name">{applicant.fullName}</Fact>
          <Fact label="GreenFarm account">{applicant.accountName}{applicant.accountActive ? "" : " (account disabled)"}</Fact>
          <Fact label="Email">{applicant.email}{applicant.emailVerified ? " · confirmed" : " · not confirmed"}</Fact>
          <Fact label="Phone">{applicant.phone}</Fact>
          {applicant.accountCreatedAt && <Fact label="Account created">{dateTime(applicant.accountCreatedAt)}</Fact>}
        </div>
      </Panel>

      <Panel title={sectionTitle(application, "business")}>
        <div className={styles.stack16}>
          {(business.cover || business.logo) && (
            <div className={styles.detailGrid}>
              {business.logo && (
                <div className={styles.detailBlock}>
                  <h3>Logo</h3>
                  <div className={styles.imagePreview} style={{ aspectRatio: "1 / 1", maxWidth: 160 }}><img src={business.logo} alt={`${business.name} logo`} /></div>
                </div>
              )}
              {business.cover && (
                <div className={styles.detailBlock}>
                  <h3>Cover image</h3>
                  <div className={styles.imagePreview} style={{ aspectRatio: "8 / 3" }}><img src={business.cover} alt={`${business.name} cover`} style={{ objectFit: "cover", padding: 0 }} /></div>
                </div>
              )}
            </div>
          )}
          <div className={styles.detailGrid}>
            <Fact label="Business name">{business.name}</Fact>
            <Fact label="Shop address">{business.slug && <span className={ui.mono}>/vendors/{business.slug}</span>}</Fact>
            <Fact label="Business type">{business.type && labelOf(businessTypes, business.type)}</Fact>
            {business.memberCount !== null && <Fact label={business.type === "partnership" ? "Partners" : "Members"}>{business.memberCount}</Fact>}
            <Fact label="Registration">{business.registrationStatus && labelOf(registrationStatuses, business.registrationStatus)}</Fact>
            <Fact label="Registration number">{business.registrationNumber}</Fact>
            <Fact label="TIN">{business.tin}</Fact>
            <Fact label="Pictures">{[business.logo ? "Logo" : "", business.cover ? "Cover image" : ""].filter(Boolean).join(" and ") || "None (default banner)"}</Fact>
          </div>
          <Fact label="About the business"><span style={{ whiteSpace: "pre-line" }}>{business.description}</span></Fact>
        </div>
      </Panel>

      <Panel title={sectionTitle(application, "location")}>
        <div className={styles.detailGrid}>
          <Fact label="Address">{[location.address, location.city, location.region, "Ghana"].filter(Boolean).join(", ")}</Fact>
          <Fact label="Digital address">{location.digitalAddress}</Fact>
          <Fact label="Operates from">{location.operationType && labelOf(operationTypes, location.operationType)}</Fact>
          <Fact label="Pickup directions">{location.pickupNotes}</Fact>
          <Fact label="Business phone">{location.businessPhone}</Fact>
          <Fact label="WhatsApp">{location.whatsapp}</Fact>
          <Fact label="Business email">{location.businessEmail}</Fact>
          <Fact label="Another phone">{location.alternativePhone}</Fact>
        </div>
      </Panel>

      <Panel title={sectionTitle(application, "categories")}>
        <div className={styles.detailGrid}>
          <Fact label="Main category">{categories.primary?.name}</Fact>
          <Fact label="Other categories">{categories.additional.map((item) => item.name).join(", ")}</Fact>
        </div>
      </Panel>

      <Panel title={sectionTitle(application, "verification")}>
        <div className={styles.stack16}>
          <div className={styles.detailGrid}>
            <Fact label="Owner's legal name">{verification.legalName}</Fact>
            <Fact label="ID">{verification.idType && <>{labelOf(idTypes, verification.idType)} <span className={ui.mono}>{verification.idNumber}</span></>}</Fact>
          </div>
          <Documents application={application} canOpen={canOpen} />
        </div>
      </Panel>

      <Panel title={sectionTitle(application, "agreements")}>
        {application.agreements.length ? (
          <ul className={styles.stack16} style={{ margin: 0, paddingLeft: 18 }}>
            {application.agreements.map((item) => (
              <li key={item.key}>
                <strong>{item.title}</strong> · version {item.version}{item.current ? "" : " (an older version)"} · accepted {dateTime(item.acceptedAt)}
              </li>
            ))}
          </ul>
        ) : <p className={ui.hint}>No agreements accepted.</p>}
      </Panel>
    </>
  );
}

/** The private documents: name and size, and a short-lived link for operators who may open them. */
function Documents({ application, canOpen }: { application: AdminSellerApplication; canOpen: boolean }) {
  const [links, setLinks] = useState<Record<string, { url: string; expiresAt: string }>>({});
  const [busy, setBusy] = useState("");
  const documents = application.verification.documents;
  async function open(kind: string, check?: DocumentCheck) {
    const acceptUnscanned = check === "pending";
    if (acceptUnscanned && !confirmUnscanned()) return;
    setBusy(kind);
    try {
      const link = await adminSellerApplicationsApi.document(application._id, kind, acceptUnscanned);
      setLinks((current) => ({ ...current, [kind]: link }));
      window.open(link.url, "_blank", "noopener,noreferrer");
    } catch (failure) { toast.error(errorMessage(failure, "The document link couldn't be created")); }
    finally { setBusy(""); }
  }
  if (!documents.length) return <p className={ui.hint}>No documents uploaded.</p>;
  return (
    <ul className={styles.stack16} style={{ margin: 0, padding: 0, listStyle: "none" }}>
      {documents.map((document) => {
        const link = links[document.kind];
        const label = documentLabels[document.kind as keyof typeof documentLabels] ?? document.kind;
        return (
          <li key={document.kind} className={styles.detailBlock} style={{ flexDirection: "row", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <FileTextIcon aria-hidden="true" style={{ width: 20, height: 20, flex: "none" }} />
            <span style={{ flex: "1 1 14rem" }}>
              <strong>{label}</strong><br />
              <span className={ui.hint}>{document.name || "Unnamed file"} · {document.format.toUpperCase()} · {fileSize(document.bytes)} · uploaded {dateTime(document.uploadedAt)}</span>
              {document.check === "pending" && <><br /><span className={ui.hint}>Not scanned for malware yet. Opening it asks you to confirm.</span></>}
              {document.check === "rejected" && <><br /><span className={ui.hint}>Failed the security scan and was removed. Ask the seller to upload it again.</span></>}
            </span>
            {canOpen && document.check !== "rejected" && (
              <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => open(document.kind, document.check)} disabled={busy === document.kind}>
                {busy === document.kind ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <ExternalLinkIcon aria-hidden="true" />} Open
              </button>
            )}
            {link && <span className={ui.hint} style={{ flexBasis: "100%" }}>
              <a href={link.url} target="_blank" rel="noopener noreferrer">Open {label} again</a> until {new Date(link.expiresAt).toLocaleTimeString(undefined, { timeStyle: "short" })}. Each opening is recorded.
            </span>}
          </li>
        );
      })}
    </ul>
  );
}

/** The confirmation for one action, with the sections, message or reason it needs. */
function ActionDialog({ action, application, onClose, onDone }: {
  action: AdminApplicationAction; application: AdminSellerApplication; onClose: () => void;
  onDone: (application: AdminSellerApplication, message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<Section[]>(() => sections.filter((section) => !application.sections[section].complete));
  const [error, setError] = useState("");
  const name = application.business.name || "this business";

  const copy = {
    "start-review": { title: "Start the review?", confirm: "Start review", danger: false, text: `${name}'s applicant is told that GreenFarm is reviewing the application.` },
    approve: { title: `Approve ${name}?`, confirm: "Approve seller", danger: false,
      text: `This creates the shop at /vendors/${application.business.slug}, makes the applicant its owner with access to the seller dashboard, and emails them that they're approved.` },
    "request-changes": { title: "Request changes", confirm: "Send request", danger: false, text: "The applicant can edit only the sections you choose, then resubmit. They get your message by email and as a notification." },
    reject: { title: `Reject ${name}?`, confirm: "Reject application", danger: true, text: "The applicant is told the application wasn't approved, with your reason. You can reopen it later." },
    reopen: { title: "Reopen this application?", confirm: "Reopen", danger: false, text: "It goes back to Under review and claims its shop address again. The applicant is notified." },
  }[action];

  async function confirm() {
    setError("");
    if (action === "request-changes" && !chosen.length) { setError("Choose at least one section"); return; }
    if ((action === "request-changes" || action === "reject") && text.trim().length < MIN_TEXT) {
      setError(action === "reject" ? `Give the applicant a reason (at least ${MIN_TEXT} characters)` : `Explain what needs to change (at least ${MIN_TEXT} characters)`);
      return;
    }
    setBusy(true);
    try {
      const id = application._id;
      if (action === "start-review") onDone((await adminSellerApplicationsApi.startReview(id)).application, "Review started");
      else if (action === "request-changes") onDone((await adminSellerApplicationsApi.requestChanges(id, chosen, text.trim())).application, "Changes requested. The applicant has been told.");
      else if (action === "reject") onDone((await adminSellerApplicationsApi.reject(id, text.trim())).application, "Application rejected. The applicant has been told.");
      else if (action === "reopen") onDone((await adminSellerApplicationsApi.reopen(id)).application, "Application reopened");
      else {
        const result = await adminSellerApplicationsApi.approve(id);
        onDone(result.application, result.alreadyApproved ? "This application was already approved" : `${result.vendor.name} is approved and can start selling`);
      }
    } catch (failure) {
      setError(errorMessage(failure, "The application couldn't be updated"));
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} busy={busy} title={copy.title}
      footer={<>
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={`${ui.button} ${copy.danger ? ui.danger : ui.primary}`} onClick={confirm} disabled={busy}>
          {busy && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />}{copy.confirm}
        </button>
      </>}>
      <p style={{ margin: 0, color: "var(--gf-text)" }}>{copy.text}</p>
      {action === "request-changes" && (
        <fieldset style={{ margin: "16px 0 0", padding: 0, border: 0 }}>
          <legend className={ui.label}>Sections to change</legend>
          <div className={styles.choiceList} style={{ maxHeight: "none", marginTop: 8 }}>
            {sections.map((section) => (
              <label key={section} className={styles.choice}>
                <input type="checkbox" checked={chosen.includes(section)}
                  onChange={(event) => setChosen((current) => event.target.checked ? [...current, section] : current.filter((item) => item !== section))} />
                <span>{sectionLabels[section]}{application.sections[section].complete ? "" : " (incomplete)"}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {(action === "request-changes" || action === "reject") && (
        <div className={ui.field} style={{ marginTop: 16 }}>
          <label className={ui.label} htmlFor="seller-review-text">{action === "reject" ? "Reason (shown to the applicant)" : "Message to the applicant"}</label>
          <textarea id="seller-review-text" className={ui.textarea} maxLength={1000} value={text} onChange={(event) => setText(event.target.value)}
            style={{ minHeight: 110 }} aria-invalid={Boolean(error)} aria-describedby={error ? "seller-review-error" : undefined} />
          <span className={ui.hint}>{text.trim().length} / 1000</span>
        </div>
      )}
      {error && <p id="seller-review-error" className={`${ui.notice} ${ui.noticeError}`} role="alert" style={{ marginTop: 12 }}>{error}</p>}
    </Modal>
  );
}
