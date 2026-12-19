/**
 * Admin "Audit Logs" page (/admin/audit-log, Phase 14): what GreenFarm's administrators did and looked at, newest
 * first: seller decisions, listing reviews, opening a seller's private details, documents, orders or performance,
 * application decisions and (for the super admin only) administrator account changes. Module: platform administration.
 * Read-only.
 *
 * State: the kind tab lives in the URL (?kind=), so a filtered view can be shared or reloaded; in AuditList, the older
 * pages loaded with "Show older" and that request's error. Hooks: useSearchParams, useResource (the first page),
 * useAdminAuth. API calls: platformAdminApi.auditLog. Children: PageHeader, Panel, Tabs, Badge and the shared
 * Loading/Error/Empty states. Styles: AdminModerationLog.module.css (the same list layout).
 *
 * Security: display only. The server checks activity:read on every request, refuses the administrators kind to anyone
 * but the super admin and returns no customer details, credentials or document storage IDs.
 */
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { HistoryIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import Badge, { type Tone } from "../../components/admin/Badge";
import { Tabs } from "../../components/admin/Filters";
import { EmptyState, ErrorState, LoadingState } from "../../components/admin/States";
import { adminCan } from "../../frontApisRoute/auth";
import { errorMessage } from "../../components/toast/toast";
import { platformAdminApi, type AuditEntry, type AuditKind } from "../../frontApisRoute/platformAdmin";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useResource } from "../../hooks/useResource";
import { AUDIT_KIND_LABEL, auditDetail, auditTitle } from "./lib/auditLog";
import { date } from "./lib/format";
import ui from "../../components/admin/ui.module.css";
import styles from "./AdminModerationLog.module.css";

type KindTab = AuditKind | "all";
const TONE: Record<AuditKind, Tone> = { sellers: "info", listings: "warning", access: "neutral", applications: "success", administrators: "danger", operations: "deal" };
/** What an operation outside the seller area was about, when no order or product link names it (Phase 17). */
function operationSubject(entry: AuditEntry) {
  const subject = entry.subject;
  if (!subject || subject.kind === "order" || (subject.kind === "product" && entry.product)) return null;
  if (subject.kind === "customer") return "A customer account";
  return subject.label || null;
}
type AuditPage = { entries: AuditEntry[]; nextBefore: string | null };

