/**
 * Sidebar badges: what each count means, how it is written, whether it is urgent and which filtered page it opens.
 * Module: utils (no React, tested in tests/navBadges.test.ts). The counts come from the server (services/navBadges.ts
 * and the older admin counts); this only turns them into what the three sidebars show.
 *
 * A badge counts work that waits for someone: it goes away when the work is done, never because a page was opened.
 * Unread notices are a different thing and keep their own count on the bell and the seller's Notifications link.
 * Urgent (amber): something is already wrong or late (an order nobody carries, a payment not found or cash missing,
 * a product sold out, a late pre-order). Ordinary waiting work is green. A zero shows nothing.
 */

/** Sent on window when a bell receives new notices, so badges count again at once (hooks/useNotifications.ts). */
export const NEW_NOTICES_EVENT = "greenfarm:new-notices";
/**
 * Sent on window when a push notification arrives while GreenFarm is open (pwa/serviceWorker.ts passes it on from the
 * service worker): the bell and the live screens (utils/liveChanges.ts) check the server at once.
 */
export const PUSH_EVENT = "greenfarm:push";
/** Sent on window when notices were read or deleted outside the bell (the Notification Center): the bell counts again. */
export const NOTICES_CHANGED_EVENT = "greenfarm:notices-changed";

export interface BadgeView {
  count: number;
  /** Something is wrong or late, not only waiting. */
  urgent: boolean;
  /** What the number means, read by screen readers ("3 orders to confirm or pack"). */
  label: string;
  /** The page with the filter that lists exactly these, when it has one. */
  to?: string;
}

/** Large counts stay short in a narrow sidebar. */
export const compactCount = (count: number) => (count > 99 ? "99+" : String(count));
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
/** A view, or nothing at zero (or when the count isn't known). */
function view(count: number | null | undefined, urgent: boolean, label: (count: number) => string, to?: string): BadgeView | undefined {
  if (!count || count < 0) return undefined;
  return { count, urgent, label: label(count), ...(to && { to }) };
}

// ---------- Admin ----------

/** The admin counts from GET /api/admin/overview/badges: only the duties the operator works in are present. */
export interface AdminBadgeCounts {
  vendorApplications?: { waiting: number; inReview: number };
  needsRider?: number;
  ordersToConfirm?: number;
  riderPayments?: { toCheck: number; problems: number; missing: number };
  brandAdverts?: { enquiries: number; toApprove: number };
  brandPayments?: number;
  /** Sellers who asked for their money and aren't paid or refused yet. */
  withdrawals?: number;
  /** Waiting for a second person's approval: staff payments to sellers, and refund charges to sellers. */
  approvals?: { payouts: number; refunds: number };
}
/** The older admin counts kept in AdminStats (catalogue and delivery applications). */
export interface AdminStatCounts {
  /** Low or out of stock, each product once. */
  needsRestock: number;
  outOfStock: number;
  listingsInReview: number;
  listingsReported: number;
  pendingApplications: number;
}
export type AdminBadgeKey = "lowStock" | "listingsToCheck" | "pendingApplications" | "vendorApplications" | "needsRider" | "ordersToConfirm" | "riderPayments" | "brandAdverts" | "brandPayments" | "withdrawals" | "refundApprovals";
/** The address that shows GreenFarm's own orders on the admin Orders page (AdminOrders reads `store`). */
export const GREENFARM_STORE_FILTER = "store=greenfarm";

