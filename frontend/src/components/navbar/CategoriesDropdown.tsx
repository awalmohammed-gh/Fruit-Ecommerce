/**
 * CategoriesDropdown: the header's "All Categories" menu on large screens. Module: components/navbar.
 * Two columns: the main categories as blocks on the left, one under the other, and beside them the subcategories of the
 * selected one with their products, each a link. The panel is as wide as the page's content; the page behind it is blurred.
 *
 * No props. Data: useCategoryMenu, requested when the pointer or focus first reaches the button and kept afterwards, so
 * selecting a category makes no request.
 * State: openedAt (the page the menu was opened on, so going to another page closes it) and selected (the category on the
 * right; until one is chosen, the current page's, or the first).
 *
 * Selecting a category only changes the right side; the links there, "View all products" included, go to a page.
 * Click or tap: the button opens and closes the menu, a block selects its category.
 * Mouse: resting on the button or a block does the same. Passing over a block on the way to the right side doesn't select
 * it. A menu opened by hovering closes shortly after the pointer leaves; one opened by a click, or in which a block was
 * clicked, stays until a press outside, Escape or another click on the button.
 * Keyboard (the pattern for vertical tabs): Enter or the down arrow opens it. Up, down, Home and End move through a
 * column, and on the left select; right and left change column; Escape returns to the button; Tab past the end closes it.
 */
