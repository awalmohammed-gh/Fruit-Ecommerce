/**
 * Seller Notification Center, at /seller/:slug/notifications (Phase 9; redesigned 2026-12-25 after the owner's picture).
 * This member's notices for the business: orders, stock and listing reviews, earnings and payouts, promotions and
 * boosts, team changes and GreenFarm's requests (such as accepting a new seller agreement).
 *
 * Inbox: chips by kind with counts, search, Today / Yesterday / Earlier, a button on each notice that says where it
 * goes ("Review & Accept" when the owner still has to accept the agreement), Mark as read or unread, Delete (only from
 * this member's inbox), Mark all as read, and push on this device beside the list. Notification Settings: the full
 * push settings for this device, and who in the team gets which notices. Notices are kept for 90 days.
 *
 * Module: pages/seller. Parent: SellerLayout (every member; open while the business is suspended).
 * Children: NotificationCenter, PushCard, PushSettings (lazy). Hooks: useSellerWorkspace (slug and the sidebar badge).
 * API: GET /api/vendors/:slug/notifications (?kind, unread, q, before), PATCH …/:id/read, …/:id/unread, …/read-all,
 * …/dismiss.
 *
 * Security: the server picks the notices from the member's own membership and permissions (a catalogue-only member
 * never receives order notices) and keeps read and deleted marks per person. Buttons only open pages of this workspace.
 */
import { lazy, Suspense, useMemo } from "react";
import {
  BanknoteIcon, BellIcon, BoxesIcon, ClipboardListIcon, FileTextIcon, InfoIcon, MegaphoneIcon,
  PackageCheckIcon, PackageXIcon, SettingsIcon, ShieldCheckIcon, ShoppingBagIcon, StarIcon, StoreIcon, TriangleAlertIcon,
  UsersIcon, WalletIcon, type LucideIcon,
} from "lucide-react";
import NotificationCenter, { type CenterKind, type CenterSource } from "../../components/notifications/center/NotificationCenter";
import PushCard from "../../components/notifications/center/PushCard";
import { sellerAction } from "../../components/notifications/center/inboxDisplay";
import s from "../../components/notifications/center/center.module.css";
import { sellerApi, type SellerNotification } from "../../frontApisRoute/vendors";
import { useSellerWorkspace } from "./lib/SellerWorkspace";

// Only downloaded with the Notification Settings tab.
const PushSettings = lazy(() => import("../../components/notifications/PushSettings"));

const KINDS: readonly CenterKind[] = [
  { key: "orders", label: "Orders", icon: ShoppingBagIcon },
  { key: "store", label: "Store", icon: StoreIcon },
  { key: "earnings", label: "Earnings", icon: WalletIcon },
  { key: "promotions", label: "Promotions", icon: MegaphoneIcon },
  { key: "system", label: "System", icon: InfoIcon },
];

/** The icon for a notice, from its type, title and page. */
function iconFor(notice: SellerNotification): LucideIcon {
  if (notice.link.endsWith("/agreements")) return FileTextIcon;
  if (notice.type === "vendor-order") return ShoppingBagIcon;
  if (notice.type === "vendor-stock") return TriangleAlertIcon;
  if (notice.type === "vendor-listing") return notice.title === "Listing approved" ? PackageCheckIcon : PackageXIcon;
  if (notice.type === "vendor-promotion") return MegaphoneIcon;
  if (notice.type === "vendor-money") return WalletIcon;
  if (notice.type === "vendor-team") return UsersIcon; // GreenFarm changed the team (security audit GF-06)
  return BellIcon;
}

// The push kinds for a seller team (backend config/pushCategories.ts, group "business").
const PUSH_ICONS: Record<string, LucideIcon> = {
  "seller-orders": ClipboardListIcon, "seller-stock": BoxesIcon, "seller-listings": StarIcon, "seller-money": WalletIcon, "seller-promotions": MegaphoneIcon,
};

// Who in the team receives each kind (the permission each notice needs, in services/notifications.ts and its callers).
const WHO: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: ShoppingBagIcon, title: "Orders", text: "New orders and pre-orders, cancellations and deliveries. Everyone who can see orders." },
  { icon: StoreIcon, title: "Stock and listing reviews", text: "Products running low or sold out, and GreenFarm's review of your listings. Everyone who can see products." },
  { icon: MegaphoneIcon, title: "Promotions and boosts", text: "Promotions starting, ending or reviewed, and boosts starting, ending or stopped. Everyone who can see products." },
  { icon: BanknoteIcon, title: "Earnings and payouts", text: "Money GreenFarm sent you and payout updates. The owner and those allowed to see earnings." },
  { icon: UsersIcon, title: "Team changes", text: "When GreenFarm adds, changes or removes someone in your team. The owner and those who manage the team." },
  { icon: FileTextIcon, title: "Seller agreement", text: "When GreenFarm changes the seller agreement. Only the owner can accept it." },
];

export default function SellerNotifications() {
  const { seller, setUnread } = useSellerWorkspace();
  const slug = seller.slug;

  const source = useMemo<CenterSource<SellerNotification>>(() => ({
    list: (filter) => sellerApi.notifications(slug, filter),
    read: (id) => sellerApi.readNotification(slug, id),
    unread: (id) => sellerApi.unreadNotification(slug, id),
    readAll: () => sellerApi.readAllNotifications(slug),
    dismiss: (ids) => sellerApi.dismissNotifications(slug, ids),
  }), [slug]);

  const settings = (
    <div className={s.settings}>
      <section className={`${s.card} ${s.settingsCard}`}>
        <Suspense fallback={<p role="status">Loading push settings…</p>}><PushSettings account="customer" group="business" /></Suspense>
      </section>
      <div className={s.aside}>
        <section className={`${s.card} ${s.settingsCard}`} aria-labelledby="nc-who">
          <h2 id="nc-who">Who gets which notices</h2>
          <p>Each person in your team only gets the notices their role allows.</p>
          <ul className={s.who}>
            {WHO.map(({ icon: Icon, title, text }) => (
              <li key={title}><span className={s.typeIcon}><Icon aria-hidden="true" /></span><div><strong>{title}</strong><span>{text}</span></div></li>
            ))}
          </ul>
        </section>
        <section className={`${s.card} ${s.settingsCard}`} aria-labelledby="nc-facts">
          <h2 id="nc-facts">Good to know</h2>
          <ul className={s.facts}>
            <li>Notices are kept for 90 days.</li>
            <li>Reading or deleting a notice only changes your own inbox, never your team's.</li>
            <li>Turning push off for a kind only stops it on this device. Your inbox keeps every notice.</li>
          </ul>
        </section>
      </div>
    </div>
  );

  return (
    <NotificationCenter<SellerNotification>
      subtitle="Stay updated on your orders, store, earnings and important announcements."
      kinds={KINDS}
      source={source}
      actionFor={(notice) => sellerAction(notice, slug)}
      iconFor={iconFor}
      onUnreadChange={setUnread}
      emptyText="New orders, stock alerts, listing reviews and payouts will show up here."
      tabs={[{ key: "settings", label: "Notification Settings", icon: SettingsIcon, content: settings }]}
      aside={(openSettings) => (
        <>
          <PushCard account="customer" group="business" icons={PUSH_ICONS} onOpenSettings={openSettings} />
          <div className={s.safe}>
            <ShieldCheckIcon aria-hidden="true" />
            <div>
              <strong>Your information is safe</strong>
              <p>On your lock screen, notifications never show payment amounts, references, codes or passwords. The full notice is here after you sign in.</p>
            </div>
          </div>
        </>
      )}
    />
  );
}
