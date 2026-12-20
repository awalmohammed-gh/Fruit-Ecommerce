/**
 * CategoriesDropdown: the header's "All Categories" menu on large screens. Module: components/navbar.
 * Two columns: the main categories on the left, one under the other, and at their side the subcategories of the one being
 * pointed at with the products in each, all links. The panel is as wide as the page's content; the page behind it is
 * blurred and a press there closes it.
 *
 * No props. Data: useCategoryMenu (requested when the pointer or focus first reaches the button).
 * State: openedAt (the page the menu was opened on, so going to another page closes it) and shown (the category on the
 * right; until one is pointed at, the current page's).
 *
 * Mouse: opens on hover and closes shortly after leaving, so cutting a corner doesn't close it. The category only changes
 * once the pointer rests on one, so crossing others on the way to the right column doesn't change it. A click on the
 * button keeps the menu open until a press outside, Escape or another click.
 * Touch (a large tablet): the button opens it, the first tap on a category shows it and a second opens its page.
 * Keyboard: Enter or the down arrow opens it. Up, down, Home and End move through a column, right and left change
 * column, Enter follows a link and Escape returns to the button. Moving on with Tab closes it.
 */
import { ArrowRightIcon, ChevronDownIcon, ChevronRightIcon, MenuIcon, ShoppingBasketIcon, TagIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "react-router-dom";
import { useClickOutside } from "../../hooks/useClickOutside";
import type { MenuLink } from "../../utils/categoryMenu";
import { sizedImage } from "../../utils/links";
import { useActiveCategory, useCategoryMenu } from "./useMenuCategories";

// Milliseconds: before hovering opens the menu, before leaving closes it, and before another category is shown.
const OPEN_DELAY = 100, CLOSE_DELAY = 300, CHANGE_DELAY = 70;
const isMouse = (event: PointerEvent) => event.pointerType === "mouse";

/** One timer at a time: starting another, or leaving the page, cancels it. */
function useTimer() {
  const timer = useRef<number>(undefined);
  const cancel = useCallback(() => window.clearTimeout(timer.current), []);
  const start = useCallback((run: () => void, delay: number) => { cancel(); timer.current = window.setTimeout(run, delay); }, [cancel]);
  useEffect(() => cancel, [cancel]);
  return [start, cancel] as const;
}

/** Moves the focus through a column's links, or to its first or last. @returns whether the key was one of those. */
function moveFocus(column: HTMLElement, key: string) {
  const links = [...column.querySelectorAll<HTMLAnchorElement>("a")];
  const at = links.indexOf(document.activeElement as HTMLAnchorElement);
  const next = { ArrowDown: (at + 1) % links.length, ArrowUp: (at - 1 + links.length) % links.length, Home: 0, End: links.length - 1 }[key];
  if (next === undefined) return false;
  links[next]?.focus();
  return true;
}

const CategoriesDropdown = () => {
  const { key: page } = useLocation();
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  if (openedAt !== null && openedAt !== page) setOpenedAt(null);
  const open = openedAt === page;
  const [shown, setShown] = useState<string | null>(null);
  const [needed, setNeeded] = useState(false);
  const { menu, loading, error, reload, here, activeSubcategory, activeType } = useCategoryMenu(needed);
  const activeSlug = useActiveCategory();
  const active = menu.find((category) => category.slug === shown) ?? here ?? menu[0];

  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const left = useRef<HTMLUListElement>(null);
  const right = useRef<HTMLDivElement>(null);
  // Opened by a click or key rather than by hovering: then it doesn't close when the pointer leaves.
  const pinned = useRef(false);
  const focusFirst = useRef(false);
  // A tap on a category that isn't shown yet only shows it.
  const tapShows = useRef(false);
  const [openOrCloseIn, cancelOpenOrClose] = useTimer();
  const [changeIn, cancelChange] = useTimer();

  const show = useCallback(() => { setNeeded(true); setShown(null); setOpenedAt(page); }, [page]);
  const close = useCallback(() => {
    pinned.current = false; focusFirst.current = false;
    cancelOpenOrClose(); cancelChange(); setOpenedAt(null);
  }, [cancelOpenOrClose, cancelChange]);
  useClickOutside(ref, close, open);

  const shownLink = () => left.current?.querySelector<HTMLAnchorElement>('a[tabindex="0"]');
  // On opening: bring the page's own category into view in the left column, and focus it when a key asked for that.
  useEffect(() => {
    const link = shownLink(), list = left.current;
    if (!open || !link || !list) return;
    list.scrollTop = Math.max(0, link.offsetTop - list.clientHeight / 2);
    if (focusFirst.current) link.focus({ preventScroll: true });
    focusFirst.current = false;
  }, [open, menu]);

  const onButtonClick = () => {
    cancelOpenOrClose();
    if (open && pinned.current) { close(); return; }
    if (!open) show();
    pinned.current = true;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    let handled = true;
    if (event.key === "Escape" && open) { close(); button.current?.focus(); }
    else if (target === button.current && event.key === "ArrowDown") {
      pinned.current = true;
      if (open) shownLink()?.focus(); else { focusFirst.current = true; show(); }
    } else if (left.current?.contains(target)) {
      if (event.key === "ArrowRight") right.current?.querySelector("a")?.focus(); else handled = moveFocus(left.current, event.key);
    } else if (right.current?.contains(target)) {
      if (event.key === "ArrowLeft") shownLink()?.focus(); else handled = moveFocus(right.current, event.key);
    } else handled = false;
    if (handled) event.preventDefault(); // The page doesn't scroll as well.
  };
  // Tabbing past the last link would move into the blurred page. (A press on the panel itself has no new target.)
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close();
  };

  const links = (items: MenuLink[]) => (
    <ul className="nav-mega-items">
      {items.map((item) => (
        <li key={item.code}><Link to={item.path} onClick={close} aria-current={item.code === activeType ? "page" : undefined}>{item.name}</Link></li>
      ))}
    </ul>
  );

  return (<>
    <div ref={ref} className="nav-categories" onKeyDown={onKeyDown} onBlur={onBlur}
      onPointerEnter={(event) => {
        if (!isMouse(event)) return;
        setNeeded(true);
        if (open) cancelOpenOrClose(); else openOrCloseIn(show, OPEN_DELAY);
      }}
      onPointerLeave={(event) => {
        if (!isMouse(event)) return;
        cancelChange();
        if (open && !pinned.current) openOrCloseIn(close, CLOSE_DELAY); else cancelOpenOrClose();
      }}>
      <button ref={button} type="button" onClick={onButtonClick} onFocus={() => setNeeded(true)} aria-expanded={open} aria-controls="nav-categories-panel"
        className={`nav-link${activeSlug ? " is-active" : ""}`}>
        <MenuIcon aria-hidden="true" /> All Categories <ChevronDownIcon aria-hidden="true" />
      </button>

      <div id="nav-categories-panel" className={`nav-mega${open ? " is-open" : ""}`} inert={!open}>
        {active ? (
          <div className="nav-mega-columns">
            <ul ref={left} className="nav-mega-list" aria-label="Categories">
              {menu.map((category) => (
                <li key={category.slug}>
                  {/* One stop for Tab; the arrow keys move between categories. */}
                  <Link to={category.path} tabIndex={category === active ? 0 : -1} className={`nav-mega-category${category === active ? " is-shown" : ""}`}
                    aria-current={here === category && !activeSubcategory ? "page" : undefined}
                    aria-expanded={category === active} aria-controls="nav-mega-inside"
                    onFocus={() => setShown(category.slug)}
                    onPointerEnter={(event) => { if (isMouse(event)) changeIn(() => setShown(category.slug), CHANGE_DELAY); }}
                    onPointerLeave={cancelChange}
                    onPointerDown={(event) => { tapShows.current = !isMouse(event) && category !== active; }}
                    onClick={(event) => {
                      if (tapShows.current) { event.preventDefault(); tapShows.current = false; setShown(category.slug); } else close();
                    }}>
                    <span>{category.name}</span><ChevronRightIcon aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>

            <div ref={right} id="nav-mega-inside" className="nav-mega-inside" role="group" aria-label={active.name}>
              <div className="nav-mega-head">
                <span className="nav-mega-photo" aria-hidden="true">
                  {active.photo ? <img key={active.photo} src={sizedImage(active.photo, 120)} alt="" width={56} height={56} /> : <ShoppingBasketIcon />}
                </span>
                <p className="nav-mega-name">{active.name}</p>
                <Link to={active.path} onClick={close} className="nav-mega-all" aria-label={`View all ${active.name}`}>View all <ArrowRightIcon aria-hidden="true" /></Link>
              </div>
              {active.groups.length > 1 ? (
                <div className="nav-mega-groups">
                  {active.groups.map((group) => (
                    <section key={group.code}>
                      <Link to={group.path} onClick={close} className="nav-mega-group" aria-current={group.code === activeSubcategory && !activeType ? "page" : undefined}>{group.name}</Link>
                      {links(group.items)}
                    </section>
                  ))}
                </div>
              ) : active.groups.length ? links(active.groups[0]!.items) : <p className="nav-mega-note">Choose "View all" to see everything in {active.name}.</p>}
            </div>
          </div>
        ) : (
          <p className="nav-mega-note" role="status">
            {error ? <>Categories are unavailable. <button type="button" onClick={reload}>Try again</button></> : loading || !needed ? "Loading categories…" : "No categories are available."}
          </p>
        )}
        <div className="nav-mega-foot">
          <Link to="/products" onClick={close}>Browse all products <ArrowRightIcon aria-hidden="true" /></Link>
          <Link to="/deals" onClick={close}><TagIcon aria-hidden="true" />Today's deals</Link>
        </div>
      </div>
    </div>
    {/* On the page itself: inside the header, the header's own blur effect would keep it to the header's box. And beside
        the menu, not in it: React would count the pointer over the backdrop as still on the menu. */}
    {createPortal(<div className={`nav-backdrop${open ? " is-open" : ""}`} aria-hidden="true" onClick={close} />, document.body)}
  </>);
};

export default CategoriesDropdown;
