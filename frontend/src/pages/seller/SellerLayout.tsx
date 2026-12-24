/**
 * Seller workspace shell (Phase 9): sidebar navigation, a header with the breadcrumb, and the page area for every
 * address under /seller/:slug. Reuses the admin dashboard's shell styles, theme palette and components, so the
 * seller and admin workspaces look and behave alike, but with GreenFarm Seller Center branding (the sidebar reads
 * "SELLER CENTER" since Seller Center Phase A) and seller-only pages.
 *
 * Module: pages/seller. Route: App.tsx mounts it at /seller/:slug inside CustomerRoute (a signed-in customer
 * account is required) and outside the store layout. Children: SellerOverview, SellerProducts, SellerOrders,
 * SellerAnalytics, SellerBusinessProfile, SellerNotifications and the rest, through SellerPageGate, which shows a "not available" state instead of
 * a page the member's role or the business status doesn't allow.
 * The sidebar is green but not the management one (AdminLayout.module.css .sellerSidebar): lighter, with a cream page
 * marker. It shows the shop's logo, and ends with GreenFarm's phone and email from the store settings (useSellerSupport).
 * On phones and tablets a bar at the bottom (SellerBar) opens the pages sellers use most, and "More" opens the full menu.
 * State: menuOpen (the mobile drawer). Hooks: useCustomerAuth, useResource (sellerApi.mine and the unread count),
 * useParams, useLocation, useAdminTheme("light") to switch the shared palette on while the workspace is open.
 * API: GET /api/vendors/mine (the signed-in user's own memberships with their permissions), and
 * GET /api/vendors/:slug/notifications/unread-count for the Notifications badge, refreshed every minute while the
 * tab is visible (approved and suspended businesses only, which are the ones whose feed is open).
 * Work badges (GET /api/vendors/:slug/badges, approved businesses only, through hooks/useLiveBadges.ts): orders to
 * confirm or pack, late pre-orders and products to restock, on the matching links (components/NavBadge.tsx), each
 * opening its page filtered to those records; on phones a dot on the bar, or on "More" for pages only in the menu.
 * They are counted again every minute, after moving page, and when the unread count goes up (new work comes with a notice).
 * Unread notices and waiting work are kept apart: the Notifications count is unread notices, the others are work.
 * Loading, error and "not your business" states fill the page area; the sidebar waits for the business.
 *
 * Security and vendor isolation: the slug only picks one of the user's own memberships from the server's answer;
 * a slug for any other business shows "unavailable" and makes no workspace call. The backend authorizes each
 * request again (vendorAuth), so hiding pages here is a convenience, never the protection.
 */
import { Fragment, Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useParams,
} from "react-router-dom";
import {
  ArrowUpRightIcon,
  BanknoteIcon,
  BarChart3Icon,
  BellIcon,
  CalendarClockIcon,
  ChevronRightIcon,
  FileCheckIcon,
  LayoutDashboardIcon,
  MailIcon,
  MenuIcon,
  PackageIcon,
  ShoppingBagIcon,
  BoxesIcon,
  PackagePlusIcon,
  PhoneIcon,
  SettingsIcon,
  TagIcon,
  MegaphoneIcon,
  StoreIcon as BusinessIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import StoreIcon from "../../components/brand/StoreIcon";
import Badge, { type Tone } from "../../components/admin/Badge";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  Notice,
} from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import { useCustomerAuth } from "../../context/CustomerAuthContext";
import { useResource } from "../../hooks/useResource";
import { useAdminTheme } from "../../hooks/useAdminTheme";
import { useSellerSupport } from "../../hooks/useSellerSupport";
import { sizedImage } from "../../utils/links";
import {
  sellerApi,
  sellerStatusLabel,
  type Seller,
} from "../../frontApisRoute/vendors";
import {
  isProductForm,
  sellerBarPages,
  sellerPageFor,
  sellerReady,
  visibleSellerNavigation,
  type SellerIcon,
} from "./lib/navigation";
import { SellerGate, SellerWorkspaceProvider, useSellerWorkspace } from "./lib/SellerWorkspace";
import "../admin/adminTheme.css";
import pages from "../admin/pages.module.css";
import shell from "../admin/AdminLayout.module.css";
import NavBadge from "../admin/components/NavBadge";
import { useLiveBadges } from "../../hooks/useLiveBadges";
import { memberLive, sellerLive, useLiveChanges } from "../../hooks/useLiveChanges";
import { sellerBadgeViews, type BadgeView, type SellerBadgeKey } from "../../utils/navBadges";
import bar from "../admin/AdminNavbar.module.css";
import styles from "./SellerLayout.module.css";

