/**
 * SearchBox: the store header's search box with its suggestions. Module: components/navbar. Parent: layout/Navbar.tsx,
 * which shows one in the bar (tablet, desktop) and one in the row at the top (phones).
 * - It opens when the box is used, or when the mouse rests on it; then it closes again when the mouse leaves.
 * - Before typing: up to 4 paid products and stores, and Trending Searches: the names of what customers bought most in the
 *   last 30 days (the home page's Popular Products). What people type is never saved. Fetched only once the list opens.
 * - From two letters, after a short pause: the text itself, then the names of matching products (choosing one searches for
 *   it) and matching stores. Late answers for older text are dropped (useResource).
 * - Paid spots are cards on top, each marked Sponsored. While typing they show only when their name matches, or sounds
 *   like the text when nothing else matches (backend services/searchSuggestions.ts). They are counted like the other paid places (hooks/useBoostCount.ts), once for each time the list is opened.
 * - Enter searches everything for the text, as before. If suggestions fail, the search still works.
 * Phones: the list covers the page under the search box, with a Close button; it fits above the keyboard.
 *
 * Keyboard and screen readers: a combobox with a listbox. Up and Down choose, Enter opens the choice, Escape and Tab
 * close. Focus stays in the box. Rules: utils/searchBox.ts. Styles: searchBox.css.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronRightIcon, SearchIcon, StoreIcon, TrendingUpIcon, XIcon } from "lucide-react";
import { homeApi } from "../../frontApisRoute/home";
import { searchApi, type PaidSpot, type SuggestedProduct, type SuggestedStore } from "../../frontApisRoute/search";
import { useBoostCount, type CountedAs } from "../../hooks/useBoostCount";
import { useClickOutside } from "../../hooks/useClickOutside";
import { useResource } from "../../hooks/useResource";
import { productPath, sizedImage, vendorPath } from "../../utils/links";
import { aroundTyped, askFor, moveChoice, PAUSE_MS, searchesFrom, searchPath, visitOf } from "../../utils/searchBox";
import { pricePrefix } from "../../utils/sellingOptions";
import "./searchBox.css";

const SEARCHES = 8;
/** How long the mouse rests on the box before the list opens, and how long after it leaves the list closes. */
const REST_MS = 200, LEAVE_MS = 300;
/** Room kept under the list, and the least height worth showing. */
const GAP = 12, LEAST = 160;
const money = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

/** boost: a paid spot, counted when it is seen or opened. */
interface Choice { key: string; to: string; body: ReactNode; boost?: CountedAs }
/** cards: the paid spots, side by side. The other groups are rows. heading: shown above it; otherwise only read out. */
interface Group { title: string; choices: Choice[]; cards?: boolean; heading?: boolean }

const picture = (url: string) => <img src={sizedImage(url, 160)} alt="" width="52" height="52" decoding="async" />;
/** A search to run. typed: the part the shopper wrote; the rest is bold. */
function searchChoice(name: string, typed = ""): Choice {
  const [before, same, after] = aroundTyped(name, typed);
  return { key: `search:${name}`, to: searchPath(name), body: <><span className="suggest-name"><b>{before}</b>{same}<b>{after}</b></span><ChevronRightIcon aria-hidden="true" /></> };
}
const storeChoice = ({ slug, name }: SuggestedStore): Choice => ({
  key: `store:${slug}`, to: vendorPath(slug), body: <><StoreIcon aria-hidden="true" /><span className="suggest-name"><b>{name}</b> <small>Store</small></span><ChevronRightIcon aria-hidden="true" /></>,
});
const paidProduct = (product: SuggestedProduct): Choice => ({
  key: `product:${product._id}`, to: productPath(product), body: <>
    {picture(product.image)}
    <span className="suggest-name"><b>{product.name}</b><span className="suggest-price">{pricePrefix(product)}{money(product.price)}</span><small>Sponsored{product.seller && ` · ${product.seller.name}`}</small></span>
  </>,
});
const paidStore = ({ slug, name, logo }: SuggestedStore): Choice => ({
  key: `store:${slug}`, to: vendorPath(slug), body: <>
    {logo ? picture(logo) : <span className="suggest-icon"><StoreIcon aria-hidden="true" /></span>}
    <span className="suggest-name"><b>{name}</b><small>Sponsored store</small></span>
  </>,
});
/** opening: the object made when the list was opened, so typing on doesn't count the same spot again. */
function paidChoice(spot: PaidSpot, opening: object): Choice {
  const choice = spot.kind === "product" ? paidProduct(spot.product) : paidStore(spot.store);
  return { ...choice, boost: spot.kind === "product"
    ? { visit: visitOf(opening, choice.key), shown: { place: "suggest", product: spot.product._id }, ...(spot.product.seller && { seller: spot.product.seller.slug }) }
    : { visit: visitOf(opening, choice.key), shown: { place: "suggest", store: spot.store.slug } } };
}

