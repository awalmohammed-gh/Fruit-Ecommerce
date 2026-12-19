/**
 * Defines admin navigation and breadcrumbs, including the seller application review queue and (Phase 10) the
 * Vendors Products page, shown to operators with catalogue permission, and (Phase 10 step 4) the Featured page, shown
 * with marketplace:manage, (Phase 10 step 5) the Promotions page, also with marketplace:manage, and (Phase 10 step 6)
 * the Moderation Log, with activity:read. Visibility only: the API enforces access.
 * Seller onboarding redesign: "Seller Applications" is now the review queue of the new onboarding
 * (/admin/seller-applications, and /admin/seller-applications/:id for one application); the older page at
 * /admin/vendors is "Sellers" (approved businesses, and applications made before the redesign).
 */
import {
  BadgePercentIcon,
  BoxesIcon,
  ClipboardCheckIcon,
  FileTextIcon,
  FolderTreeIcon,
  LayoutDashboardIcon,
  MapPinnedIcon,
  PackageIcon,
  RouteIcon,
  SettingsIcon,
  ShieldCheckIcon,
  ShoppingBagIcon,
  SparklesIcon,
  StoreIcon,
  MegaphoneIcon,
  ScrollTextIcon,
  TrendingUpIcon,
  TriangleAlertIcon,
  TruckIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import { adminCan, type AdminAccount } from "../../../frontApisRoute/auth";

export interface NavItem { to: string; label: string; icon: LucideIcon; end?: boolean; badge?: "lowStock" | "pendingApplications" | "listingsToCheck" }
export interface NavSection { title: string; items: NavItem[] }

// Single source for the sidebar, the header breadcrumb and page titles.
export const adminNavigation: NavSection[] = [
  { title: "Overview", items: [{ to: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboardIcon, end: true }] },
  {
    title: "Commerce",
    items: [
      { to: "/admin/products", label: "Products", icon: PackageIcon },
      { to: "/admin/marketplace/products", label: "Vendors Products", icon: ShieldCheckIcon, badge: "listingsToCheck" },
      { to: "/admin/categories", label: "Categories", icon: FolderTreeIcon },
      { to: "/admin/orders", label: "Orders", icon: ShoppingBagIcon },
      { to: "/admin/customers", label: "Customers", icon: UsersIcon },
      { to: "/admin/seller-applications", label: "Seller Applications", icon: ClipboardCheckIcon },
      { to: "/admin/vendors", label: "Sellers", icon: StoreIcon },
      { to: "/admin/marketplace/moderation-log", label: "Moderation Log", icon: ScrollTextIcon },
    ],
  },
  {
    title: "Delivery Management",
    items: [
      { to: "/admin/delivery/applications", label: "Delivery Applications", icon: ClipboardCheckIcon, badge: "pendingApplications" },
      { to: "/admin/delivery/partners", label: "Delivery Partners", icon: TruckIcon },
      { to: "/admin/delivery/assignments", label: "Delivery Assignments", icon: RouteIcon },
      { to: "/admin/delivery/rates", label: "Delivery Rates", icon: MapPinnedIcon },
    ],
  },
  {
    title: "Inventory",
    items: [
      { to: "/admin/inventory", label: "Stock Management", icon: BoxesIcon, end: true },
      { to: "/admin/inventory/low-stock", label: "Low Stock", icon: TriangleAlertIcon, badge: "lowStock" },
    ],
  },
  {
    title: "Marketing",
    items: [
      { to: "/admin/deals", label: "Deals & Discounts", icon: BadgePercentIcon },
      { to: "/admin/marketplace/featured", label: "Featured", icon: SparklesIcon },
      { to: "/admin/marketplace/promotions", label: "Promotions", icon: MegaphoneIcon },
    ],
  },
  {
    title: "Business",
    items: [
      { to: "/admin/revenue", label: "Revenue", icon: TrendingUpIcon },
      { to: "/admin/reports", label: "Reports", icon: FileTextIcon },
    ],
  },
  { title: "System", items: [{ to: "/admin/settings", label: "Settings", icon: SettingsIcon }] },
];

const pagePermissions: Record<string, string[]> = {
  "/admin/products": ["catalog:read", "catalog:write"],
  "/admin/marketplace/products": ["catalog:read", "catalog:write"],
  "/admin/categories": ["categories:manage"],
  "/admin/orders": ["orders:read", "orders:write"],
  "/admin/customers": ["customers:read", "customers:write"],
  "/admin/seller-applications": ["vendors:read", "vendors:manage"],
  "/admin/vendors": ["vendors:read", "vendors:manage"],
  "/admin/delivery/applications": ["delivery:read", "delivery:write"],
  "/admin/delivery/partners": ["delivery:read", "delivery:write"],
  "/admin/delivery/assignments": ["delivery:read", "delivery:write"],
  "/admin/delivery/rates": ["delivery:read", "delivery:write"],
  "/admin/inventory": ["catalog:read", "catalog:write"],
  "/admin/inventory/low-stock": ["catalog:read", "catalog:write"],
  "/admin/deals": ["catalog:read", "catalog:write"],
  "/admin/marketplace/featured": ["marketplace:manage"],
  "/admin/marketplace/promotions": ["marketplace:manage"],
  "/admin/marketplace/moderation-log": ["activity:read"],
  "/admin/revenue": ["reports:read"],
  "/admin/reports": ["reports:read"],
};

export function visibleAdminNavigation(admin: AdminAccount | null) {
  return adminNavigation.map(section => ({
    ...section, items: section.items.filter(item => item.to === "/admin/settings" || adminCan(admin, ...(pagePermissions[item.to] ?? []))),
  })).filter(section => section.items.length);
}

export function adminLanding(admin: AdminAccount) {
  if (admin.mustChangePassword) return "/admin/settings?section=account";
  return visibleAdminNavigation(admin)[0]?.items[0]?.to ?? "/admin/settings?section=account";
}

export interface Crumb { label: string; to?: string }

export function breadcrumbFor(pathname: string): Crumb[] {
  const path = pathname.replace(/\/+$/, "") || "/admin";
  if (path === "/admin" || path === "/admin/dashboard") return [{ label: "Overview" }, { label: "Dashboard" }];
  if (path === "/admin/products/new") return [{ label: "Products", to: "/admin/products" }, { label: "Add product" }];
  if (/^\/admin\/products\/[^/]+\/edit$/.test(path)) return [{ label: "Products", to: "/admin/products" }, { label: "Edit product" }];
  if (/^\/admin\/seller-applications\/[^/]+$/.test(path)) return [{ label: "Seller Applications", to: "/admin/seller-applications" }, { label: "Application" }];
  for (const section of adminNavigation) {
    const item = [...section.items].sort((a, b) => b.to.length - a.to.length)
      .find((entry) => path === entry.to || (!entry.end && path.startsWith(`${entry.to}/`)));
    if (item) return [{ label: section.title }, { label: item.label }];
  }
  return [{ label: "Admin" }];
}
