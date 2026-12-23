/**
 * RecentActivity: the newest things administrators did, all together or one kind at a time. Module:
 * pages/admin/dashboard. Props: entries (the overview's newest, for "All"), operator, superAdmin (only they may see
 * changes to administrator accounts; the server refuses everyone else).
 * API: platformAdminApi.auditLog, only when a kind is chosen. The full story is on the Audit Logs page.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRightIcon, ClipboardCheckIcon, EyeIcon, SettingsIcon, ShieldCheckIcon, StoreIcon, TagIcon, ZapIcon, type LucideIcon } from "lucide-react";
import Panel from "../../../components/admin/Panel";
import { ErrorState } from "../../../components/admin/States";
import { platformAdminApi, type AuditEntry, type AuditKind } from "../../../frontApisRoute/platformAdmin";
import { useResource } from "../../../hooks/useResource";
import { fullTime, timeAgo } from "../../../utils/actionCenter";
import { AUDIT_KIND_LABEL, auditAbout, auditTitle } from "../lib/auditLog";
import ui from "../../../components/admin/ui.module.css";
import styles from "./dashboard.module.css";

const SHOWN = 6;
const ICONS: Record<AuditKind, LucideIcon> = { operations: SettingsIcon, sellers: StoreIcon, listings: TagIcon, applications: ClipboardCheckIcon, access: EyeIcon, administrators: ShieldCheckIcon };

export default function RecentActivity({ entries, operator, superAdmin }: { entries: AuditEntry[]; operator: string; superAdmin: boolean }) {
  const [kind, setKind] = useState<AuditKind | "all">("all");
  const chosen = useResource(kind === "all" ? null : `dashboard-activity:${operator}:${kind}`, () => platformAdminApi.auditLog({ kind: kind as AuditKind }), `${operator}:${kind}`);
  const shown = (kind === "all" ? entries : chosen.data?.entries)?.slice(0, SHOWN);
  const kinds = (Object.keys(ICONS) as AuditKind[]).filter((key) => key !== "administrators" || superAdmin);
  return (
    <Panel flush className={styles.panel} icon={ZapIcon} title="Recent activity" description="The latest administrative actions"
      actions={<Link to="/admin/audit-log" className={styles.more}>View all logs <ArrowRightIcon aria-hidden="true" /></Link>}>
      <div className={styles.chips} role="group" aria-label="Kind of activity">
        <button type="button" aria-pressed={kind === "all"} onClick={() => setKind("all")}>All</button>
        {kinds.map((key) => { const Icon = ICONS[key]; return <button key={key} type="button" aria-pressed={kind === key} onClick={() => setKind(key)}><Icon aria-hidden="true" />{AUDIT_KIND_LABEL[key]}</button>; })}
      </div>
      {kind !== "all" && chosen.error ? <ErrorState message={chosen.error} onRetry={chosen.reload} />
        : !shown ? <div className={styles.loadingRow}><span className={ui.skeletonCell} /></div>
        : !shown.length ? <p className={styles.nothing}>Nothing of this kind yet.</p>
        : <ol className={styles.activity}>
          {shown.map((entry) => {
            const Icon = ICONS[entry.kind];
            return (
              <li key={entry.key}>
                <span className={styles.activityIcon} aria-hidden="true"><Icon /></span>
                <div><strong>{auditTitle(entry)}</strong><span>{auditAbout(entry)} · {entry.actor}</span></div>
                <time dateTime={entry.at} title={fullTime(entry.at)}>{timeAgo(entry.at)}</time>
              </li>
            );
          })}
        </ol>}
    </Panel>
  );
}
