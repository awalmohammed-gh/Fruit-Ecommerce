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

export type SellerIcon = "overview" | "notifications" | "products" | "add" | "inventory" | "orders" | "preorders" | "analytics" | "earnings" | "promotions" | "boosts" | "profile" | "agreements" | "settings";

export interface SellerNavItem {
  /** Path under /seller/:slug/; deeper addresses (products/123) belong to the longest matching item. */
  path: string;
  label: string;
  icon: SellerIcon;
  /**
   * The membership permission the page's API needs; absent means every member. A list means any one of them
   * (Settings shows the stock setting with settings:read and the team with members:invite).
   */
  permission?: string | string[];
  /** The order history and earnings endpoints still serve a suspended business, so those pages stay open while suspended. */
  openWhileSuspended?: boolean;
}

export interface SellerNavSection { title: string; items: SellerNavItem[] }

export const sellerNavigation: SellerNavSection[] = [
  {
    title: "Your shop",
    items: [
      { path: "overview", label: "Home", icon: "overview" },
      // Every member; each notice is filtered by the member's permissions on the server. Open while suspended.
      { path: "notifications", label: "Notifications", icon: "notifications", openWhileSuspended: true },
    ],
  },
  {
    title: "Your products",
    items: [
      { path: "products", label: "Products", icon: "products", permission: "catalog:read" },
      { path: "products/new", label: "Add product", icon: "add", permission: "catalog:write" },
      { path: "inventory", label: "Stock", icon: "inventory", permission: "catalog:read" },
      { path: "promotions", label: "Promotions", icon: "promotions", permission: "catalog:write" },
      // Paid Sponsored Products: every member sees them; the page lets only the owner pay.
      { path: "boosts", label: "Boosts", icon: "boosts", permission: "catalog:read" },
    ],
  },
  {
    title: "Sales",
    items: [
      { path: "orders", label: "Orders", icon: "orders", permission: "orders:read", openWhileSuspended: true },
      // Goods still to come and the customers waiting for them.
      { path: "preorders", label: "Pre-orders", icon: "preorders", permission: "orders:read" },
      { path: "analytics", label: "Sales & analytics", icon: "analytics", permission: "analytics:read" },
      // What each order brings in, payments from GreenFarm and where they go.
      { path: "earnings", label: "Earnings", icon: "earnings", permission: "earnings:read", openWhileSuspended: true },
    ],
  },
  {
    title: "Business",
    items: [
      { path: "profile", label: "Business profile", icon: "profile", permission: "settings:write" },
      // Every member may read them; only the owner accepts new wording.
      { path: "agreements", label: "Agreements", icon: "agreements", openWhileSuspended: true },
      { path: "settings", label: "Settings", icon: "settings", permission: ["settings:read", "members:invite"] },
    ],
  },
];

type Member = Pick<Seller, "status" | "permissions">;

/** Whether the member holds the permission, or at least one of a list of them. */
export function sellerHasAny(seller: Pick<Seller, "permissions">, permission: string | string[]) {
  return (Array.isArray(permission) ? permission : [permission]).some(name => seller.permissions.includes(name));
}

/**
 * Whether the member may open a page. A business under review or rejected has only its overview; a suspended
 * business keeps its overview and order history; an approved business opens what the member's permissions allow.
 */
export function sellerCanOpen(seller: Member, item: Pick<SellerNavItem, "path" | "permission" | "openWhileSuspended">) {
  if (item.permission && !sellerHasAny(seller, item.permission)) return false;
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

/**
 * The navigation item for a workspace address, or undefined. The longest matching path wins, so
 * /seller/farm-a/products/new is "Add product" and /seller/farm-a/products/665f1 is "Products".
 */
export function sellerPageFor(pathname: string, slug: string) {
  const prefix = `/seller/${slug}/`;
  if (!pathname.startsWith(prefix)) return undefined;
  const rest = pathname.slice(prefix.length).replace(/\/+$/, "");
  return sellerNavigation.flatMap(section => section.items)
    .filter(item => rest === item.path || rest.startsWith(`${item.path}/`))
    .sort((a, b) => b.path.length - a.path.length)[0];
}

/**
 * The pages of the bar at the bottom of a phone, beside "More" (the full menu): the ones sellers open most.
 * Only pages this member can open.
 */
export function sellerBarPages(seller: Member) {
  const items = sellerNavigation.flatMap(section => section.items);
  return ["overview", "products", "products/new", "orders"].flatMap(path => items.filter(item => item.path === path && sellerCanOpen(seller, item)));
}

/** Whether an address is the product form, which has its own bar of buttons at the bottom. */
export const isProductForm = (pathname: string, slug: string) => pathname.startsWith(`/seller/${slug}/products/`) && !pathname.endsWith("/products/");

/**
 * Whether the business can list and sell now: approved, not paused, and (for a self-registered seller)
 * with its public profile completed. Mirrors availableVendorStatus on the server.
 */
export function sellerReady(seller: Pick<Seller, "status" | "operationalStatus" | "selfService" | "profileCompletedAt">) {
  return seller.status === "approved" && seller.operationalStatus !== "paused" && (!seller.selfService || !!seller.profileCompletedAt);
}