/** Around a paid card, to see whether it is on the screen. */
function CountedCard({ boost, children }: { boost: CountedAs; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  return <div ref={box} role="presentation" {...useBoostCount(box, boost)}>{children}</div>;
}

/** The text once typing has paused. */
function usePaused(text: string) {
  const [paused, setPaused] = useState(text);
  useEffect(() => {
    const timer = window.setTimeout(() => setPaused(text), PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [text]);
  return paused;
}

export default function SearchBox({ onSearched, query, setQuery, showSubmit = false }: {
  onSearched: () => void;
  query: string;
  setQuery: (value: string) => void;
  showSubmit?: boolean;
}) {
  const navigate = useNavigate();
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null), inputRef = useRef<HTMLInputElement>(null), panelRef = useRef<HTMLDivElement>(null);
  // Null while closed; a new object each time it opens.
  const [opening, setOpening] = useState<{ minute: number } | null>(null);
  const open = opening !== null, show = () => setOpening((now) => now ?? { minute: Math.floor(Date.now() / 60_000) });
  const [chosen, setChosen] = useState(-1);
  const close = useCallback(() => { setOpening(null); setChosen(-1); }, []);
  useClickOutside(formRef, close, open);

  const wanted = askFor(query), paused = usePaused(wanted);
  // "wanted" too: clearing the box goes back to the first list at once.
  const asked = open && wanted ? paused : "";
  const found = useResource(asked ? `suggest:${asked}` : null, () => searchApi.suggestions(asked));
  const starting = open && !wanted;
  // Read again when the list is opened in a later minute: boosts start, end and take turns while the shop stays open.
  const spots = useResource(starting ? `search-sponsored:${opening.minute}` : null, searchApi.sponsored);
  const spotsWait = spots.loading && !spots.data;
  const trending = useResource(starting ? "search-trending" : null, () => homeApi.popular(SEARCHES));
  const settled = !!wanted && asked === wanted && !found.loading;

  const groups = useMemo<Group[]>(() => {
    if (!opening) return [];
    const paid = ((wanted ? found.data?.sponsored : spots.data?.sponsored) ?? []).map((spot) => paidChoice(spot, opening));
    const typed = query.trim(), names = (list?: { name: string }[]) => searchesFrom((list ?? []).map((product) => product.name), typed, SEARCHES);
    const list: Group[] = wanted ? [
      { title: "Sponsored", cards: true, choices: paid },
      { title: "Searches", choices: [searchChoice(typed, typed), ...names(found.data?.products).map((name) => searchChoice(name, typed))] },
      { title: "Stores", choices: (found.data?.stores ?? []).map(storeChoice) },
    ] : [
      { title: "Sponsored", cards: true, choices: paid },
      { title: "Trending Searches", heading: true, choices: spotsWait ? [] : names(trending.data?.products).map((name) => searchChoice(name)) }, // so they don't move when the paid ones arrive
    ];
    return list.filter((group) => group.choices.length);
  }, [opening, wanted, query, found.data, spots.data, spotsWait, trending.data]);
  const choices = groups.flatMap((group) => group.choices);
  // While typing, the text itself is always one of the choices.
  const matches = choices.length - 1;
  const nothing = settled && !found.error && matches === 0;
  const shown = open && choices.length > 0;
  const optionId = (index: number) => `${id}-option-${index}`;

  // The mouse alone opens and closes the list. A finger or a pen doesn't rest, and a box that is being used stays open.
  const resting = useRef(0);
  useEffect(() => () => window.clearTimeout(resting.current), []);
  const onRest = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    window.clearTimeout(resting.current);
    if (event.type === "pointerenter") resting.current = window.setTimeout(show, REST_MS);
    else resting.current = window.setTimeout(() => { if (document.activeElement !== inputRef.current) close(); }, LEAVE_MS);
  };

  // The list ends above the bottom of what can be seen, so also above a phone's keyboard.
  useLayoutEffect(() => {
    if (!shown) return;
    const view = window.visualViewport;
    const fit = () => {
      const panel = panelRef.current, form = formRef.current;
      if (!panel || !form) return;
      const top = Math.round((form.closest(".nav-search-row") ?? form).getBoundingClientRect().bottom);
      panel.style.setProperty("--suggest-top", `${top}px`);
      panel.style.setProperty("--suggest-room", `${Math.max(LEAST, Math.round((view ? view.height + view.offsetTop : window.innerHeight) - top - GAP))}px`);
    };
    fit();
    view?.addEventListener("resize", fit);
    view?.addEventListener("scroll", fit);
    window.addEventListener("resize", fit);
    window.addEventListener("scroll", fit, { passive: true });
    return () => {
      view?.removeEventListener("resize", fit);
      view?.removeEventListener("scroll", fit);
      window.removeEventListener("resize", fit);
      window.removeEventListener("scroll", fit);
    };
  }, [shown]);

  const leave = () => { close(); setQuery(""); inputRef.current?.blur(); onSearched(); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const choice = shown ? choices[chosen] : undefined;
    // Like clicking the row, so a paid one is counted the same way.
    if (choice) { document.getElementById(optionId(chosen))?.click(); return; }
    if (!query.trim()) return;
    navigate(searchPath(query));
    leave();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!shown) { show(); return; }
      const next = moveChoice(chosen, event.key === "ArrowDown" ? 1 : -1, choices.length);
      setChosen(next);
      document.getElementById(optionId(next))?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Escape" && shown) {
      // Only closes the list; the text stays.
      event.preventDefault();
      close();
    } else if (event.key === "Tab") close();
  };

  let index = -1;
  const row = (choice: Choice, className: string) => {
    const at = ++index;
    const link = (
      <Link key={choice.key} id={optionId(at)} role="option" aria-selected={at === chosen} tabIndex={-1} to={choice.to} className={className}
        onClick={(event) => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey) leave(); }}>{choice.body}</Link>
    );
    return choice.boost ? <CountedCard key={choice.key} boost={choice.boost}>{link}</CountedCard> : link;
  };
  return (
    <form ref={formRef} onSubmit={submit} onPointerEnter={onRest} onPointerLeave={onRest} role="search" className="nav-search">
      <input ref={inputRef} type="search" enterKeyHint="search" placeholder="Search fresh produce, dairy, pantry…" aria-label="Search products" aria-keyshortcuts="/"
        role="combobox" aria-expanded={shown} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={shown && chosen >= 0 ? optionId(chosen) : undefined}
        autoComplete="off" autoCorrect="off" spellCheck={false}
        value={query} onChange={(event) => { setQuery(event.target.value); setChosen(-1); show(); }}
        onFocus={show} onClick={show} onKeyDown={onKeyDown} />
      <SearchIcon aria-hidden="true" />
      {showSubmit && <button type="submit" className="nav-search-submit" aria-label="Search"><span>Search</span></button>}
      {query ? <button type="button" className="nav-search-clear" onClick={() => { setQuery(""); setChosen(-1); inputRef.current?.focus(); }} aria-label="Clear search"><XIcon aria-hidden="true" /></button>
        : <kbd aria-hidden="true">/</kbd>}
      {shown && (
        // Pressing in the list doesn't take the focus out of the box, so the keyboard stays and the list isn't closed first.
        <div ref={panelRef} className="suggest" onMouseDown={(event) => event.preventDefault()}>
          <button type="button" className="suggest-close" onClick={() => { close(); inputRef.current?.blur(); }}>Close <XIcon aria-hidden="true" /></button>
          <div id={`${id}-list`} role="listbox" aria-label="Search suggestions">
            {groups.map((group) => (
              <div key={group.title} role="group" aria-label={group.title} className={group.cards ? "suggest-cards" : undefined}>
                {group.heading && <p className="suggest-title" aria-hidden="true"><TrendingUpIcon /> {group.title}</p>}
                {group.choices.map((choice) => row(choice, group.cards ? "suggest-card" : "suggest-row"))}
              </div>
            ))}
          </div>
          {nothing && <p className="suggest-none">No matching products found.</p>}
        </div>
      )}
      <span role="status" className="sr-only">{shown && settled ? nothing ? "No matching products found." : `${matches} suggestions` : ""}</span>
    </form>
  );
}
