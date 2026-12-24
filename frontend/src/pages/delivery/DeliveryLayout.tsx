/**
 * DeliveryLayout: the delivery partner portal shell (dashboard layout): sidebar, header with the notification bell and
 * account menu, and the page area for every /delivery-partner page that needs a signed-in partner. Module: pages/delivery.
 * usePartner() gives pages the signed-in partner (PartnerAuthContext) through the outlet context.
 * Signed out, the partner goes back to the sign-in page. While the account loads only the content area waits, so a
 * page never shows before its partner is known. The server checks the partner's session on every request.
 * Badge: deliveries given to this rider and not yet accepted (GET /api/delivery/badges, kept current by
 * hooks/useLiveBadges.ts) on Deliveries in the sidebar (a dot when it is collapsed) and the phone navigation;
 * while there are some, the link opens the list on "To accept".
 * Live location sharing (components/Delivery/useLocationShare.ts) goes on across these pages and ends here, when the
 * rider signs out, another rider signs in, or the workspace is left.
 */
import { Suspense, useEffect, useState } from "react";
import NotificationBell from "../../components/notifications/NotificationBell";
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate, useOutletContext } from "react-router-dom";
import { Wallet, HistoryIcon, HomeIcon, LogOutIcon, PanelLeftCloseIcon, PanelLeftOpenIcon, TruckIcon, UserIcon } from "lucide-react";
import StoreIcon from "../../components/brand/StoreIcon";
import toast from "../../components/toast/toast";
import type { PartnerApplication, PartnerProfileInput } from "../../frontApisRoute/delivery";
import { usePartnerAuth } from "../../context/PartnerAuthContext";
import Loading from "../../components/card/Loading";
import { deliveryApi } from "../../frontApisRoute/delivery";
import { stopLocationShare } from "../../components/Delivery/useLocationShare";
import KeepLocationOn from "./KeepLocationOn";
import { useLiveBadges } from "../../hooks/useLiveBadges";
import { riderLive, useLiveChanges } from "../../hooks/useLiveChanges";
import { useConnection } from "../../pwa/connection";
import { compactCount, riderBadgeView } from "../../utils/navBadges";

/**
 * Every workspace page, in one place: navigation, page title and description, and how wide the page may get.
 * "wide" pages (lists of cards) use the whole content area; the others stay at a comfortable reading width.
 */
const pages = [
  { to: "/delivery-partner/dashboard", label: "Dashboard", short: "Home", icon: HomeIcon, description: "Your delivery overview for today. Manage your current delivery and next steps.", wide: true },
  { to: "/delivery-partner/deliveries", label: "Deliveries", short: "Deliveries", icon: TruckIcon, description: "Manage and complete your assigned orders.", wide: true },
  { to: "/delivery-partner/history", label: "Delivery History", short: "History", icon: HistoryIcon, description: "Deliveries you've finished, newest first.", wide: true },
  { to: "/delivery-partner/earnings", label: "Earnings", short: "Earnings", icon: Wallet, description: "Your share of delivery fees for orders completed today.", wide: true },
  { to: "/delivery-partner/profile", label: "Profile", short: "Profile", icon: UserIcon, description: "Keep your contact details current so GreenFarm can reach you.", wide: true },
];
/** The sidebar starts with the work; the phone's menu starts with Home, like the shop's. */
const sidebarPages = [pages[1]!, pages[0]!, ...pages.slice(2)];
const DETAIL_PAGE = { label: "Delivery details", description: "Where to go, who to call and the next step.", wide: true };
const pageFor = (pathname: string) => (/\/deliveries\/[^/]+\/?$/.test(pathname) ? DETAIL_PAGE : pages.find((page) => pathname.startsWith(page.to)) ?? pages[0]!);

// Header and content share this container, so they always line up.
const CONTAINER = "w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8";
const DASHBOARD_CONTAINER = "w-full max-w-[96rem] mx-auto px-4 sm:px-6 xl:px-6";
const QUEUE_CONTAINER = "w-full max-w-[100rem] mx-auto px-4 sm:px-5";
const SIDEBAR_KEY = "greenfarm.driver.sidebar";
const readCollapsed = () => { try { return localStorage.getItem(SIDEBAR_KEY) === "collapsed"; } catch { return false; } };

