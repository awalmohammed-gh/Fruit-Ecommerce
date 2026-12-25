/**
 * Notification Center display rules, without React so they can be tested: day groups, time labels and the action
 * button of each notice. Module: components/notifications/center. Used by NotificationCenter, SellerNotifications and
 * AdminNotifications.
 */

export interface Dated { createdAt: string }
export interface DayGroup<Notice extends Dated> { label: "Today" | "Yesterday" | "Earlier"; notices: Notice[] }

const DAY = 86_400_000;
/** Midnight at the start of the day `at` falls in, in this browser's time zone. */
const startOfDay = (at: Date) => new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
/** Whole days between the day of `value` and today (0 today, 1 yesterday). */
export const daysAgo = (value: string | Date, now = new Date()) => Math.round((startOfDay(now) - startOfDay(new Date(value))) / DAY);

/** Notices (newest first) under Today, Yesterday and Earlier, leaving out a heading with nothing under it. */
export function byDay<Notice extends Dated>(notices: readonly Notice[], now = new Date()): DayGroup<Notice>[] {
  const groups: DayGroup<Notice>[] = [{ label: "Today", notices: [] }, { label: "Yesterday", notices: [] }, { label: "Earlier", notices: [] }];
  for (const notice of notices) {
    const days = daysAgo(notice.createdAt, now);
    groups[days <= 0 ? 0 : days === 1 ? 1 : 2]!.notices.push(notice);
  }
  return groups.filter((group) => group.notices.length);
}

const clock = (at: Date) => at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: true }).toUpperCase();

/** "Today, 10:24 AM", "Yesterday, 04:18 PM", "3 days ago, 09:32 AM", then "12 Dec, 09:32 AM" after a week. */
export function timeLabel(value: string, now = new Date()) {
  const at = new Date(value);
  const days = daysAgo(at, now);
  const day = days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 7 ? `${days} days ago`
    : at.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(at.getFullYear() !== now.getFullYear() && { year: "numeric" }) });
  return `${day}, ${clock(at)}`;
}

export interface NoticeAction { label: string; to: string; primary: boolean }
interface Actionable { kind: string; link: string; type: string; isRead: boolean; actionRequired?: boolean }

/**
 * The button on a seller's notice. Only pages inside this business's workspace get one; the words say where it goes.
 * Unread notices that ask for something get the filled button; the rest get the outlined "View" style.
 */
export function sellerAction(notice: Actionable, slug: string): NoticeAction | null {
  const base = `/seller/${slug}/`;
  if (!notice.link.startsWith(base)) return null;
  const page = notice.link.slice(base.length);
  if (notice.actionRequired) return { label: "Review & Accept", to: notice.link, primary: true };
  const label = page.startsWith("agreements") ? "Read agreement"
    : notice.kind === "orders" ? (/^(orders|preorders)\/[^/]+/.test(page) ? "View order" : "View orders")
    : notice.kind === "earnings" ? "Go to Earnings"
    : notice.type === "vendor-stock" ? "Update stock"
    : notice.type === "vendor-listing" ? "View product"
    : notice.type === "vendor-team" ? "View team"
    : page.startsWith("boosts") ? "View boosts"
    : "View Details";
  return { label, to: notice.link, primary: !notice.isRead && (notice.kind === "orders" || notice.kind === "earnings") };
}

/** The button on an administrator's notice: any page of this site (a broadcast may open a store page). */
export function adminAction(notice: Actionable): NoticeAction | null {
  if (!/^\/(?!\/)/.test(notice.link)) return null;
  const label = notice.kind === "orders" ? "View order"
    : notice.type === "delivery-application" ? "Review application"
    : notice.kind === "deliveries" ? "Open deliveries"
    : notice.kind === "stock" ? "Restock"
    : notice.kind === "sellers" ? "Review application"
    : "View Details";
  const asks = notice.type === "delivery-failed" || notice.type === "new-order" || notice.kind === "sellers" || notice.type === "delivery-application";
  return { label, to: notice.link, primary: !notice.isRead && asks };
}
