/**
 * Defines admin navigation and breadcrumbs, including the seller application review queue and (Phase 10) the
 * Vendors Products page, shown to operators with catalogue permission, and (Phase 10 step 4) the Featured page, shown
 * with marketplace:manage, (Phase 10 step 5) the Promotions page, also with marketplace:manage, and (Phase 10 step 6)
 * the Moderation Log, with activity:read. Visibility only: the API enforces access.
 * Seller onboarding redesign: "Seller Applications" is now the review queue of the new onboarding
 * (/admin/seller-applications, and /admin/seller-applications/:id for one application); the older page at
 * /admin/vendors is "Sellers" (approved businesses, and applications made before the redesign).
 * Phase 14 (platform administration): the sidebar follows the marketplace administration layout: Overview, Vendors
 * (Vendors and Vendor Applications), Catalogue, Orders & Delivery, Customers, Marketing, Reports & Analytics,
 * Notifications, and Administration (Marketplace Settings, Administrators & Permissions, Audit Logs, Moderation Log).
 * Selling units (the units of products' selling options) and product types (what a product is, and so which units suit it)
 * are managed under Catalogue, with the categories permission.
 * Pre-orders (every seller's, and GreenFarm's own) are under Orders & Delivery, with the orders permission.
 * Finance (what GreenFarm earns, percentages, paying sellers, refunds and the money settings) needs finance:read.
 * Every operator has a dashboard, with the parts their permissions cover. Rider Payments, where riders' cash is counted, is
 * Finance's, so it sits there though its address starts with /admin/delivery. Each page belongs to one duty
 * (lib/staffJobs.ts); adminMayOpen keeps the others from opening it by its address.
 * Every earlier address still works. New pages: /admin/notifications (notifications:broadcast), /admin/audit-log
 * (activity:read), /admin/administrators (the super admin only) and a seller's page /admin/vendors/:id.
 */