export function adminBadgeViews(counts: AdminBadgeCounts | null, stats: AdminStatCounts | null): Partial<Record<AdminBadgeKey, BadgeView>> {
  const applications = counts?.vendorApplications, money = counts?.riderPayments, brands = counts?.brandAdverts, approvals = counts?.approvals;
  const asked = counts?.withdrawals ?? 0, toApprove = approvals?.payouts ?? 0;
  const listings = stats ? stats.listingsInReview + stats.listingsReported : 0;
  const payments = money ? money.toCheck + money.problems : 0;
  const entries: [AdminBadgeKey, BadgeView | undefined][] = [
    ["lowStock", view(stats?.needsRestock, !!stats?.outOfStock, (n) => `${plural(n, "product")} ${n === 1 ? "needs" : "need"} restocking${stats?.outOfStock ? `, ${stats.outOfStock} sold out` : ""}`)],
    ["listingsToCheck", view(listings, false, (n) => `${plural(n, "seller listing")} waiting for review or reported`,
      `/admin/marketplace/products?state=${stats?.listingsInReview ? "review" : "reported"}`)],
    ["pendingApplications", view(stats?.pendingApplications, false, (n) => `${plural(n, "delivery application")} waiting for review`, "/admin/delivery/applications?status=Pending")],
    ["vendorApplications", view(applications && applications.waiting + applications.inReview, false,
      (n) => `${plural(n, "vendor application")} waiting for a decision${applications?.inReview ? `, ${applications.inReview} being reviewed` : ""}`,
      `/admin/seller-applications?status=${applications?.waiting ? "pending" : "under_review"}`)],
    ["needsRider", view(counts?.needsRider, true, (n) => `${plural(n, "order")} waiting for a rider`, "/admin/delivery/assignments?status=waiting")],
    ["ordersToConfirm", view(counts?.ordersToConfirm, false, (n) => `${plural(n, "GreenFarm order")} to confirm or pack`, `/admin/orders?stage=pending&${GREENFARM_STORE_FILTER}`)],
    ["riderPayments", view(money && payments + money.missing, !!money && money.problems + money.missing > 0, (n) => [
      `${n} rider payment ${n === 1 ? "task" : "tasks"}:`,
      money?.toCheck ? `${plural(money.toCheck, "mobile money payment")} to check` : "",
      money?.problems ? `${plural(money.problems, "payment")} not found` : "",
      money?.missing ? `${plural(money.missing, "hand-in")} with cash missing` : "",
    ].filter(Boolean).join(" "), `/admin/delivery/cash?tab=${payments ? "mobile-money" : "missing"}`)],
    ["brandAdverts", view(brands && brands.toApprove + brands.enquiries, false, () => [
      brands?.toApprove ? `${plural(brands.toApprove, "brand advert")} to approve` : "", brands?.enquiries ? `${plural(brands.enquiries, "new request")} from brands` : "",
    ].filter(Boolean).join(", "), `/admin/marketplace/brands?${brands?.toApprove ? "show=submitted" : "tab=enquiries"}`)],
    ["brandPayments", view(counts?.brandPayments, false, (n) => `${plural(n, "brand payment")} not in yet`, "/admin/finance/brand-payments")],
    ["withdrawals", view(asked + toApprove, false, () => [
      asked ? `${plural(asked, "seller")} asked for their money` : "", toApprove ? `${plural(toApprove, "payment")} to approve` : "",
    ].filter(Boolean).join(", "), toApprove && !asked ? "/admin/finance/sellers?tab=payments" : "/admin/finance/sellers")],
    ["refundApprovals", view(approvals?.refunds, false, (n) => `${plural(n, "refund charge")} to approve`, "/admin/finance/refunds")],
  ];
  return Object.fromEntries(entries.filter(([, badge]) => badge)) as Partial<Record<AdminBadgeKey, BadgeView>>;
}

// ---------- Seller ----------

/** One business's counts from GET /api/vendors/:slug/badges: only those the member's permissions cover are present. */
export interface SellerBadgeCounts {
  orders?: number;
  latePreorders?: number;
  restock?: { low: number; out: number };
}
export type SellerBadgeKey = "orders" | "preorders" | "inventory";

/** @param base the workspace address, "/seller/<slug>". Keys are the menu items' icons (pages/seller/lib/navigation.ts). */
export function sellerBadgeViews(counts: SellerBadgeCounts | null, base: string): Partial<Record<SellerBadgeKey, BadgeView>> {
  const restock = counts?.restock;
  const entries: [SellerBadgeKey, BadgeView | undefined][] = [
    ["orders", view(counts?.orders, false, (n) => `${plural(n, "order")} to confirm or pack`, `${base}/orders?stage=needs-action`)],
    ["preorders", view(counts?.latePreorders, true, (n) => `${plural(n, "pre-order")} late: record the goods or change the date`, `${base}/preorders`)],
    ["inventory", view(restock && restock.low + restock.out, !!restock?.out,
      (n) => `${plural(n, "product")} ${n === 1 ? "needs" : "need"} restocking${restock?.out ? `, ${restock.out} sold out` : ""}`, `${base}/inventory?stock=restock`)],
  ];
  return Object.fromEntries(entries.filter(([, badge]) => badge)) as Partial<Record<SellerBadgeKey, BadgeView>>;
}

// ---------- Rider ----------

export interface RiderBadgeCounts { toAccept: number }
/** The rider's deliveries list opens on "To accept" with this (pages/delivery/DeliveryList.tsx). */
export const TO_ACCEPT_FILTER = "show=to-accept";

export const riderBadgeView = (counts: RiderBadgeCounts | null) =>
  view(counts?.toAccept, false, (n) => `${plural(n, "new delivery", "new deliveries")} to accept`, `/delivery-partner/deliveries?${TO_ACCEPT_FILTER}`);
