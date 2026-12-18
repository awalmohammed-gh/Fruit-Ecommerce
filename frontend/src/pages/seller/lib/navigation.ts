/**
 * Seller workspace navigation (Phase 9): the sidebar sections, which pages a member may open, and the page
 * title for the header breadcrumb. One source for the sidebar, the header and the route guard.
 *
 * Module: pages/seller. Pure functions with no React or icon imports, so tests/seller-navigation.test.ts can
 * run them under Node. SellerSidebar maps each item's `icon` name to a lucide icon.
 * Used by: SellerLayout (sidebar, header, SellerGate) and SellerOverview (shortcut links).
 *
 * Security: this only decides what to show. Hiding a link is a convenience; every workspace API call is
 * authorized again by the backend (vendorAuth + the route's permission), which is the real boundary.
 */
import type { Seller, SellerStatus } from "../../../frontApisRoute/vendors";

export type SellerIcon = "overview" | "products" | "orders" | "analytics" | "profile";

export interface SellerNavItem {
  /** Path under /seller/:slug/. */
  path: string;
  label: string;
  icon: SellerIcon;
  /** The membership permission the page's API needs; absent means every member. */
  permission?: string;
  /** The order history endpoint still serves a suspended business, so Orders stays open while suspended. */
  openWhileSuspended?: boolean;
}

export interface SellerNavSection { title: string; items: SellerNavItem[] }

export const sellerNavigation: SellerNavSection[] = [
  { title: "Overview", items: [{ path: "overview", label: "Overview", icon: "overview" }] },
  { title: "Catalogue", items: [{ path: "products", label: "Products", icon: "products", permission: "catalog:read" }] },
  {
    title: "Sales",
    items: [
      { path: "orders", label: "Orders", icon: "orders", permission: "orders:read", openWhileSuspended: true },
      { path: "analytics", label: "Sales & analytics", icon: "analytics", permission: "analytics:read" },
    ],
  },
  { title: "Business", items: [{ path: "profile", label: "Business profile", icon: "profile", permission: "settings:write" }] },
];

type Member = Pick<Seller, "status" | "permissions">;

/**
 * Whether the member may open a page. A business under review or rejected has only its overview; a suspended
 * business keeps its overview and order history; an approved business opens what the member's permissions allow.
 */
export function sellerCanOpen(seller: Member, item: Pick<SellerNavItem, "path" | "permission" | "openWhileSuspended">) {
  if (item.permission && !seller.permissions.includes(item.permission)) return false;
  const open: Record<SellerStatus, boolean> = {
    approved: true,
    suspended: item.path === "overview" || !!item.openWhileSuspended,
    pending: item.path === "overview",
    rejected: item.path === "overview",
  };
  return open[seller.status] ?? false;
}

/** The sidebar sections the member can open, without empty sections. */
export function visibleSellerNavigation(seller: Member) {
  return sellerNavigation
    .map(section => ({ ...section, items: section.items.filter(item => sellerCanOpen(seller, item)) }))
    .filter(section => section.items.length);
}

/** The navigation item for a workspace address such as /seller/farm-a/orders/123, or undefined. */
export function sellerPageFor(pathname: string, slug: string) {
  const prefix = `/seller/${slug}/`;
  if (!pathname.startsWith(prefix)) return undefined;
  const page = pathname.slice(prefix.length).split("/")[0];
  return sellerNavigation.flatMap(section => section.items).find(item => item.path === page);
}

/**
 * Whether the business can list and sell now: approved, not paused, and (for a self-registered seller)
 * with its public profile completed. Mirrors availableVendorStatus on the server.
 */
export function sellerReady(seller: Pick<Seller, "status" | "operationalStatus" | "selfService" | "profileCompletedAt">) {
  return seller.status === "approved" && seller.operationalStatus !== "paused" && (!seller.selfService || !!seller.profileCompletedAt);
}
