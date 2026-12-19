/**
 * Admin "Notifications" page (/admin/notifications, Phase 14): send a notice to all customers or everyone, and see
 * the broadcasts already sent (newest 30, kept for 90 days), with who sent each one. Module: platform administration.
 * The form used to be a Settings section; /admin/settings?section=notifications now opens this page.
 *
 * Hooks: useAdminAuth (whether this operator may broadcast), useResource (the sent list). API calls:
 * broadcastNotification (in NotificationSettings) and platformAdminApi.broadcasts. Loading, error and empty states for
 * the list. Warns before leaving with an unsent draft.
 * Security: display only. The server checks notifications:broadcast for sending and for the list.
 */
import { useCallback, useEffect, useState } from "react";
import { BellIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import Badge from "../../components/admin/Badge";
import { EmptyState, ErrorState, LoadingState } from "../../components/admin/States";
import { adminCan } from "../../frontApisRoute/auth";
import { platformAdminApi } from "../../frontApisRoute/platformAdmin";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useResource } from "../../hooks/useResource";
import NotificationSettings from "./settings/NotificationSettings";
import { date } from "./lib/format";
import styles from "./AdminModerationLog.module.css";

/** The broadcasts already sent. */
function SentList({ reloadKey }: { reloadKey: number }) {
  const sent = useResource(`admin-broadcasts:${reloadKey}`, () => platformAdminApi.broadcasts());
  if (sent.error && !sent.data) return <ErrorState message={sent.error} onRetry={sent.reload} />;
  if (!sent.data) return <LoadingState label="Loading sent notifications" />;
  if (!sent.data.broadcasts.length) return <EmptyState icon={BellIcon} title="Nothing sent yet" text="Notifications you send to customers or everyone will be listed here." />;
  return (
    <ol className={styles.list} aria-label="Sent notifications, newest first">
      {sent.data.broadcasts.map((row) => (
        <li key={row._id} className={styles.entry}>
          <div className={styles.kind}><Badge tone={row.audience === "all" ? "info" : "success"} dot={false}>{row.audience === "all" ? "Everyone" : "Customers"}</Badge></div>
          <div className={styles.main}>
            <p className={styles.title}>{row.title}</p>
            <p className={styles.detail}>{row.message}</p>
            <p className={styles.subjects}><span>Type: {row.type}</span>{row.link && <span>Opens {row.link}</span>}</p>
          </div>
          <div className={styles.meta}><span>{row.sentBy}</span><time dateTime={row.createdAt}>{date(row.createdAt, true)}</time></div>
        </li>
      ))}
    </ol>
  );
}

export default function AdminNotifications() {
  const { admin } = useAdminAuth();
  const allowed = adminCan(admin, "notifications:broadcast");
  const [reloadKey, setReloadKey] = useState(0);
  const [dirty, setDirty] = useState(false);
  const onDirty = useCallback((_section: string, value: boolean) => setDirty(value), []);
  const onSent = useCallback(() => setReloadKey((key) => key + 1), []);

  // Warn before closing or reloading the tab with an unsent draft.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  return (
    <div className={styles.page}>
      <PageHeader title="Notifications" description="Send store updates to all customers or everyone with an account, and see what has been sent." />
      {!allowed ? (
        <EmptyState icon={BellIcon} title="You can't send notifications" text="This needs the notifications permission. Ask the super admin if you need it." />
      ) : (
        <>
          <NotificationSettings onDirty={onDirty} onSent={onSent} />
          <Panel flush title="Sent notifications" description="The newest 30. Each notice disappears from people's inboxes after 90 days.">
            <SentList reloadKey={reloadKey} />
          </Panel>
        </>
      )}
    </div>
  );
}
