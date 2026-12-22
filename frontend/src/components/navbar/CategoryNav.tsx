/**
 * CategoryNav: the store header's row of links (2026-12-22): a fixed green "All Products" button on the left, then a
 * row that scrolls sideways: Vendors, Deals and the store's main categories, each category with a wide drop-down of
 * what is inside it. Module: components/navbar. Replaces the "All Categories" menu (CategoriesDropdown) and the Fresh
 * Produce and Groceries links, which led to the same pages as the Vegetables & Herbs category and All Products.
 *
 * Props: place: "bar" in the header (tablets and computers) or "phone" under the phone's search box (layout/Navbar.tsx
 * renders both; the stylesheet shows one per screen size).
 * Links: All Products → /products (the full listing, every approved seller); Vendors → /vendors; Deals → /deals; a
 * category → /category/:slug; inside its drop-down, a subcategory → /category/:slug?subcategory=, a product type →
 * /category/:slug?type=, and "View all" → /category/:slug. All of them pages that already exist.
 * Drop-down (2026-12-22, laid out like the owner's example): one wide panel under the whole row, as wide as the row,
 * with the category's name and "View all" on top. A category with two or more subcategories shows them as columns in a
 * grid: each subcategory's name as an upper-case heading (a link to it), its product types listed under it. More
 * subcategories make more rows of columns, so the panel's height follows what the category holds. A category with a
 * single subcategory spreads that one's product types across the columns (Vegetables & Herbs: Tomatoes, Onions…).
 * A category with nothing inside has no chevron.
 * Data: useStoreCategories (GET /api/categories, active categories only, fetched once per page load and shared with the
 * home page and shop filters). Until it answers, the built-in main categories show, so the row never jumps; a category
 * an admin hides disappears once the list arrives. useProductTypes (GET /api/product-types, once per page load,
 * shared with the other menus) is asked for only when the pointer or the keyboard first reaches the row, so a page
 * view that never uses the row makes no extra request.
 * Opening: a mouse resting on a category opens its drop-down (after a short pause, so passing over the row opens
 * nothing; moving inside the category opens it again after the row scrolled it shut); leaving closes it (after a
 * short pause, so the pointer can cross into it). One closed on purpose (its chevron, Escape) stays closed until the
 * pointer leaves that category. Touch and keyboard use the
 * chevron button: a swipe along the row never opens anything. Keyboard: Enter, Space or ↓ on the chevron opens it
 * and moves into the list; ↑ ↓ move inside; Escape closes and returns to the chevron; Tab leaves the list. It
 * closes on a click elsewhere, Escape, a link followed, the page changing, or the row being scrolled.
 * The drop-down is drawn at the page's top level (a portal), hung from the row's lower edge with the row's width and
 * kept inside the window, so the sideways-scrolling row never cuts it off; on a low window it scrolls inside itself.
 * While it is open the page below the row is softly blurred, not darkened (the header stays clear); a click or tap on
 * the blurred page only closes the drop-down, it never follows a link hidden under it.
 * Scrolling: native sideways scrolling (trackpad, swipe, keyboard focus). The arrows appear only when there is more
 * to see that way and slide the row by most of its width. The current page's category is brought into view.
 */
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ShoppingBasketIcon } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useProductTypes } from "../../hooks/useProductTypes";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { categoryMenu, shelfPath, type MenuGroup } from "../../utils/categoryMenu";
import { activeCategories, storefrontCategories } from "../../utils/categoryPhotos";
import { allProductsPath } from "./navConfig";
import { useActiveCategory } from "./useMenuCategories";

const linkClass = ({ isActive }: { isActive: boolean }) => `nav-track-link${isActive ? " is-active" : ""}`;
/** How long a resting mouse waits before a drop-down opens, before another category's replaces an open one (so a
 * pointer heading down into the panel at a slant doesn't switch it), and before one it left closes (ms). */
const OPEN_DELAY = 120, SWITCH_DELAY = 90, CLOSE_DELAY = 250;
/** The gap kept from the window's edges (px). */
const EDGE = 8;
/** Whether a category's subcategories give its drop-down anything to list. */
const hasLinks = (groups: readonly MenuGroup[] | undefined) => !!groups && (groups.length > 1 || (groups[0]?.items.length ?? 0) > 0);

interface Opened { slug: string; by: "hover" | "click"; at: string }