interface PartnerContext { locationSlot: HTMLDivElement | null; partner: PartnerApplication; updateProfile: (input: PartnerProfileInput) => Promise<string> }
// eslint-disable-next-line react-refresh/only-export-components
export const usePartner = () => useOutletContext<PartnerContext>();

function Brand({ compact = false, onGreen = false }: { compact?: boolean; onGreen?: boolean }) {
  return (
    <Link to="/delivery-partner/dashboard" className="flex items-center gap-2.5 min-w-0" aria-label="GreenFarm driver workspace">
      <StoreIcon size={onGreen ? 42 : 36} />
      {!compact && (
        <span className={`leading-tight min-w-0 ${onGreen ? "text-white" : "text-app-green"}`}>
          <span className={`block text-ui-card font-semibold ${onGreen ? "" : "truncate max-[22.5rem]:hidden"}`}>GreenFarm</span>
          <span className={`block text-ui-caption font-semibold tracking-widest whitespace-nowrap max-[27rem]:hidden ${onGreen ? "text-white/85" : "text-app-text-light"}`}>DRIVER WORKSPACE</span>
        </span>
      )}
    </Link>
  );
}

/**
 * Driver workspace shell: sidebar + main area (header, then page content).
 * The page itself scrolls; the sidebar stays put. Pages only render their content: titles, padding and
 * offsets for the header and phone navigation all live here.
 */