const icons: Record<SellerIcon, LucideIcon> = {
  overview: LayoutDashboardIcon,
  notifications: BellIcon,
  products: PackageIcon,
  add: PackagePlusIcon,
  inventory: BoxesIcon,
  orders: ShoppingBagIcon,
  preorders: CalendarClockIcon,
  analytics: BarChart3Icon,
  earnings: BanknoteIcon,
  promotions: TagIcon,
  boosts: MegaphoneIcon,
  profile: BusinessIcon,
  agreements: FileCheckIcon,
  settings: SettingsIcon,
};

/** The business's state in one badge: under review, live, paused, suspended or rejected. */
function statusBadge(seller: Seller): { tone: Tone; label: string } {
  if (seller.status !== "approved")
    return {
      tone: seller.status === "pending" ? "warning" : "danger",
      label: sellerStatusLabel[seller.status],
    };
  if (seller.operationalStatus === "paused")
    return { tone: "warning", label: "Paused" };
  return sellerReady(seller)
    ? { tone: "success", label: "Selling" }
    : { tone: "info", label: "Profile incomplete" };
}

/** The current page, or the "not available" state when the member can't open it (see SellerGate). */
function SellerPageGate() {
  const { pathname } = useLocation();
  const { slug = "" } = useParams();
  const { seller, path } = useSellerWorkspace();
  const page = sellerPageFor(pathname, encodeURIComponent(slug));
  return <>
    {/* Changed wording of the seller agreements, for the owner, on every page but the agreements themselves. */}
    {!!seller.agreementsToAccept && page?.path !== "agreements" && <div style={{ marginBottom: 16 }}>
      <Notice>GreenFarm changed the seller agreement. <Link to={path("agreements")} className={pages.textLink}>Read and accept it</Link></Notice>
    </div>}
    {page ? <SellerGate page={page}><Outlet /></SellerGate> : <Outlet />}
  </>;
}

