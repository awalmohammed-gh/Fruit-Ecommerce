/**
 * Management Notification Center, at /admin/notifications (Phase 14's broadcasts page, redesigned 2026-12-25 to match
 * the seller's). Open to every administrator: each one sees their own notices, the same ones as their bell.
 *
 * Tabs:
 * - Inbox: chips by kind (Orders, Deliveries, Stock, Sellers, Payments & alerts, System) with counts, search,
 *   Today / Yesterday / Earlier, a button on each notice that says where it goes, Mark as read or unread, Delete (only
 *   from this administrator's inbox), Mark all as read, and push on this device beside the list.
 * - Notification Settings: which notices appear in this administrator's bell, and push on this device (AlertSettings,
 *   the same section as Settings → Notifications Settings).
 * - Send to customers (notifications:broadcast only): the announcement form and the broadcasts already sent.
 *
 * Module: platform administration. Hooks: useAdminAuth (permissions), useResource (the sent list).
 * API: GET /api/admin/notifications/inbox, PATCH …/:id/read, …/:id/unread, …/read-all { all: true }, …/dismiss,
 * POST …/broadcast, GET /api/admin/notifications/broadcasts. Warns before leaving with unsaved settings or an unsent draft.
 * Security: display only. The server picks each administrator's notices and checks notifications:broadcast for sending.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BellIcon, ClipboardListIcon, CreditCardIcon, InfoIcon, MegaphoneIcon, PackageIcon, PackageOpenIcon, SendIcon,
  SettingsIcon, ShieldAlertIcon, ShieldCheckIcon, StoreIcon, TruckIcon, UserPlusIcon, type LucideIcon,
} from "lucide-react";
import Panel from "../../components/admin/Panel";
import Badge from "../../components/admin/Badge";
import { EmptyState, ErrorState, LoadingState } from "../../components/admin/States";
import NotificationCenter, { type CenterKind, type CenterSource, type CenterTab } from "../../components/notifications/center/NotificationCenter";
import PushCard from "../../components/notifications/center/PushCard";
import { adminAction } from "../../components/notifications/center/inboxDisplay";
import s from "../../components/notifications/center/center.module.css";
import { adminCan } from "../../frontApisRoute/auth";
import { adminInboxApi, type InboxNotice } from "../../frontApisRoute/inbox";
import { platformAdminApi } from "../../frontApisRoute/platformAdmin";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useResource } from "../../hooks/useResource";
import { NOTICES_CHANGED_EVENT } from "../../utils/navBadges";
import AlertSettings from "./settings/AlertSettings";
import NotificationSettings from "./settings/NotificationSettings";
import { date } from "./lib/format";
import styles from "./AdminModerationLog.module.css";

const KINDS: readonly CenterKind[] = [
  { key: "orders", label: "Orders", icon: PackageIcon },
  { key: "deliveries", label: "Deliveries", icon: TruckIcon },
  { key: "stock", label: "Stock", icon: PackageOpenIcon },
  { key: "sellers", label: "Sellers", icon: StoreIcon },
  { key: "alerts", label: "Payments & alerts", icon: ShieldAlertIcon },
  { key: "system", label: "System", icon: InfoIcon },
];

// Admin notice types (backend ADMIN_ALERTS and others) get their own icons; anything else falls back to the bell.
const ICONS: Record<string, LucideIcon> = {
  order: PackageIcon, "new-order": ClipboardListIcon, payment: CreditCardIcon, promotion: MegaphoneIcon, "low-stock": PackageOpenIcon,
  "delivery-failed": TruckIcon, "delivery-application": UserPlusIcon, "vendor-application": StoreIcon, "system-alert": ShieldAlertIcon,
};
const iconFor = (notice: InboxNotice) => ICONS[notice.type] ?? (notice.kind === "system" ? MegaphoneIcon : BellIcon);

// The push kinds for management (backend config/pushCategories.ts, group "admin").
const PUSH_ICONS: Record<string, LucideIcon> = {
  "new-orders": ClipboardListIcon, "order-updates": PackageIcon, "failed-deliveries": TruckIcon, applications: UserPlusIcon,
  stock: PackageOpenIcon, alerts: ShieldAlertIcon,
};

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
  const mayBroadcast = adminCan(admin, "notifications:broadcast");
  const [reloadKey, setReloadKey] = useState(0);
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const onDirty = useCallback((section: string, value: boolean) => setDirty((current) => (current[section] === value ? current : { ...current, [section]: value })), []);
  const onSent = useCallback(() => setReloadKey((key) => key + 1), []);

  // Warn before closing or reloading the tab with unsaved settings or an unsent draft.
  const unsaved = Object.values(dirty).some(Boolean);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  // The header bell counts again whenever the unread number changes here.
  const lastCount = useRef<number | null>(null);
  const onUnreadChange = useCallback((count: number) => {
    if (lastCount.current !== null && lastCount.current !== count) window.dispatchEvent(new Event(NOTICES_CHANGED_EVENT));
    lastCount.current = count;
  }, []);

  const source = useMemo<CenterSource<InboxNotice>>(() => ({
    list: adminInboxApi.list, read: adminInboxApi.read, unread: adminInboxApi.unread, readAll: adminInboxApi.readAll, dismiss: adminInboxApi.dismiss,
  }), []);

  const tabs: CenterTab[] = [
    { key: "settings", label: "Notification Settings", icon: SettingsIcon, content: <AlertSettings onDirty={onDirty} /> },
    ...(mayBroadcast ? [{
      key: "send", label: "Send to customers", icon: SendIcon, content: (
        <>
          <NotificationSettings onDirty={onDirty} onSent={onSent} />
          <Panel flush title="Sent notifications" description="The newest 30. Each notice disappears from people's inboxes after 90 days.">
            <SentList reloadKey={reloadKey} />
          </Panel>
        </>
      ),
    }] : []),
  ];

  return (
    <NotificationCenter<InboxNotice>
      subtitle="Orders, deliveries, stock, sellers and alerts that need you, in one place."
      kinds={KINDS}
      source={source}
      actionFor={adminAction}
      iconFor={iconFor}
      onUnreadChange={onUnreadChange}
      emptyText="New orders, failed deliveries, applications and alerts will show up here."
      tabs={tabs}
      aside={(openSettings) => (
        <>
          <PushCard account="admin" group="admin" icons={PUSH_ICONS} onOpenSettings={openSettings} />
          <div className={s.safe}>
            <ShieldCheckIcon aria-hidden="true" />
            <div>
              <strong>Only your own notices</strong>
              <p>Reading or deleting a notice changes only your inbox, never another administrator's. Lock-screen messages never show payment amounts, codes or passwords.</p>
            </div>
          </div>
        </>
      )}
    />
  );
}
