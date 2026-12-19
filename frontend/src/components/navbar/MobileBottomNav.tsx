/**
 * MobileBottomNav: the tab bar at the bottom of the store on phones: Home, Categories (a sheet of categories), Deals,
 * Cart (with the item count) and Account. Module: components/navbar; rendered by the store layout.
 * Tapping the tab of the page already open goes back to its top; other tabs leave scrolling to ScrollMemory.
 * Props: path (the current address). Hooks: useCart, useMenuCategoryResource, useActiveCategory.
 */
import {
  HouseIcon, LayoutGridIcon, ListIcon, ShoppingBasketIcon, ShoppingCartIcon, TagIcon, XIcon,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { useCart } from "../../context/CartContext";
import { sizedImage } from "../../utils/links";
import { activeMobileTab, phoneViewport } from "./navConfig";
import { useActiveCategory, useMenuCategoryResource } from "./useMenuCategories";
import "./mobileNavigation.css";

// Tapping the tab of the page already open goes back to its top. A tab for another page is left to ScrollMemory
// (top for a page not seen yet, otherwise where it was left); scrolling here would move the page being left.
function scrollToTop(event: MouseEvent<HTMLAnchorElement>) {
  if (event.currentTarget.pathname !== window.location.pathname) return;
  if (!event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    window.scrollTo({ top: 0, behavior: "instant" });
  }
}

function TabLink({ to, label, icon: Icon, current, count }: {
  to: string; label: string; icon: LucideIcon; current?: boolean; count?: number;
}) {
  return (
    <Link to={to} className="store-mobile-tab" aria-current={current ? "page" : undefined} onClick={scrollToTop}>
      <span className="store-mobile-tab-icon">
        <Icon aria-hidden="true" />
        {!!count && <span className="store-mobile-tab-badge" aria-hidden="true">{count > 99 ? "99+" : count}</span>}
      </span>
      {label}
      {count !== undefined && <span className="sr-only">, {count} {count === 1 ? "item" : "items"}</span>}
    </Link>
  );
}

function MobileSheet({ id, title, close, children }: {
  id: string; title: string; close: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const phone = window.matchMedia(phoneViewport);
    if (!phone.matches) return;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    const dismissOnResize = () => { if (!phone.matches) close(); };
    dialog.showModal();
    document.body.style.overflow = "hidden";
    phone.addEventListener("change", dismissOnResize);
    return () => {
      phone.removeEventListener("change", dismissOnResize);
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [close]);

  return (
    <dialog ref={ref} id={id} className="store-mobile-sheet" aria-labelledby={`${id}-title`}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const { top, bottom, left, right } = event.currentTarget.getBoundingClientRect();
        if (event.clientY < top || event.clientY > bottom || event.clientX < left || event.clientX > right) close();
      }}>
      <header className="store-mobile-sheet-header">
        <h2 id={`${id}-title`}>{title}</h2>
        <button type="button" onClick={close} aria-label={`Close ${title.toLowerCase()}`}><XIcon size={20} aria-hidden="true" /></button>
      </header>
      <div className="store-mobile-sheet-content">{children}</div>
    </dialog>
  );
}

function CategoryLinks({ close }: { close: () => void }) {
  const activeSlug = useActiveCategory();
  const { categories, loading, error, reload } = useMenuCategoryResource(true);
  return (
    <>
      {loading && !categories.length && <p className="store-mobile-sheet-message" role="status">Loading categories…</p>}
      {error && <div className="store-mobile-sheet-message" role="status">
        Categories are unavailable. <button type="button" className="underline" onClick={reload}>Retry</button>
      </div>}
      {!loading && !error && !categories.length && <p className="store-mobile-sheet-message">No categories are available.</p>}
      <ul className="store-mobile-category-list">
        {categories.map(({ slug, name, photo }) => (
          <li key={slug}>
            <Link to={`/category/${encodeURIComponent(slug)}`} className="store-mobile-sheet-link"
              aria-current={activeSlug === slug ? "page" : undefined} onClick={(event) => { close(); scrollToTop(event); }}>
              <span className="store-mobile-category-photo" aria-hidden="true">
                {photo ? <img src={sizedImage(photo, 96)} alt="" width={36} height={36} loading="lazy" /> : <ShoppingBasketIcon size={18} />}
              </span>
              <span>{name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function MobileBottomNav({ path }: { path: string }) {
  const { search, key } = useLocation();
  const { cartCount } = useCart();
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  if (openedAt !== null && openedAt !== key) setOpenedAt(null);
  const open = openedAt === key;
  const close = useCallback(() => setOpenedAt(null), []);
  const sheetId = useId();
  const active = activeMobileTab(path, search);

  return (
    <>
      <nav aria-label="Mobile main navigation" className="store-mobile-nav">
        <TabLink to="/" label="Home" icon={HouseIcon} current={active === "home"} />
        <TabLink to="/products" label="Products" icon={LayoutGridIcon} current={active === "products"} />
        <button type="button" className="store-mobile-tab" onClick={() => setOpenedAt(key)}
          aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? sheetId : undefined}
          aria-current={active === "categories" ? "location" : undefined}>
          <span className="store-mobile-tab-icon"><ListIcon aria-hidden="true" /></span>Categories
        </button>
        <TabLink to="/cart" label="Cart" icon={ShoppingCartIcon} current={active === "cart"} count={cartCount} />
        <TabLink to="/deals" label="Deals" icon={TagIcon} current={active === "deals"} />
      </nav>
      {open && <MobileSheet id={sheetId} title="Categories" close={close}>
        <CategoryLinks close={close} />
      </MobileSheet>}
    </>
  );
}