export default function SellerLayout() {
  const { user } = useCustomerAuth();
  const { slug = "" } = useParams();
  // The shared admin palette is switched on for the workspace only, and restored when leaving it.
  useAdminTheme("light");
  // Same key as the /seller picker, so going between them reuses one request.
  const memberships = useResource(
    user ? `seller-dashboard:${user._id}` : null,
    sellerApi.mine,
    // Only this user's memberships pick the business; another account's are never used.
    user?._id ?? null,
  );
  // GreenFarm approving, suspending or reinstating the business, or changing this member's role, shows within 30 s
  // (the business status is asked for whatever it is, unlike the workspace's own addresses).
  useLiveChanges(memberLive(user?._id), "business", memberships.reload);
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const vendors = memberships.data?.vendors ?? [];
  const seller = vendors.find((vendor) => vendor.slug === slug);
  const feedOpen = !!seller && (seller.status === "approved" || seller.status === "suspended");
  // Scoped to the business: switching businesses never shows the previous one's unread count.
  const unread = useResource(feedOpen ? `seller-unread:${slug}` : null, () => sellerApi.notificationCount(slug), feedOpen ? slug : null);
  const { reload: reloadUnread, update: updateUnread } = unread;
  const setUnread = useCallback((count: number) => updateUnread(() => ({ unreadCount: count })), [updateUnread]);
  // New notices arrive as orders come in: check again every minute while the tab is visible.
  useEffect(() => {
    if (!feedOpen) return;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") reloadUnread(); }, 60_000);
    return () => window.clearInterval(timer);
  }, [feedOpen, reloadUnread]);
  const unreadCount = unread.data?.unreadCount ?? null;
  // Work badges: only an approved business has a workspace to count.
  const counting = !!seller && seller.status === "approved";
  const work = useLiveBadges(counting ? `seller-badges:${slug}` : null, () => sellerApi.badges(slug), counting ? slug : null);
  const { reload: reloadWork } = work;
  // A new or changed order, or a stock change, counts again within seconds (hooks/useLiveChanges.ts).
  useLiveChanges(counting ? sellerLive(slug) : null, counting ? [
    ...(seller.permissions.includes("orders:read") ? ["orders" as const] : []),
    ...(seller.permissions.includes("catalog:read") ? ["products" as const] : []),
  ] : [], reloadWork);
  // More unread notices usually means new orders or other work: count again at once.
  const lastUnread = useRef(unreadCount);
  useEffect(() => {
    const before = lastUnread.current;
    lastUnread.current = unreadCount;
    if (counting && before !== null && unreadCount !== null && unreadCount > before) reloadWork();
  }, [unreadCount, counting, reloadWork]);
  const badges = sellerBadgeViews(work.counts?.badges ?? null, `/seller/${encodeURIComponent(slug)}`);

  let content;
  if (!memberships.data && (memberships.loading || !user))
    content = (
      <div className={shell.contentLoading}>
        <LoadingState label="Loading your business" />
      </div>
    );
  else if (!memberships.data)
    content = (
      <ErrorState
        message={memberships.error ?? "Unable to load your business"}
        onRetry={memberships.reload}
      />
    );
  else if (!seller)
    content = (
      <EmptyState
        icon={BusinessIcon}
        title="This business is unavailable for your account"
        text="It may have been removed, or your access was changed."
        action={
          <Link to="/seller" className={`${ui.button} ${ui.secondary}`}>
            View your businesses
          </Link>
        }
      />
    );
  else
    content = (
      // Keyed by business and status: a status change (e.g. approval) resets every page's local state.
      <SellerWorkspaceProvider
        key={`${seller.slug}:${seller.status}`}
        seller={seller}
        reload={memberships.reload}
        unread={unreadCount}
        setUnread={setUnread}
      >
        <Suspense
          fallback={
            <div className={shell.contentLoading}>
              <LoadingState label="Loading" />
            </div>
          }
        >
          <SellerPageGate />
        </Suspense>
      </SellerWorkspaceProvider>
    );

  return (
    <div className={`${shell.shell} ${shell.sellerSidebar}`}>
      <SellerSidebar
        seller={seller}
        unread={unreadCount}
        badges={badges}
        businesses={vendors.length}
        open={menuOpen}
        onClose={closeMenu}
      />
      <div className={shell.main}>
        <SellerHeader
          seller={seller}
          menuOpen={menuOpen}
          onOpenMenu={() => setMenuOpen(true)}
        />
        <main className={shell.content}>{content}</main>
        {seller && <SellerBar seller={seller} unread={unreadCount} badges={badges} menuOpen={menuOpen} onOpenMenu={() => setMenuOpen(true)} />}
      </div>
    </div>
  );
}

/**
 * Sidebar. Props: seller (undefined while loading), unread (the Notifications badge), badges (waiting work, by menu
 * icon), businesses (how many the user belongs to), open, onClose.
 */
