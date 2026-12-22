/**
 * MobileBottomNav: the tab bar at the bottom of the store on phones: Home, Products, Categories (pages/Categories.tsx),
 * Vendors and Deals. The basket is in the header on phones (layout/Navbar.tsx). Module: components/navbar; rendered by the store layout.
 * Tapping Categories while its page is open closes it: back to the page the shopper came from, or home when they opened
 * it directly. Tapping any other tab of the page already open goes back to its top; other tabs leave scrolling to ScrollMemory.
 * Props: path (the current address).
 */
import {
  HouseIcon, LayoutGridIcon, ListIcon, StoreIcon, TagIcon, XIcon,
  type LucideIcon,
} from "lucide-react";
import type { MouseEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { categoriesPath } from "../../utils/categoryMenu";
import { moveCategories, prepareCategories } from "./categoriesMotion";
import { activeMobileTab } from "./navConfig";
import { useActiveCategory } from "./useMenuCategories";
import "./mobileNavigation.css";

// Tapping the tab of the page already open goes back to its top. A tab for another page is left to ScrollMemory
// (top for a page not seen yet, otherwise where it was left); scrolling here would move the page being left.
function scrollToTop(event: MouseEvent<HTMLAnchorElement>) {
  if (event.currentTarget.pathname !== window.location.pathname) return;
  if (!event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    window.scrollTo({ top: 0, behavior: "instant" });
  }
}

function TabLink({ to, label, icon: Icon, current, count, note, onReach, onClick = scrollToTop }: {
  to: string; label: string; icon: LucideIcon; current?: boolean; count?: number;
  /** Said after the label by screen readers. */
  note?: string;
  /** A finger, pointer or the keyboard has reached the tab, just before a tap. */
  onReach?: () => void;
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  return (
    <Link to={to} className="store-mobile-tab" aria-current={current ? "page" : undefined} onPointerDown={onReach} onFocus={onReach} onClick={onClick}>
      <span className="store-mobile-tab-icon">
        <Icon aria-hidden="true" />
        {!!count && <span className="store-mobile-tab-badge" aria-hidden="true">{count > 99 ? "99+" : count}</span>}
      </span>
      {label}
      {note && <span className="sr-only">, {note}</span>}
      {count !== undefined && <span className="sr-only">, {count} {count === 1 ? "item" : "items"}</span>}
    </Link>
  );
}

export default function MobileBottomNav({ path }: { path: string }) {
  const { search } = useLocation();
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
      <TabLink to="/products" label="Products" icon={LayoutGridIcon} current={active === "products"} />
      {open
        ? <TabLink to="/" label="Categories" icon={XIcon} current note="close" onClick={(event) => move(event, "close", back)} />
        : <TabLink to={to} label="Categories" icon={ListIcon} current={active === "categories"} onReach={() => void prepareCategories()} onClick={(event) => move(event, "open", () => void navigate(to))} />}
      <TabLink to="/vendors" label="Vendors" icon={StoreIcon} current={active === "vendors"} />
      <TabLink to="/deals" label="Deals" icon={TagIcon} current={active === "deals"} />
    </nav>
  );
}
