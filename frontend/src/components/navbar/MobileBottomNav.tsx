/**
 * MobileBottomNav: the tab bar at the bottom of the store on phones: Home, Cart, Categories (pages/Categories.tsx),
 * Wishlist and Account. Module: components/navbar; rendered by the store layout.
 * Badges: items in the basket, saved products, and new notifications on Account (all kept current by their own stores).
 * Account opens the list of account pages (pages/AccountHome.tsx); signed out it is a link to sign in and back.
 * Tapping Categories while its page is open closes it: back to the page the shopper came from, or home when they opened
 * it directly. Tapping any other tab of the page already open goes back to its top; other tabs leave scrolling to ScrollMemory.
 * Props: path (the current address).
 */
import {
  HeartIcon, HouseIcon, ListIcon, ShoppingCartIcon, UserIcon, XIcon,
  type LucideIcon,
} from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useCart } from "../../context/CartContext";
import { useCustomerAuth, type AuthUser } from "../../context/CustomerAuthContext";
import { useWishlist } from "../../context/WishlistContext";
import { noticeVersion, useNotifications } from "../../hooks/useNotifications";
import { categoriesPath } from "../../utils/categoryMenu";
import { signInReturnPath } from "../../utils/customerRedirect";
import { moveCategories, prepareCategories } from "./categoriesMotion";
import { activeMobileTab } from "./navConfig";
import { useActiveCategory } from "./useMenuCategories";
import UserAvatar from "./UserAvatar";
import "./mobileNavigation.css";

// Tapping the tab of the page already open goes back to its top. A tab for another page is left to ScrollMemory
// (top for a page not seen yet, otherwise where it was left); scrolling here would move the page being left.
function scrollToTop(event: MouseEvent<HTMLAnchorElement>) {
  if (event.currentTarget.pathname !== window.location.pathname) return;
  if (!event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    window.scrollTo({ top: 0, behavior: "instant" });
  }
}

function TabLink({ to, state, label, icon: Icon, picture, current, count, note, onReach, onClick = scrollToTop }: {
  to: string; state?: unknown; label: string; icon: LucideIcon; current?: boolean; count?: number;
  /** Shown instead of the icon. */
  picture?: ReactNode;
  /** Said after the label by screen readers, in place of "3 items" when there is a count. */
  note?: string;
  /** A finger, pointer or the keyboard has reached the tab, just before a tap. */
  onReach?: () => void;
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  return (
    <Link to={to} state={state} className="store-mobile-tab" aria-current={current ? "page" : undefined} onPointerDown={onReach} onFocus={onReach} onClick={onClick}>
      <span className="store-mobile-tab-icon">
        {picture ?? <Icon aria-hidden="true" />}
        {!!count && <span className="store-mobile-tab-badge" aria-hidden="true">{count > 99 ? "99+" : count}</span>}
      </span>
      {label}
      {note ? <span className="sr-only">, {note}</span>
        : count !== undefined && <span className="sr-only">, {count} {count === 1 ? "item" : "items"}</span>}
    </Link>
  );
}

/** Signed in: the shopper's photo, and how many notifications are new. */
function AccountTab({ user, current }: { user: AuthUser; current: boolean }) {
  const { unreadCount } = useNotifications("customer", user._id, noticeVersion(user.preferences));
  return <TabLink to="/account" label="Account" icon={UserIcon} current={current} count={unreadCount}
    picture={<UserAvatar name={user.fullName} avatar={user.avatar} className="size-[23px] text-[.625rem]" />}
    note={unreadCount ? `${unreadCount} new ${unreadCount === 1 ? "notification" : "notifications"}` : "signed in"} />;
}

export default function MobileBottomNav({ path }: { path: string }) {
  const location = useLocation();
  const { search } = location;
  const { cartCount } = useCart();
  const { count: saved } = useWishlist();
  const { user, loading, error, retrySession } = useCustomerAuth();
  const navigate = useNavigate();
  const active = activeMobileTab(path, search);
  // From a category's own page, Categories opens on that category.
  const category = useActiveCategory();
  const open = path === "/categories";
  // Opens and closes with a glide (categoriesMotion.ts). A click for a new tab or window is left to the browser.
  const move = (event: MouseEvent<HTMLAnchorElement>, direction: "open" | "close", go: () => void) => {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    moveCategories(direction, go);
  };
  // React Router numbers this visit's pages in the history; above 0 there is one of ours to go back to.
  const back = () => void ((window.history.state as { idx?: number } | null)?.idx ? navigate(-1) : navigate("/"));
  const to = categoriesPath(category);

  return (
    <nav aria-label="Mobile main navigation" className="store-mobile-nav">
      <TabLink to="/" label="Home" icon={HouseIcon} current={active === "home"} />
      <TabLink to="/cart" label="Cart" icon={ShoppingCartIcon} current={active === "cart"} count={cartCount} />
      {open
        ? <TabLink to="/" label="Categories" icon={XIcon} current note="close" onClick={(event) => move(event, "close", back)} />
        : <TabLink to={to} label="Categories" icon={ListIcon} current={active === "categories"} onReach={() => void prepareCategories()} onClick={(event) => move(event, "open", () => void navigate(to))} />}
      <TabLink to="/wishlist" label="Wishlist" icon={HeartIcon} current={active === "wishlist"} count={saved} />
      {/* While the session is checked, or if that failed, the account page sorts it out (it waits, or asks to retry). */}
      {user ? <AccountTab key={user._id} user={user} current={active === "account"} />
        : loading || error ? <TabLink to="/account" label="Account" icon={UserIcon} current={active === "account"} onClick={() => { if (error) retrySession(); }} />
        : <TabLink to="/login" state={{ from: signInReturnPath(location) }} label="Account" icon={UserIcon} note="sign in" />}
    </nav>
  );
}