/** A category's place in the row, and its chevron button. */
const itemOf = (list: HTMLElement | null, slug: string) => list?.querySelector<HTMLElement>(`[data-slug="${CSS.escape(slug)}"]`) ?? null;
const toggleOf = (list: HTMLElement | null, slug: string) => itemOf(list, slug)?.querySelector<HTMLButtonElement>(".nav-track-toggle") ?? null;

export default function CategoryNav({ place }: { place: "bar" | "phone" }) {
  const { data } = useStoreCategories(true);
  const categories = useMemo(() => (data ? activeCategories(data.categories) : storefrontCategories()), [data]);
  // The drop-downs' contents load only once someone reaches the row.
  const [wanted, setWanted] = useState(false);
  const { catalogue, loading: typesLoading } = useProductTypes(wanted);
  /** Each category's subcategories, each with its product types: the drop-down's columns. */
  const inside = useMemo(() => new Map(categoryMenu(categories, catalogue).map((category) => [category.slug, category.groups])), [categories, catalogue]);
  // Known only once the product types have answered; until then every category keeps its chevron, so nothing moves.
  const known = Boolean(catalogue);

  const current = useActiveCategory();
  const location = useLocation();
  // All Products is "here" on the full listing, not on a category's or a filtered list.
  const allHere = location.pathname.replace(/\/+$/, "") === allProductsPath && !new URLSearchParams(location.search).has("category");
  const row = useRef<HTMLElement>(null);
  const track = useRef<HTMLUListElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const veil = useRef<HTMLDivElement>(null);
  const [ends, setEnds] = useState({ back: false, forward: false });
  const baseId = useId();

  // The open drop-down belongs to the page it was opened on: following any link closes it without an effect.
  const [opened, setOpened] = useState<Opened | null>(null);
  const openSlug = opened && opened.at === location.key ? opened.slug : null;
  const timer = useRef<number | undefined>(undefined);
  /** The category a resting mouse is about to open, and one closed on purpose that the mouse is still on. */
  const pending = useRef<string | null>(null), shut = useRef<string | null>(null);
  const focusFirst = useRef(false);
  const stopTimer = () => { window.clearTimeout(timer.current); pending.current = null; };
  const close = useCallback(() => { window.clearTimeout(timer.current); pending.current = null; setOpened(null); }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // Shows each arrow only when there is more to see that way, on scroll and whenever the row changes size; a scroll
  // also closes an open drop-down, which would otherwise hang under a category that moved away.
  useEffect(() => {
    const list = track.current;
    if (!list) return;
    // Re-renders only when an arrow comes or goes, not on every scroll event.
    const measure = () => {
      const back = list.scrollLeft > 4, forward = list.scrollLeft + list.clientWidth < list.scrollWidth - 4;
      setEnds((was) => (was.back === back && was.forward === forward ? was : { back, forward }));
    };
    const onScroll = () => { measure(); close(); };
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    list.addEventListener("scroll", onScroll, { passive: true });
    return () => { observer.disconnect(); list.removeEventListener("scroll", onScroll); };
  }, [close]);

  // Brings the current page's category into view (sideways only, so the page itself never moves).
  useEffect(() => {
    const list = track.current;
    const item = current ? itemOf(list, current) : null;
    if (!list || !item) return;
    const left = item.offsetLeft, right = left + item.offsetWidth;
    if (left < list.scrollLeft || right > list.scrollLeft + list.clientWidth) list.scrollLeft = Math.max(0, left - 40);
  }, [current, categories.length]);

  // Hangs the open drop-down from the row's lower edge, from All Products to the row's end (inside the window), and
  // keeps it there while the page scrolls or the window changes size. Writes the panel's style directly: no re-render
  // per scroll. Closes once its category has scrolled out of sight (the phone row scrolls away with the page).
  useLayoutEffect(() => {
    if (!openSlug) return;
    const place = () => {
      const item = itemOf(track.current, openSlug);
      const box = panel.current, bar = row.current;
      const start = bar?.querySelector(".nav-all-products"), end = bar?.querySelector(".nav-track-wrap");
      if (!item || !box || !bar || !start || !end) return;
      const rect = item.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) { close(); return; }
      const left = Math.max(start.getBoundingClientRect().left, EDGE);
      const right = Math.min(end.getBoundingClientRect().right, window.innerWidth - EDGE);
      const top = bar.getBoundingClientRect().bottom;
      box.style.left = `${left}px`;
      box.style.width = `${right - left}px`;
      box.style.top = `${top}px`;
      if (veil.current) veil.current.style.top = `${top}px`;
      box.style.maxHeight = `${Math.max(200, window.innerHeight - top - EDGE)}px`;
    };
    place();
    if (focusFirst.current) { focusFirst.current = false; panel.current?.querySelector<HTMLElement>("a")?.focus(); }
    window.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => { window.removeEventListener("scroll", place); window.removeEventListener("resize", place); };
  }, [openSlug, close]);

  // A press anywhere but the open category and its drop-down closes it; so does Escape, which also gives the keyboard
  // back to the chevron when it was inside the drop-down.
  useEffect(() => {
    if (!openSlug) return;
    const onPress = (event: globalThis.PointerEvent) => {
      const target = event.target as Node;
      // The blurred page closes it on its own click, so that click can't reach a link under it.
      if (panel.current?.contains(target) || veil.current === target || itemOf(track.current, openSlug)?.contains(target)) return;
      close();
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const inPanel = panel.current?.contains(document.activeElement);
      shut.current = openSlug;
      close();
      if (inPanel) toggleOf(track.current, openSlug)?.focus();
    };
    document.addEventListener("pointerdown", onPress);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPress); document.removeEventListener("keydown", onKey); };
  }, [openSlug, close]);

  const slide = (direction: 1 | -1) => {
    const list = track.current;
    if (!list) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.scrollBy({ left: direction * list.clientWidth * 0.75, behavior: smooth ? "smooth" : "auto" });
  };

  // Mouse only: a finger's touch also "enters", and a swipe along the row must not open anything. Runs on entering and
  // on moving inside a category; a wait already under way is left alone, so a moving mouse still has to rest.
  const hoverIn = (slug: string) => (event: PointerEvent) => {
    if (event.pointerType !== "mouse" || openSlug === slug || pending.current === slug || shut.current === slug) return;
    stopTimer();
    pending.current = slug;
    timer.current = window.setTimeout(() => { pending.current = null; setOpened({ slug, by: "hover", at: location.key }); }, openSlug ? SWITCH_DELAY : OPEN_DELAY);
  };
  const hoverOut = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    shut.current = null;
    stopTimer();
    if (opened?.by === "click") return;
    timer.current = window.setTimeout(close, openSlug ? CLOSE_DELAY : 0);
  };
  /** The chevron: opens (keeping it open when the mouse leaves) or closes. From the keyboard it moves into the list. */
  const toggle = (slug: string, fromKeyboard: boolean) => {
    stopTimer();
    setWanted(true);
    if (openSlug === slug && opened?.by === "click") { shut.current = slug; close(); return; }
    shut.current = null;
    focusFirst.current = fromKeyboard;
    setOpened({ slug, by: "click", at: location.key });
  };
  const onToggleKey = (slug: string) => (event: KeyboardEvent) => {
    if (event.key !== "ArrowDown") return;
    event.preventDefault();
    if (openSlug === slug) panel.current?.querySelector<HTMLElement>("a")?.focus();
    else toggle(slug, true);
  };
  // Inside the drop-down: ↑ ↓ between its links; Tab leaves it for the next link in the row, Shift+Tab for its chevron.
  const onPanelKey = (event: KeyboardEvent) => {
    if (!openSlug || !panel.current) return;
    const links = [...panel.current.querySelectorAll<HTMLElement>("a")];
    const at = links.indexOf(document.activeElement as HTMLElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      links[(at + (event.key === "ArrowDown" ? 1 : -1) + links.length) % links.length]?.focus();
    } else if (event.key === "Tab") {
      event.preventDefault();
      const chevron = toggleOf(track.current, openSlug);
      const next = event.shiftKey ? chevron : itemOf(track.current, openSlug)?.nextElementSibling?.querySelector<HTMLElement>("a") ?? chevron;
      close();
      next?.focus();
    }
  };

  const openCategory = openSlug ? categories.find((category) => category.slug === openSlug) : undefined;
  const openGroups = openSlug ? inside.get(openSlug) ?? [] : [];
  // One subcategory: its product types fill the columns. Several: one column each.
  const flat = openGroups.length === 1 ? openGroups[0].items : null;
  const panelId = `${baseId}-drop`;

  return (
    <nav ref={row} className="nav-row" data-place={place} aria-label={place === "phone" ? "Shop by category" : "Shop"}
      onPointerEnter={() => setWanted(true)} onFocus={() => setWanted(true)}>
      <Link to={allProductsPath} className={`nav-all-products${allHere ? " is-active" : ""}`} aria-current={allHere ? "page" : undefined}>
        <ShoppingBasketIcon aria-hidden="true" /> All Products
      </Link>
      <div className="nav-track-wrap" data-back={ends.back || undefined} data-forward={ends.forward || undefined}>
        {ends.back && (
          <button type="button" className="nav-track-arrow is-back" onClick={() => slide(-1)} aria-label="Show earlier links" tabIndex={-1}>
            <ChevronLeftIcon aria-hidden="true" />
          </button>
        )}
        <ul ref={track} className="nav-track">
          <li><NavLink to="/vendors" className={linkClass}>Vendors</NavLink></li>
          <li><NavLink to="/deals" className={linkClass}>Deals</NavLink></li>
          {categories.map((category) => {
            const here = current === category.slug, isOpen = openSlug === category.slug;
            const hasInside = !known || hasLinks(inside.get(category.slug));
            return (
              <li key={category.slug} data-slug={category.slug} className={`nav-track-item${isOpen ? " is-open" : ""}`}
                onPointerEnter={hasInside ? hoverIn(category.slug) : undefined} onPointerMove={hasInside ? hoverIn(category.slug) : undefined}
                onPointerLeave={hasInside ? hoverOut : undefined}>
                <Link to={shelfPath(category.slug)} className={`nav-track-link${here ? " is-active" : ""}${hasInside ? " has-drop" : ""}`}
                  aria-current={here ? "page" : undefined}>{category.name}</Link>
                {hasInside && (
                  <button type="button" className="nav-track-toggle" aria-expanded={isOpen} aria-controls={isOpen ? panelId : undefined}
                    aria-label={`What is in ${category.name}`} onClick={(event) => toggle(category.slug, event.detail === 0)}
                    onKeyDown={onToggleKey(category.slug)}>
                    <ChevronDownIcon aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {ends.forward && (
          <button type="button" className="nav-track-arrow is-forward" onClick={() => slide(1)} aria-label="Show more links" tabIndex={-1}>
            <ChevronRightIcon aria-hidden="true" />
          </button>
        )}
      </div>
      {openCategory && createPortal(<div ref={veil} className="nav-drop-veil" aria-hidden="true" onClick={close} />, document.body)}
      {openCategory && createPortal(
        <div ref={panel} id={panelId} className="nav-drop" role="region" aria-label={openCategory.name} onKeyDown={onPanelKey}
          onPointerEnter={(event) => { if (event.pointerType === "mouse") stopTimer(); }} onPointerLeave={hoverOut}>
          <div className="nav-drop-head">
            <p className="nav-drop-title">{openCategory.name}</p>
            <Link to={shelfPath(openCategory.slug)} className="nav-drop-all" onClick={close}>
              View all {openCategory.name} <ChevronRightIcon aria-hidden="true" />
            </Link>
          </div>
          {flat ? (
            <ul className="nav-drop-grid nav-drop-items is-flat">
              {flat.map((link) => <li key={link.code}><Link to={link.path} onClick={close}>{link.name}</Link></li>)}
            </ul>
          ) : openGroups.length > 0 ? (
            <div className="nav-drop-grid">
              {openGroups.map((group) => (
                <section key={group.code} className="nav-drop-group" aria-label={group.name}>
                  <Link to={group.path} className="nav-drop-heading" onClick={close}>
                    <span>{group.name}</span><ChevronRightIcon aria-hidden="true" />
                  </Link>
                  {group.items.length > 0 && (
                    <ul className="nav-drop-items">
                      {group.items.map((link) => <li key={link.code}><Link to={link.path} onClick={close}>{link.name}</Link></li>)}
                    </ul>
                  )}
                </section>
              ))}
            </div>
          ) : (
            <p className="nav-drop-note">{typesLoading || !known ? "Loading…" : "Everything in this category is on its page."}</p>
          )}
        </div>,
        document.body,
      )}
    </nav>
  );
}
