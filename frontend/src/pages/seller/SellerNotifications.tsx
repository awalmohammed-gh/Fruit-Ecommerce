/**
 * Seller notifications page (Phase 9), at /seller/:slug/notifications: this member's notices for the business, newest
 * first. New, cancelled and delivered orders; stock running low or out; GreenFarm's listing review decisions. Opening
 * a notice marks it read and goes to the order or listing it is about; "Mark all as read" clears the badge.
 * Notices are kept for 90 days.
 *
 * Module: pages/seller. Parent: SellerLayout (every member; open while the business is suspended). Children:
 * PageHeader, Panel, EmptyState, ErrorState. State: older (pages after the first, with the next cursor), readIds and
 * allReadBefore (notices marked read here), loadingOlder, olderError, busy (mark-all running). Hooks: useSellerWorkspace
 * (slug and the sidebar badge), useResource (the first page), useNavigate, useEffect (badge sync).
 * API: GET /api/vendors/:slug/notifications?before=, PATCH /api/vendors/:slug/notifications/:id/read,
 * PATCH /api/vendors/:slug/notifications/read-all.
 * States: skeleton rows while loading, error with retry, "No notifications yet", "Load older" while more exist.
 * Not reusable outside the seller workspace.
 *
 * Security: the server picks the notices from the member's own membership and permissions (a catalogue-only member
 * never receives order notices) and keeps read state per person. Links only ever point inside this workspace.
 */
import { lazy, Suspense, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BanknoteIcon, BellIcon, CheckCheckIcon, MegaphoneIcon, PackageCheckIcon, PackageXIcon, ShoppingBagIcon, TriangleAlertIcon, UsersIcon, type LucideIcon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import { EmptyState, ErrorState } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import { useResource } from "../../hooks/useResource";
import { sellerApi, type SellerNotification } from "../../frontApisRoute/vendors";
import { relativeDate } from "../admin/lib/format";
import pages from "../admin/pages.module.css";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./SellerLayout.module.css";

/** The icon for a notice, from its type and title. */
function iconFor(notice: SellerNotification): LucideIcon {
  if (notice.type === "vendor-order") return ShoppingBagIcon;
  if (notice.type === "vendor-stock") return TriangleAlertIcon;
  if (notice.type === "vendor-listing") return notice.title === "Listing approved" ? PackageCheckIcon : PackageXIcon;
  if (notice.type === "vendor-promotion") return MegaphoneIcon; // Phase 10 step 5: a listing joined a GreenFarm promotion
  if (notice.type === "vendor-money") return BanknoteIcon;
  if (notice.type === "vendor-team") return UsersIcon; // GreenFarm changed the team (security audit GF-06)
  return BellIcon;
}

// The team member's own devices (a seller works from a customer account): the business choices only.
const PushSettings = lazy(() => import("../../components/notifications/PushSettings"));

export default function SellerNotifications() {
  const { seller, unread, setUnread } = useSellerWorkspace();
  const navigate = useNavigate();
  const first = useResource(`seller-notifications:${seller.slug}`, () => sellerApi.notifications(seller.slug));
  const [older, setOlder] = useState<{ notices: SellerNotification[]; nextBefore: number | null } | null>(null);
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(new Set());
  const [allReadBefore, setAllReadBefore] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState("");
  const [busy, setBusy] = useState(false);

  // The first page carries the member's unread count: keep the sidebar badge in step with it.
  const firstPage = first.data;
  useEffect(() => { if (firstPage) setUnread(firstPage.unreadCount); }, [firstPage, setUnread]);

  const notices = firstPage
    ? [...firstPage.notifications, ...(older?.notices ?? [])].map(notice => (
      notice.isRead || readIds.has(notice._id) || notice.sequence <= allReadBefore ? { ...notice, isRead: true } : notice))
    : null;
  const nextBefore = older ? older.nextBefore : firstPage?.nextBefore ?? null;

  const loadOlder = async () => {
    if (nextBefore === null) return;
    setLoadingOlder(true);
    setOlderError("");
    try {
      const page = await sellerApi.notifications(seller.slug, nextBefore);
      setOlder(current => ({ notices: [...(current?.notices ?? []), ...page.notifications], nextBefore: page.nextBefore }));
      setUnread(page.unreadCount);
    } catch (failure) {
      setOlderError(errorMessage(failure, "Unable to load older notifications"));
    } finally {
      setLoadingOlder(false);
    }
  };

  const open = async (notice: SellerNotification) => {
    if (!notice.isRead) {
      setReadIds(current => new Set(current).add(notice._id));
      // Reading is a convenience; the link still opens if it fails.
      sellerApi.readNotification(seller.slug, notice._id).then(result => setUnread(result.unreadCount), () => undefined);
    }
    // Only pages inside this workspace; anything else stays on this page.
    if (notice.link.startsWith(`/seller/${seller.slug}/`)) navigate(notice.link);
  };

  const readAll = async () => {
    setBusy(true);
    try {
      const result = await sellerApi.readAllNotifications(seller.slug);
      setUnread(result.unreadCount);
      setAllReadBefore(Math.max(0, ...(notices ?? []).map(notice => notice.sequence)));
    } catch (failure) {
      toast.error(errorMessage(failure, "Unable to mark notifications as read"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.page}>
      <PageHeader title="Notifications" description="Orders, stock and listing reviews for this business. Kept for 90 days."
        actions={<button type="button" className={`${ui.button} ${ui.secondary}`} disabled={busy || !unread} onClick={() => void readAll()}>
          <CheckCheckIcon aria-hidden="true" /> Mark all as read
        </button>} />

      <Panel flush>
        {first.error && !notices ? <ErrorState message={first.error} onRetry={first.reload} />
          : !notices ? (
            <div style={{ padding: 20 }} className={pages.stack16} aria-label="Loading notifications">
              {[0, 1, 2].map(row => <span key={row} className={ui.skeletonCell} style={{ height: 44 }} />)}
            </div>
          )
          : notices.length === 0 ? <EmptyState icon={BellIcon} title="No notifications yet" text="New orders, low stock and listing reviews will show up here." />
          : (
            <ul className={pages.list} aria-label="Notifications">
              {notices.map(notice => {
                const Icon = iconFor(notice);
                return (
                  <li key={notice._id} className={styles.noticeRow}>
                    <button type="button" onClick={() => void open(notice)} className={styles.notice} data-unread={!notice.isRead || undefined}>
                      <span className={styles.noticeIcon} data-type={notice.type}><Icon aria-hidden="true" /></span>
                      <span className={pages.listMain}>
                        <span className={pages.name}>{notice.title}{!notice.isRead && <span className="sr-only"> (unread)</span>}</span>
                        <span className={pages.meta}>{notice.message}</span>
                      </span>
                      <span className={styles.noticeTime}>{relativeDate(notice.createdAt)}</span>
                      {!notice.isRead && <span className={styles.unreadDot} aria-hidden="true" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        {olderError && <p role="alert" className={ui.hint} style={{ padding: "0 20px", color: "var(--gf-danger)" }}>{olderError}</p>}
        {notices && nextBefore !== null && (
          <div style={{ padding: 16, textAlign: "center" }}>
            <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} disabled={loadingOlder} onClick={() => void loadOlder()}>
              {loadingOlder ? "Loading…" : "Load older"}
            </button>
          </div>
        )}
      </Panel>
      <Panel><Suspense fallback={null}><PushSettings account="customer" group="business" /></Suspense></Panel>
    </div>
  );
}