export default function DeliveryLayout() {
  const [locationSlot, setLocationSlot] = useState<HTMLDivElement | null>(null);
  const connection = useConnection();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { partner, loading, error, logout, refresh, updateProfile } = usePartnerAuth();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const work = useLiveBadges(partner ? `rider-badges:${partner._id}` : null, deliveryApi.badges, partner?._id ?? null);
  // A delivery given to this rider counts within seconds, not at the next minute.
  useLiveChanges(riderLive(partner?._id), "deliveries", work.reload);
  const toAccept = riderBadgeView(work.counts?.badges ?? null);
  useEffect(() => stopLocationShare, [partner?._id]);
  // Only the deliveries link carries the count, and opens on the deliveries to accept.
  const badgeFor = (to: string) => (to === pages[1]!.to ? toAccept : undefined);

  // Signed out (and nothing left to check): back to the sign-in page.
  if (!partner && !loading && !error) return <Navigate to="/delivery-partner/login" replace />;

  const page = pageFor(pathname);
  const dashboard = page === pages[0];
  const queue = page === pages[1];
  const container = dashboard ? DASHBOARD_CONTAINER : queue ? QUEUE_CONTAINER : CONTAINER;
  // While the account loads on a refresh, the sidebar, header and bottom navigation already show;
  // only the content area waits (and shows a problem there if the account can't be loaded).
  const initial = partner ? partner.fullName.charAt(0).toUpperCase() : "";
  const placeholder = <span className="block h-3 w-24 rounded-full bg-app-green/10 animate-pulse" aria-hidden="true" />;
  const toggleSidebar = () => {
    setCollapsed((value) => {
      try { localStorage.setItem(SIDEBAR_KEY, value ? "open" : "collapsed"); } catch { /* remembered for this visit only */ }
      return !value;
    });
  };
  const signOut = async () => {
    try {
      await logout();
      navigate("/delivery-partner/login", { replace: true });
    } catch {
      toast.error("Couldn't reach the server. Please try again.");
    }
  };

  return (
    <div className={`min-h-dvh lg:flex ${dashboard ? "bg-[#fafbf9]" : queue ? "bg-[#f7f8f6]" : "bg-app-cream"}`}>
      {/* Desktop sidebar: part of the flex row (not fixed), so the main area always gets exactly the width that's left. */}
      <aside className={`hidden lg:flex lg:flex-col shrink-0 h-dvh sticky top-0 overflow-y-auto bg-[#002719] pt-4 pb-0 transition-[width] duration-200 ${collapsed ? "w-19 px-3" : "w-56 xl:w-64 px-3"}`}>
        <div className={collapsed ? "flex justify-center" : "px-2 pt-1"}><Brand compact={collapsed} onGreen /></div>
        <nav aria-label="Driver workspace" className="my-10 space-y-1">
          {sidebarPages.map(({ to, label, icon: Icon }) => {
            const badge = badgeFor(to);
            const named = badge ? `${label}, ${badge.label}` : label;
            return (
              <NavLink key={to} to={badge?.to ?? to} title={collapsed ? named : undefined} aria-label={collapsed || badge ? named : undefined}
                className={({ isActive }) => `relative flex items-center gap-4 min-h-13 rounded-xl text-ui-nav font-semibold py-2 ${collapsed ? "justify-center" : "px-4"} ${isActive ? "bg-linear-to-r from-[#17813f] to-[#0f5f2e] text-white" : "text-white/90 hover:bg-white/10 hover:text-white"}`}>
                <Icon className="size-5 shrink-0" aria-hidden="true" />{!collapsed && label}
                {/* Amber, like the admin and seller badges for work that waits on this person. */}
                {badge && (collapsed
                  ? <span className="absolute top-2.5 right-3 size-2.5 rounded-full bg-amber-400 ring-2 ring-[#0e301f]" aria-hidden="true" />
                  : <span className="ml-auto min-w-6 h-6 px-1.5 rounded-full bg-[#ffe9bd] text-[#7a4300] text-ui-caption font-bold leading-6 text-center tabular-nums" aria-hidden="true">{compactCount(badge.count)}</span>)}
              </NavLink>
            );
          })}
        </nav>
        {/* The rider's name and role each on one line: the name gets the card's full width, with sign out below it
            (side by side, the narrow sidebar left too little room and both wrapped). */}
        {collapsed ? (
          <div className="mt-auto border border-white/20 rounded-xl flex flex-col items-center gap-3 px-1 py-3">
            <span className="size-9 rounded-full bg-[#eff3df] text-app-green font-semibold flex-center shrink-0" aria-hidden="true">{initial}</span>
            <button type="button" onClick={signOut} aria-label="Sign out" title="Sign out" className="grid size-10 shrink-0 place-items-center text-white/90 hover:text-white hover:bg-white/10 rounded-lg"><LogOutIcon className="size-4" /></button>
          </div>
        ) : (
          <div className="mt-auto border border-white/20 rounded-xl p-2.5 space-y-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="size-8 rounded-full bg-[#eff3df] text-app-green font-semibold flex-center shrink-0" aria-hidden="true">{initial}</span>
              <div className="min-w-0 flex-1">
                <div className="text-ui-body font-semibold text-white truncate" title={partner?.fullName}>{partner ? partner.fullName : placeholder}</div>
                <p className="text-ui-caption text-white/85 truncate">Delivery partner</p>
                <p className="mt-1 flex items-center gap-2 text-xs font-medium text-white"><span className={`size-2 rounded-full ${connection === "online" ? "bg-green-400" : "bg-amber-400"}`} />{connection === "online" ? "Online" : "Offline"}</p>
              </div>
            </div>
            <button type="button" onClick={signOut} className="flex w-full min-h-10 items-center justify-center gap-2 rounded-lg border border-white/15 text-ui-button font-medium text-white/90 hover:text-white hover:bg-white/10">
              <LogOutIcon className="size-4" aria-hidden="true" />Sign out
            </button>
          </div>
        )}
        {!collapsed && <img src="/content/rider-sidebar.webp" alt="" className="w-full h-auto max-h-[12vh] object-cover object-bottom mt-2" />}
      </aside>

      {/* min-w-0 lets the main area shrink below its content's width, so wide content can't push past the sidebar. */}
      <div className="flex-1 min-w-0 flex flex-col min-h-dvh">
        <header className={`sticky top-0 z-30 backdrop-blur border-b border-app-border bg-white/95`}>
          <div className={`${container} flex items-center gap-3 ${dashboard ? "min-h-14" : queue ? "min-h-15" : "min-h-14"}`}>
            <div className="lg:hidden min-w-0"><Brand /></div>
            <button type="button" onClick={toggleSidebar} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-pressed={collapsed}
              className="hidden lg:inline-flex -ml-2.5 p-2.5 text-zinc-500 hover:text-app-green hover:bg-app-cream rounded-lg">
              {collapsed ? <PanelLeftOpenIcon className="size-5" aria-hidden="true" /> : <PanelLeftCloseIcon className="size-5" aria-hidden="true" />}
            </button>
            <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2 lg:gap-4">
              {(dashboard || queue) && <div ref={setLocationSlot} />}
              {partner && <NotificationBell key={partner._id} account="partner" ownerId={partner._id} indicator={dashboard || queue ? "dot" : "count"} />}
              {dashboard && <span className="hidden sm:block h-6 w-px bg-[#d7d0c7]" aria-hidden="true" />}
              <Link to="/delivery-partner/profile" className="flex min-h-10 min-w-10 items-center justify-center gap-2 lg:gap-4 rounded-full pr-1" aria-label="My profile">
                <span className="hidden sm:block text-ui-nav font-medium text-zinc-700">{partner ? partner.fullName.split(" ")[0] : placeholder}</span>
                <span className={`${dashboard || queue ? "size-9" : "size-8"} rounded-full text-white text-ui-body font-semibold flex-center ${partner ? "bg-[#0e301f]" : "bg-app-green/10 animate-pulse"}`} aria-hidden="true">{initial}</span>
              </Link>
              <button type="button" onClick={signOut} aria-label="Sign out" title="Sign out" className="lg:hidden p-2.5 text-zinc-500 hover:text-red-600 hover:bg-red-50 rounded-xl"><LogOutIcon className="size-5" /></button>
            </div>
          </div>
        </header>

        {/* The one content shell for every page. pb-28 on phones keeps content clear of the bottom navigation. */}
        <main className={`${container} flex-1 ${dashboard ? "pt-0" : "pt-6"} pb-28 lg:pb-10 wrap-break-word ${partner ? "" : "flex flex-col"}`}>
          {/* The dashboard and Deliveries load the rider's deliveries themselves, and keep the location on with them. */}
          {partner && !dashboard && !queue && <KeepLocationOn ownerId={partner._id} />}
          {partner ? (
            <div className={page.wide ? "" : "max-w-3xl"}>
              {/* The dashboard has its own greeting heading; the assigned deliveries page has its own too. */}
              {!queue && !dashboard && <div className="mb-5">
                <h1 className="text-ui-page text-[#0e301f] tracking-tight">{page.label}</h1>
                <p className="text-ui-body text-app-text-light mt-0.5">{page.description}</p>
              </div>}
              <Suspense fallback={<Loading fill label="Loading" />}>
                <Outlet context={{ partner, updateProfile, locationSlot } satisfies PartnerContext} />
              </Suspense>
            </div>
          ) : loading ? <Loading fill label="Opening your workspace" /> : (
            <div role="alert" className="flex-1 flex flex-col items-center justify-center gap-3 text-center">
              <p className="font-semibold text-zinc-800">We couldn't open your workspace</p>
              <p className="text-ui-body text-app-text-light">{error}</p>
              <button type="button" onClick={refresh} className="px-5 py-2.5 bg-app-green text-white text-ui-button font-medium rounded-xl">Try again</button>
            </div>
          )}
        </main>
      </div>

      {/* Phones and tablets: thumb-reachable bottom navigation instead of the sidebar */}
      <nav aria-label="Driver workspace" className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-app-border grid grid-cols-5 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
        {pages.map(({ to, short, icon: Icon }) => {
          const badge = badgeFor(to);
          return (
            <NavLink key={to} to={badge?.to ?? to} aria-label={badge ? `${short}, ${badge.label}` : undefined} className={({ isActive }) => `flex flex-col items-center justify-center gap-1 h-16 text-ui-nav font-medium ${isActive ? "text-app-green" : "text-zinc-500"}`}>
              {({ isActive }) => (
                <>
                  <span className={`relative px-4 py-1 rounded-full ${isActive ? "bg-app-green/10" : ""}`}>
                    <Icon className="size-5" aria-hidden="true" />
                    {badge && <span className="absolute -top-1 right-1 min-w-4.5 h-4.5 px-1 rounded-full bg-amber-500 text-white text-[0.6875rem] font-bold leading-4.5 text-center tabular-nums ring-2 ring-white" aria-hidden="true">{compactCount(badge.count)}</span>}
                  </span>
                  {short}
                </>
              )}
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