import {
  BadgePercentIcon,
  BellIcon,
  BuildingIcon,
  ReceiptTextIcon,
  HistoryIcon,
  UserCogIcon,
  BoxesIcon,
  CalendarClockIcon,
  BanknoteIcon,
  CoinsIcon,
  HandCoinsIcon,
  PercentIcon,
  SlidersHorizontalIcon,
  Undo2Icon,
  ClipboardCheckIcon,
  FileTextIcon,
  FolderTreeIcon,
  LayoutDashboardIcon,
  MapPinnedIcon,
  PackageIcon,
  RouteIcon,
  ScaleIcon,
  SettingsIcon,
  ShieldCheckIcon,
  ShoppingBagIcon,
  SparklesIcon,
  StoreIcon,
  TagsIcon,
  MegaphoneIcon,
  RocketIcon,
  ScrollTextIcon,
  TrendingUpIcon,
  TriangleAlertIcon,
  TruckIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import { adminCan, type AdminAccount } from "../../../frontApisRoute/auth";
import type { AdminBadgeKey } from "../../../utils/navBadges";

/** badge: the waiting-work count shown beside the link (utils/navBadges.ts), when the operator's duty has one. */
export interface NavItem { to: string; label: string; icon: LucideIcon; end?: boolean; badge?: AdminBadgeKey }
export interface NavSection { title: string; items: NavItem[] }

// Single source for the sidebar, the header breadcrumb and page titles.
export const adminNavigation: NavSection[] = [
  { title: "Overview", items: [{ to: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboardIcon, end: true }] },
  {
    title: "Vendors",
    items: [
      { to: "/admin/vendors", label: "Vendors", icon: StoreIcon },
      { to: "/admin/seller-applications", label: "Vendor Applications", icon: ClipboardCheckIcon, badge: "vendorApplications" },
    ],
  },
  {
    title: "Catalogue",
    items: [
      { to: "/admin/products", label: "Products", icon: PackageIcon },
      { to: "/admin/marketplace/products", label: "Vendors Products", icon: ShieldCheckIcon, badge: "listingsToCheck" },
      { to: "/admin/categories", label: "Categories", icon: FolderTreeIcon },
      { to: "/admin/product-types", label: "Product Types", icon: TagsIcon },
      { to: "/admin/selling-units", label: "Selling Units", icon: ScaleIcon },
      { to: "/admin/inventory", label: "Stock Management", icon: BoxesIcon, end: true },
      { to: "/admin/inventory/low-stock", label: "Low Stock", icon: TriangleAlertIcon, badge: "lowStock" },
    ],
  },
  {
    title: "Orders & Delivery",
    items: [
      { to: "/admin/orders", label: "Orders", icon: ShoppingBagIcon, badge: "ordersToConfirm" },
      { to: "/admin/preorders", label: "Pre-orders", icon: CalendarClockIcon },
      { to: "/admin/delivery/partners", label: "Delivery Partners", icon: TruckIcon },
      { to: "/admin/delivery/applications", label: "Delivery Applications", icon: ClipboardCheckIcon, badge: "pendingApplications" },
      { to: "/admin/delivery/assignments", label: "Delivery Assignments", icon: RouteIcon, badge: "needsRider" },
      { to: "/admin/delivery/rates", label: "Delivery Fee & Rates", icon: MapPinnedIcon },
    ],
  },
  {
    title: "Finance",
    items: [
      { to: "/admin/finance", label: "Money Overview", icon: CoinsIcon, end: true },
      { to: "/admin/finance/percentages", label: "Percentages", icon: PercentIcon },
      { to: "/admin/finance/sellers", label: "Pay Sellers", icon: HandCoinsIcon },
      { to: "/admin/delivery/cash", label: "Rider Payments", icon: BanknoteIcon, badge: "riderPayments" },
      { to: "/admin/finance/refunds", label: "Refunds", icon: Undo2Icon },
      { to: "/admin/finance/brand-payments", label: "Brand Payments", icon: ReceiptTextIcon, badge: "brandPayments" },
      { to: "/admin/finance/settings", label: "Tax & Money Settings", icon: SlidersHorizontalIcon },
    ],
  },
  { title: "Customers", items: [{ to: "/admin/customers", label: "Customers", icon: UsersIcon }] },
  {
    title: "Marketing",
    items: [
      { to: "/admin/marketplace/promotions", label: "Promotions", icon: MegaphoneIcon },
      { to: "/admin/marketplace/boosts", label: "Boosts", icon: RocketIcon },
      { to: "/admin/marketplace/brands", label: "Brand Advertising", icon: BuildingIcon, badge: "brandAdverts" },
      { to: "/admin/marketplace/featured", label: "Featured Sellers", icon: SparklesIcon },
      { to: "/admin/deals", label: "Deals & Discounts", icon: BadgePercentIcon },
    ],
  },
  {
    title: "Reports & Analytics",
    items: [
      { to: "/admin/revenue", label: "Revenue", icon: TrendingUpIcon },
      { to: "/admin/reports", label: "Reports", icon: FileTextIcon },
    ],
  },
  { title: "Notifications", items: [{ to: "/admin/notifications", label: "Notifications", icon: BellIcon }] },
  {
    title: "Administration",
    items: [
      { to: "/admin/settings", label: "Marketplace Settings", icon: SettingsIcon },
      { to: "/admin/administrators", label: "Administrators & Permissions", icon: UserCogIcon },
      { to: "/admin/audit-log", label: "Audit Logs", icon: HistoryIcon },
      { to: "/admin/marketplace/moderation-log", label: "Moderation Log", icon: ScrollTextIcon },
    ],
  },
];

// Pages only the platform super admin may open (the server refuses everyone else).
const SUPER_ADMIN_PAGES = new Set(["/admin/administrators"]);

const pagePermissions: Record<string, string[]> = {
  "/admin/products": ["catalog:read", "catalog:write"],
  "/admin/marketplace/products": ["catalog:read", "catalog:write"],
  "/admin/categories": ["categories:manage"],
  "/admin/product-types": ["categories:manage"],
  "/admin/selling-units": ["categories:manage"],
  "/admin/orders": ["orders:read", "orders:write"],
  "/admin/preorders": ["orders:read", "orders:write"],
  "/admin/customers": ["customers:read", "customers:write"],
  "/admin/seller-applications": ["vendors:read", "vendors:manage"],
  "/admin/vendors": ["vendors:read", "vendors:manage"],
  "/admin/delivery/applications": ["delivery:read", "delivery:write"],
  "/admin/delivery/partners": ["delivery:read", "delivery:write"],
  "/admin/delivery/assignments": ["delivery:read", "delivery:write"],
  "/admin/delivery/cash": ["finance:read", "finance:write"],
  "/admin/delivery/rates": ["delivery:read", "delivery:write"],
  "/admin/finance": ["finance:read", "finance:write"],
  "/admin/finance/percentages": ["finance:read", "finance:write"],
  "/admin/finance/sellers": ["finance:read", "finance:write"],
  "/admin/finance/refunds": ["finance:read", "finance:write"],
  "/admin/finance/brand-payments": ["finance:read", "finance:write"],
  "/admin/finance/settings": ["finance:read", "finance:write"],
  "/admin/inventory": ["catalog:read", "catalog:write"],
  "/admin/inventory/low-stock": ["catalog:read", "catalog:write"],
  "/admin/deals": ["catalog:read", "catalog:write"],
  "/admin/marketplace/featured": ["marketplace:manage"],
  "/admin/marketplace/promotions": ["marketplace:manage"],
  "/admin/marketplace/boosts": ["marketplace:manage"],
  "/admin/marketplace/brands": ["marketplace:manage"],
  "/admin/marketplace/moderation-log": ["activity:read"],
  "/admin/revenue": ["reports:read"],
  "/admin/reports": ["reports:read"],
  "/admin/notifications": ["notifications:broadcast"],
  "/admin/audit-log": ["activity:read"],
};

/** Without marketplace:manage the settings page holds only the person's own account and preferences, so it is named that. */
const ownSettings = (admin: AdminAccount | null) => !!admin && !adminCan(admin, "marketplace:manage");
const MY_SETTINGS = "My Settings";

export function visibleAdminNavigation(admin: AdminAccount | null) {
  return adminNavigation.map(section => ({
    ...section, items: section.items.filter(item => item.to === "/admin/settings" ||
      (item.to === "/admin/dashboard" && !!admin && !admin.mustChangePassword && admin.permissions.length > 0) ||
      (SUPER_ADMIN_PAGES.has(item.to) ? admin?.platformRole === "super-admin" : adminCan(admin, ...(pagePermissions[item.to] ?? []))))
      .map(item => item.to === "/admin/settings" && ownSettings(admin) ? { ...item, label: MY_SETTINGS } : item),
  })).filter(section => section.items.length);
}

/** Whether this person may open an address: their own pages, and any address the menu doesn't know (the server decides). */
export function adminMayOpen(admin: AdminAccount | null, pathname: string) {
  const path = pathname.replace(/\/+$/, "");
  const page = adminNavigation.flatMap(section => section.items.map(item => item.to))
    .filter(to => path === to || path.startsWith(`${to}/`)).sort((a, b) => b.length - a.length)[0];
  return !page || page === "/admin/dashboard" || visibleAdminNavigation(admin).some(section => section.items.some(item => item.to === page));
}

export function adminLanding(admin: AdminAccount) {
  if (admin.mustChangePassword) return "/admin/settings?section=account";
  return visibleAdminNavigation(admin)[0]?.items[0]?.to ?? "/admin/settings?section=account";
}

export interface Crumb { label: string; to?: string }

export function breadcrumbFor(pathname: string, admin: AdminAccount | null = null): Crumb[] {
  const path = pathname.replace(/\/+$/, "") || "/admin";
  if (path === "/admin/settings" && ownSettings(admin)) return [{ label: MY_SETTINGS }];
  if (path === "/admin" || path === "/admin/dashboard") return [{ label: "Overview" }, { label: "Dashboard" }];
  if (path === "/admin/products/new") return [{ label: "Products", to: "/admin/products" }, { label: "Add product" }];
  if (/^\/admin\/products\/[^/]+\/edit$/.test(path)) return [{ label: "Products", to: "/admin/products" }, { label: "Edit product" }];
  if (/^\/admin\/seller-applications\/[^/]+$/.test(path)) return [{ label: "Vendor Applications", to: "/admin/seller-applications" }, { label: "Application" }];
  if (/^\/admin\/vendors\/[^/]+$/.test(path)) return [{ label: "Vendors", to: "/admin/vendors" }, { label: "Vendor" }];
  if (/^\/admin\/finance\/sellers\/[^/]+$/.test(path)) return [{ label: "Pay Sellers", to: "/admin/finance/sellers" }, { label: "Seller" }];
  for (const section of adminNavigation) {
    const item = [...section.items].sort((a, b) => b.to.length - a.to.length)
      .find((entry) => path === entry.to || (!entry.end && path.startsWith(`${entry.to}/`)));
    if (item) return [{ label: section.title }, { label: item.label }];
  }
  return [{ label: "Admin" }];
}