import { ArrowRightIcon, ChevronDownIcon, ChevronRightIcon, MenuIcon, ShoppingBasketIcon, TagIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "react-router-dom";
import { useClickOutside } from "../../hooks/useClickOutside";
import { productCount, type MenuLink } from "../../utils/categoryMenu";
import { sizedImage } from "../../utils/links";
import { useActiveCategory, useCategoryMenu } from "./useMenuCategories";

// Milliseconds: before hovering opens the menu, before leaving closes it, and before resting on a category selects it.
const OPEN_DELAY = 100, CLOSE_DELAY = 300, SELECT_DELAY = 70;
const isMouse = (event: PointerEvent) => event.pointerType === "mouse";

/** One timer at a time: starting another, or leaving the page, cancels it. */
function useTimer() {
  const timer = useRef<number>(undefined);
  const cancel = useCallback(() => window.clearTimeout(timer.current), []);
  const start = useCallback((run: () => void, delay: number) => { cancel(); timer.current = window.setTimeout(run, delay); }, [cancel]);
  useEffect(() => cancel, [cancel]);
  return [start, cancel] as const;
}

/** Moves the focus through a column, or to its first or last. @returns whether the key was one of those. */
function moveFocus(column: HTMLElement, key: string) {
  const stops = [...column.querySelectorAll<HTMLElement>("a,button")];
  const at = stops.indexOf(document.activeElement as HTMLElement);
  const next = { ArrowDown: (at + 1) % stops.length, ArrowUp: (at - 1 + stops.length) % stops.length, Home: 0, End: stops.length - 1 }[key];
  if (next === undefined) return false;
  stops[next]?.focus();
  return true;
}

const CategoriesDropdown = () => {
  const { key: page } = useLocation();
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  if (openedAt !== null && openedAt !== page) setOpenedAt(null);
  const open = openedAt === page;
  const [selected, setSelected] = useState<string | null>(null);
  const [needed, setNeeded] = useState(false);
  // The closed panel is only hidden, so its photos would otherwise download with the page. They stay once loaded.
  const [opened, setOpened] = useState(false);
  if (open && !opened) setOpened(true);
  const { menu, loading, error, reload, here, activeSubcategory, activeType } = useCategoryMenu(needed);
  const activeSlug = useActiveCategory();
  const active = menu.find((category) => category.slug === selected) ?? here ?? menu[0];

  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const left = useRef<HTMLDivElement>(null);
  const right = useRef<HTMLDivElement>(null);
  // Opened by a click or key rather than by hovering: then it doesn't close when the pointer leaves.
  const pinned = useRef(false);
  const focusFirst = useRef(false);
  const [openOrCloseIn, cancelOpenOrClose] = useTimer();
  const [selectIn, cancelSelect] = useTimer();

  const show = useCallback(() => { setNeeded(true); setSelected(null); setOpenedAt(page); }, [page]);
  const close = useCallback(() => {
    pinned.current = false; focusFirst.current = false;
    cancelOpenOrClose(); cancelSelect(); setOpenedAt(null);
  }, [cancelOpenOrClose, cancelSelect]);
  useClickOutside(ref, close, open);

  const selectedBlock = () => left.current?.querySelector<HTMLElement>('[aria-selected="true"]');
  // On opening: bring the selected category into view in the left column, and focus it when a key asked for that.
  useEffect(() => {
    const block = selectedBlock(), list = left.current;
    if (!open || !block || !list) return;
    list.scrollTop = Math.max(0, block.offsetTop - list.clientHeight / 2);
    if (focusFirst.current) block.focus({ preventScroll: true });
    focusFirst.current = false;
  }, [open, menu]);

  const onButtonClick = () => {
    cancelOpenOrClose();
    // A click just after hovering opened the menu means "open", so it keeps it open.
    if (open && pinned.current) { close(); return; }
    if (!open) show();
    pinned.current = true;
  };
  const onBlockClick = (slug: string) => { cancelSelect(); pinned.current = true; setSelected(slug); };
  const onKeyDown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    let handled = true;
    if (event.key === "Escape" && open) { close(); button.current?.focus(); }
    else if (target === button.current && event.key === "ArrowDown") {
      pinned.current = true;
      if (open) selectedBlock()?.focus(); else { focusFirst.current = true; show(); }
    } else if (left.current?.contains(target)) {
      if (event.key === "ArrowRight") right.current?.querySelector("a")?.focus(); else handled = moveFocus(left.current, event.key);
    } else if (right.current?.contains(target)) {
      if (event.key === "ArrowLeft") selectedBlock()?.focus(); else handled = moveFocus(right.current, event.key);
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
        cancelSelect();
        if (open && !pinned.current) openOrCloseIn(close, CLOSE_DELAY); else cancelOpenOrClose();
      }}>
      <button ref={button} type="button" onClick={onButtonClick} onFocus={() => setNeeded(true)} aria-expanded={open} aria-controls="nav-categories-panel"
        className={`nav-link${activeSlug ? " is-active" : ""}`}>
        <MenuIcon aria-hidden="true" /> All Categories <ChevronDownIcon aria-hidden="true" />
      </button>

      <div id="nav-categories-panel" className={`nav-mega${open ? " is-open" : ""}`} inert={!open}>
        {active ? (
          <div className="nav-mega-columns">
            <div ref={left} className="nav-mega-list" role="tablist" aria-orientation="vertical" aria-label="Main categories">
              {menu.map((category) => {
                const { slug, name, photo, count } = category;
                return (
                  // One stop for Tab; the arrow keys move between blocks, and focusing one selects it.
                  <button key={slug} type="button" role="tab" id={`nav-category-${slug}`} aria-selected={category === active} aria-controls="nav-category-panel" tabIndex={category === active ? 0 : -1}
                    className="nav-mega-category" onFocus={() => setSelected(slug)} onClick={() => onBlockClick(slug)}
                    onPointerEnter={(event) => { if (isMouse(event)) selectIn(() => setSelected(slug), SELECT_DELAY); }}
                    onPointerLeave={cancelSelect}>
                    <span className="nav-mega-photo" aria-hidden="true">
                      {photo ? opened && <img src={sizedImage(photo, 96)} alt="" width={36} height={36} loading="lazy" /> : <ShoppingBasketIcon />}
                    </span>
                    <span className="nav-mega-label">
                      <span>{name}</span>
                      <span className="nav-mega-count">{productCount(count)}</span>
                    </span>
                    <ChevronRightIcon aria-hidden="true" />
                  </button>
                );
              })}
            </div>

            <div ref={right} id="nav-category-panel" className="nav-mega-inside" role="tabpanel" aria-labelledby={`nav-category-${active.slug}`}>
              <div className="nav-mega-head">
                <p className="nav-mega-name">{active.name}</p>
                <Link to={active.path} onClick={close} className="nav-mega-all" aria-label={`View all products in ${active.name}`}>View all products <ArrowRightIcon aria-hidden="true" /></Link>
              </div>
              {/* A main category with a single subcategory (Fresh Fruits) is that subcategory, so its products show directly. */}
              {active.groups.length > 1 ? (
                <div className="nav-mega-groups">
                  {active.groups.map((group) => (
                    <section key={group.code}>
                      <Link to={group.path} onClick={close} className="nav-mega-group" aria-current={group.code === activeSubcategory && !activeType ? "page" : undefined}>
                        {group.name}{group.count !== null && <span className="nav-mega-count">{productCount(group.count)}</span>}
                      </Link>
                      {links(group.items)}
                    </section>
                  ))}
                </div>
              ) : active.groups[0]?.items.length ? links(active.groups[0].items) : <p className="nav-mega-note">{active.name} isn't divided further. <Link to={active.path} onClick={close}>See all of its products</Link></p>}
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