function SellerSidebar({
  seller,
  unread,
  badges,
  businesses,
  open,
  onClose,
}: {
  seller?: Seller;
  unread: number | null;
  badges: Partial<Record<SellerBadgeKey, BadgeView>>;
  businesses: number;
  open: boolean;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  const support = useSellerSupport();
  const { pathname } = useLocation();
  const current = seller ? sellerPageFor(pathname, encodeURIComponent(seller.slug)) : undefined;
  const status = seller && statusBadge(seller);
  const base = seller
    ? `/seller/${encodeURIComponent(seller.slug)}`
    : "/seller";
  return (
    <>
      {open && (
        <button
          type="button"
          className={shell.scrim}
          aria-label="Close menu"
          onClick={onClose}
        />
      )}
      <aside
        id="seller-sidebar"
        className={`${shell.sidebar} ${open ? shell.sidebarOpen : ""}`}
        aria-label="Seller workspace"
      >
        <div className={shell.brandRow}>
          <Link
            to={`${base}${seller ? "/overview" : ""}`}
            className={shell.brand}
            onClick={onClose}
            aria-label="GreenFarm Seller Center workspace"
          >
            <StoreIcon size={34} tile />
            <span>
              Green<strong>Farm</strong>
              <span className={shell.brandLabel}>SELLER CENTER</span>
            </span>
          </Link>
          <button
            type="button"
            className={`${ui.iconButton} ${shell.closeButton}`}
            onClick={onClose}
            aria-label="Close menu"
          >
            <XIcon aria-hidden="true" />
          </button>
        </div>
        <nav className={shell.nav} aria-label="Seller sections">
          {seller && status && (
            <div className={styles.business}>
              <span className={styles.businessLogo} aria-hidden="true">
                {seller.logo ? <img src={sizedImage(seller.logo, 80)} alt="" width={40} height={40} /> : <BusinessIcon />}
              </span>
              <div className={styles.businessText}>
                <span className={styles.businessName} title={seller.name}>
                  {seller.name}
                </span>
                <div className={styles.businessMeta}>
                  <Badge tone={status.tone}>{status.label}</Badge>
                  {businesses > 1 && (
                    <Link
                      to="/seller"
                      className={styles.switchLink}
                      onClick={onClose}
                    >
                      Switch business
                    </Link>
                  )}
                </div>
              </div>
            </div>
          )}
          {seller &&
            visibleSellerNavigation(seller).map((section) => (
              <div key={section.title} className={shell.section}>
                <p className={shell.sectionTitle}>{section.title}</p>
                {section.items.map((item) => {
                  const Icon = icons[item.icon];
                  const badge = badges[item.icon as SellerBadgeKey];
                  return (
                    <NavLink
                      key={item.path}
                      // With waiting work the link opens its page filtered to it.
                      to={badge?.to ?? `${base}/${item.path}`}
                      title={item.label}
                      onClick={onClose}
                      // The page the address belongs to (longest match), so Add product doesn't also light up Products.
                      aria-current={item === current ? "page" : undefined}
                      className={`${shell.link} ${item === current ? shell.active : ""}`}
                    >
                      <Icon aria-hidden="true" />
                      <span className={shell.linkLabel}>{item.label}</span>
                      {item.icon === "notifications" && !!unread && (
                        <span className={shell.linkBadge} aria-label={`${unread} unread`}>{unread > 99 ? "99+" : unread}</span>
                      )}
                      {badge && <NavBadge badge={badge} />}
                    </NavLink>
                  );
                })}
              </div>
            ))}
          <section className={styles.help} aria-labelledby="seller-help">
            <h2 id="seller-help">Need help?</h2>
            <p>Talk to GreenFarm about your shop.</p>
            <div className={styles.helpLinks}>
              <a href={support.phoneHref} title={support.phone}><PhoneIcon aria-hidden="true" /> Call</a>
              <a href={`mailto:${support.email}`} title={support.email}><MailIcon aria-hidden="true" /> Email</a>
            </div>
          </section>
        </nav>
        <div className={shell.sidebarFooter}>
          {seller && sellerReady(seller) && (
            <Link
              to={`/vendors/${encodeURIComponent(seller.slug)}`}
              className={shell.storeLink}
              title="Your public seller page"
            >
              <span>Your public page</span>
              <ArrowUpRightIcon aria-hidden="true" />
            </Link>
          )}
          <Link
            to="/"
            className={shell.storeLink}
            title="Back to the GreenFarm store"
          >
            <span>Back to the store</span>
            <ArrowUpRightIcon aria-hidden="true" />
          </Link>
        </div>
      </aside>
    </>
  );
}

/**
 * The bar at the bottom of a phone or tablet. Props as SellerHeader's, and unread (a dot on More, where Notifications
 * is). It takes its own room at the end of the page, so it never covers anything. The product form has its own buttons
 * there, so this bar gives way to them.
 */
function SellerBar({ seller, unread, badges, menuOpen, onOpenMenu }: { seller: Seller; unread: number | null; badges: Partial<Record<SellerBadgeKey, BadgeView>>; menuOpen: boolean; onOpenMenu: () => void }) {
  const { pathname } = useLocation();
  const slug = encodeURIComponent(seller.slug);
  if (isProductForm(pathname, slug)) return null;
  const current = sellerPageFor(pathname, slug);
  const pages = sellerBarPages(seller);
  const elsewhere = !!current && !pages.includes(current);
  // Work on pages that are only in the full menu shows as a dot on "More".
  const menuOnly = (Object.keys(badges) as SellerBadgeKey[]).filter((key) => !pages.some((item) => item.icon === key)).map((key) => badges[key]!);
  const moreDot = menuOnly.length ? (menuOnly.some((badge) => badge.urgent) ? "urgent" : "calm") : unread ? "urgent" : null;
  const moreLabel = ["More", ...(unread ? [`${unread} unread notifications`] : []), ...menuOnly.map((badge) => badge.label)].join(", ");
  return (
    <nav className={styles.bar} aria-label="Main pages">
      {pages.map((item) => {
        const Icon = icons[item.icon];
        const badge = badges[item.icon as SellerBadgeKey];
        const label = item.icon === "add" ? "Add" : item.label;
        return (
          <Link key={item.path} to={badge?.to ?? `/seller/${slug}/${item.path}`} className={styles.barItem} aria-current={item === current ? "page" : undefined}
            aria-label={badge ? `${label}, ${badge.label}` : undefined}>
            <span className={styles.barIcon}><Icon aria-hidden="true" />{badge && <span className={`${styles.barDot} ${badge.urgent ? "" : styles.barDotCalm}`} aria-hidden="true" />}</span>
            {label}
          </Link>
        );
      })}
      <button type="button" className={styles.barItem} data-current={elsewhere || undefined} onClick={onOpenMenu} aria-expanded={menuOpen} aria-controls="seller-sidebar"
        aria-label={moreLabel}>
        <span className={styles.barIcon}><MenuIcon aria-hidden="true" />{moreDot && <span className={`${styles.barDot} ${moreDot === "calm" ? styles.barDotCalm : ""}`} aria-hidden="true" />}</span>
        More
      </button>
    </nav>
  );
}

/** Header with the menu button (small screens) and the breadcrumb: business name, then the current page. */
function SellerHeader({
  seller,
  menuOpen,
  onOpenMenu,
}: {
  seller?: Seller;
  menuOpen: boolean;
  onOpenMenu: () => void;
}) {
  const { pathname } = useLocation();
  const page = seller
    ? sellerPageFor(pathname, encodeURIComponent(seller.slug))
    : undefined;
  // One order's own page: "Orders" leads back to the list.
  const inOrder = page?.path === "orders" && /\/orders\/[^/]+\/?$/.test(pathname);
  const crumbs = [
    {
      label: seller?.name ?? "Seller workspace",
      to: seller
        ? `/seller/${encodeURIComponent(seller.slug)}/overview`
        : "/seller",
    },
    ...(page ? [{ label: page.label, to: inOrder ? `/seller/${encodeURIComponent(seller!.slug)}/orders` : undefined }] : []),
    ...(inOrder ? [{ label: "Order details", to: undefined }] : []),
  ];
  return (
    <header className={bar.header}>
      <button
        type="button"
        className={`${ui.iconButton} ${bar.menuButton}`}
        onClick={onOpenMenu}
        aria-label="Open menu"
        aria-expanded={menuOpen}
        aria-controls="seller-sidebar"
      >
        <MenuIcon aria-hidden="true" />
      </button>
      <nav aria-label="Breadcrumb" className={bar.breadcrumb}>
        <ol>
          {crumbs.map((crumb, index) => {
            const last = index === crumbs.length - 1;
            return (
              <Fragment key={crumb.label}>
                {index > 0 && (
                  <li aria-hidden="true" className={bar.crumbSeparator}>
                    <ChevronRightIcon size={14} />
                  </li>
                )}
                <li
                  className={last ? bar.crumbCurrent : bar.crumb}
                  aria-current={last ? "page" : undefined}
                >
                  {!last && crumb.to ? (
                    <Link to={crumb.to}>{crumb.label}</Link>
                  ) : (
                    crumb.label
                  )}
                </li>
              </Fragment>
            );
          })}
        </ol>
      </nav>
      <div className={styles.headerActions}>
        <Link
          to="/seller"
          className={`${ui.button} ${ui.ghost} ${ui.small} ${styles.hideSmall}`}
        >
          Your businesses
        </Link>
      </div>
    </header>
  );
}