/** One entry: kind, what happened and why, what it concerns, who and when. Exported for the dashboard. */
export function AuditRow({ entry }: { entry: AuditEntry }) {
  const detail = auditDetail(entry);
  return (
    <li className={styles.entry}>
      <div className={styles.kind}><Badge tone={TONE[entry.kind]} dot={false}>{AUDIT_KIND_LABEL[entry.kind]}</Badge></div>
      <div className={styles.main}>
        <p className={styles.title}>{auditTitle(entry)}</p>
        <p className={styles.subjects}>
          {entry.seller && <Link to={`/admin/vendors/${entry.seller._id}`} className={styles.link}>{entry.seller.name}</Link>}
          {entry.seller === null && <span>Unknown seller</span>}
          {entry.application && (
            <Link to={`/admin/seller-applications/${entry.application._id}`} className={styles.external}>
              {entry.application.businessName || "Application"}{entry.application.reference ? ` (${entry.application.reference})` : ""}
            </Link>
          )}
          {entry.product && <span>{entry.product.name}</span>}
          {entry.product === null && !entry.subject && <span>A deleted listing</span>}
          {operationSubject(entry) && <span>{operationSubject(entry)}</span>}
          {entry.order && <span>Order #{entry.order.number}</span>}
          {entry.administrator && <span>{entry.administrator.fullName ? `${entry.administrator.fullName} (${entry.administrator.email})` : entry.administrator.email}</span>}
        </p>
        {detail && <p className={styles.detail}>{detail}</p>}
      </div>
      <div className={styles.meta}>
        <span>{entry.actor}</span>
        <time dateTime={entry.at}>{date(entry.at, true)}</time>
      </div>
    </li>
  );
}

/** The first page and any older pages, for one kind. Keyed by the kind, so changing it starts over. */
function AuditList({ kind }: { kind: KindTab }) {
  const query = { kind: kind === "all" ? "" as const : kind };
  const first = useResource(`audit-log:${kind}`, () => platformAdminApi.auditLog(query));
  const [older, setOlder] = useState<AuditPage[]>([]);
  const [loading, setLoading] = useState(false);
  const [olderError, setOlderError] = useState("");

  if (first.error && !first.data) return <ErrorState message={first.error} onRetry={first.reload} />;
  if (!first.data) return <LoadingState label="Loading the audit log" />;

  const pages = [first.data, ...older];
  const entries = pages.flatMap((page) => page.entries);
  const next = pages[pages.length - 1]!.nextBefore;
  const loadOlder = async () => {
    if (!next) return;
    setLoading(true);
    setOlderError("");
    try {
      const page = await platformAdminApi.auditLog({ ...query, before: next });
      setOlder((current) => [...current, page]);
    } catch (failure) {
      setOlderError(errorMessage(failure, "We couldn't load older activity"));
    } finally {
      setLoading(false);
    }
  };

  if (!entries.length) {
    return <Panel><EmptyState icon={HistoryIcon} title="Nothing recorded yet" text={kind === "all" ? "Administrators' actions will appear here as they happen." : "Nothing of this kind has been recorded yet."} /></Panel>;
  }
  return (
    <Panel flush>
      <ol className={styles.list} aria-label="Administrative activity, newest first">
        {entries.map((entry) => <AuditRow key={entry.key} entry={entry} />)}
      </ol>
      <div className={styles.footer}>
        {olderError && <span className={styles.error} role="alert">{olderError}</span>}
        {next ? (
          <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={loading} onClick={loadOlder}>
            {loading ? "Loading…" : olderError ? "Try again" : "Show older activity"}
          </button>
        ) : <span className={styles.end}>That's everything.</span>}
      </div>
    </Panel>
  );
}

export default function AdminAuditLog() {
  const { admin } = useAdminAuth();
  const allowed = adminCan(admin, "activity:read");
  const superAdmin = admin?.platformRole === "super-admin";
  const tabs: { value: KindTab; label: string }[] = [
    { value: "all", label: "All" },
    { value: "sellers", label: "Sellers" },
    { value: "applications", label: "Applications" },
    { value: "listings", label: "Listings" },
    { value: "access", label: "Access" },
    { value: "operations", label: "Store operations" },
    ...(superAdmin ? [{ value: "administrators" as const, label: "Admin accounts" }] : []),
  ];
  const [params, setParams] = useSearchParams();
  const requested = params.get("kind");
  const kind: KindTab = tabs.some((tab) => tab.value === requested) ? requested as KindTab : "all";

  return (
    <div className={styles.page}>
      <PageHeader title="Audit Logs" description="Who did what in the admin, and when: seller decisions, listing reviews, access to sellers' private records and orders, application decisions, and store operations such as customer accounts, GreenFarm's catalogue and orders, content and delivery partners." />
      {!allowed ? (
        <EmptyState icon={HistoryIcon} title="You can't read the audit log" text="This needs the audit log permission. Ask the super admin if you need it." />
      ) : (
        <>
          <div className={styles.toolbar}>
            <Tabs label="Kind of activity" value={kind} onChange={(value) => setParams(value === "all" ? {} : { kind: value })} tabs={tabs} />
          </div>
          <AuditList key={kind} kind={kind} />
          <p className={styles.note}>
            Entries come from the records each action already keeps, so the log can't be edited. "Access" shows when an
            administrator opened a seller's private details, documents, orders or performance; sellers see these in their
            own activity too. The reasons behind decisions are also on the <Link to="/admin/marketplace/moderation-log">Moderation Log</Link>.
            {superAdmin ? " Only you can see administrator account changes." : ""}
          </p>
        </>
      )}
    </div>
  );
}
