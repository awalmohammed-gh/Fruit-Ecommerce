/**
 * SearchBox: the store header's search box with its suggestions. Module: components/navbar. Parent: layout/Navbar.tsx,
 * which shows one in the bar (tablet, desktop) and one in the row at the top (phones).
 * - Before typing: what this shopper viewed recently, up to 4 paid products and stores, and the categories with the most
 *   products. All are fetched only once the box is used.
 * - From two letters, after a short pause: matching products (current price and stock), categories and stores, then
 *   "View all results". Late answers for older text are dropped (useResource).
 * - Paid spots are a group of their own, and each row says Sponsored. What is in it isn't repeated in the other groups.
 *   They are counted like the other paid places (hooks/useBoostCount.ts), once for each time the list is opened.
 * - Enter searches everything for the text, as before. If suggestions fail, the search still works.
 * Phones: the list covers the page under the search box, with a Close button; it fits above the keyboard.
 *
 * Keyboard and screen readers: a combobox with a listbox. Up and Down choose, Enter opens the choice, Escape and Tab
 * close. Focus stays in the box. Rules: utils/searchBox.ts. Styles: searchBox.css.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRightIcon, LayoutGridIcon, SearchIcon, StoreIcon, XIcon } from "lucide-react";
import { useCustomerAuth } from "../../context/CustomerAuthContext";
import { searchApi, type PaidSpot, type SuggestedProduct, type SuggestedStore } from "../../frontApisRoute/search";
import { useBoostCount, type CountedAs } from "../../hooks/useBoostCount";
import { useClickOutside } from "../../hooks/useClickOutside";
import { useResource } from "../../hooks/useResource";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { categoryPath, productPath, sizedImage, vendorPath } from "../../utils/links";
import { loadRecent, recentVersion } from "../../utils/recentlyViewed";
import { askFor, fullestCategories, moveChoice, PAUSE_MS, searchPath, visitOf } from "../../utils/searchBox";
import { pricePrefix } from "../../utils/sellingOptions";
import { stockLabel } from "../../utils/stockLabel";
import "./searchBox.css";

const RECENT = 4, CATEGORIES = 6;
/** Room kept under the list, and the least height worth showing. */
const GAP = 12, LEAST = 160;
const money = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

/** boost: a paid spot, counted when it is seen or opened. */
interface Choice { key: string; to: string; body: ReactNode; boost?: CountedAs }
interface Group { title: string; choices: Choice[] }

function productChoice(product: SuggestedProduct, sponsored = false): Choice {
  const stock = stockLabel(product.unitStock ?? product.stock, 0, product.preorder);
  return { key: `product:${product._id}`, to: productPath(product), body: <>
    <img src={sizedImage(product.image, 160)} alt="" width="44" height="44" decoding="async" />
    <span className="suggest-name">{product.name}{sponsored && <small>Sponsored{product.seller && ` · ${product.seller.name}`}</small>}{stock.state !== "in" && <small>{stock.text}</small>}</span>
    <span className="suggest-price">{pricePrefix(product)}{money(product.price)}</span>
  </> };
}
const categoryChoice = ({ slug, name }: { slug: string; name: string }): Choice => ({
  key: `category:${slug}`, to: categoryPath(slug), body: <><span className="suggest-icon"><LayoutGridIcon aria-hidden="true" /></span><span className="suggest-name">{name}</span></>,
});
const storeChoice = ({ slug, name, logo }: SuggestedStore, sponsored = false): Choice => ({
  key: `store:${slug}`, to: vendorPath(slug), body: <>
    {logo ? <img src={sizedImage(logo, 160)} alt="" width="44" height="44" decoding="async" /> : <span className="suggest-icon"><StoreIcon aria-hidden="true" /></span>}
    <span className="suggest-name">{name}{sponsored && <small>Sponsored store</small>}</span>
  </>,
});
/** opening: the object made when the list was opened, so typing on doesn't count the same spot again. */
function paidChoice(spot: PaidSpot, opening: object): Choice {
  const choice = spot.kind === "product" ? productChoice(spot.product, true) : storeChoice(spot.store, true);
  return { ...choice, boost: spot.kind === "product"
    ? { visit: visitOf(opening, choice.key), shown: { place: "suggest", product: spot.product._id }, ...(spot.product.seller && { seller: spot.product.seller.slug }) }
    : { visit: visitOf(opening, choice.key), shown: { place: "suggest", store: spot.store.slug } } };
}

/** Around a paid row, to see whether it is on the screen. */
function CountedRow({ boost, children }: { boost: CountedAs; children: ReactNode }) {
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
  const { user, loading: signingIn } = useCustomerAuth();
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
  const recent = useResource(starting && !signingIn ? `search-recent:${user?._id ?? "guest"}:${recentVersion()}` : null, () => loadRecent(!!user), user?._id ?? "guest");
  // Read again when the list is opened in a later minute: boosts start, end and take turns while the shop stays open.
  const spots = useResource(starting ? `search-sponsored:${opening.minute}` : null, searchApi.sponsored);
  const spotsWait = spots.loading && !spots.data;
  const { categories } = useStoreCategories(starting);
  const settled = !!wanted && asked === wanted && !found.loading;

  const groups = useMemo<Group[]>(() => {
    if (!opening) return [];
    const paid = ((wanted ? found.data?.sponsored : spots.data?.sponsored) ?? []).map((spot) => paidChoice(spot, opening));
    const keys = new Set(paid.map((choice) => choice.key));
    const list = wanted ? [
      { title: "Sponsored", choices: paid },
      { title: "Products", choices: (found.data?.products ?? []).map((product) => productChoice(product)) },
      { title: "Categories", choices: (found.data?.categories ?? []).map(categoryChoice) },
      { title: "Stores", choices: (found.data?.stores ?? []).map((store) => storeChoice(store)) },
    ] : [
      { title: "Recently viewed", choices: (recent.data?.products ?? []).map((product) => productChoice(product)).filter((choice) => !keys.has(choice.key)).slice(0, RECENT) },
      { title: "Sponsored", choices: paid },
      { title: "Browse categories", choices: spotsWait ? [] : fullestCategories(categories, CATEGORIES).map(categoryChoice) }, // so they don't move when the paid ones arrive
    ];
    return list.filter((group) => group.choices.length);
  }, [opening, wanted, found.data, spots.data, spotsWait, recent.data, categories]);
  const all: Choice | null = query.trim() ? { key: "all", to: searchPath(query), body: <><SearchIcon aria-hidden="true" /><span>View all results for “{query.trim()}”</span><ArrowRightIcon aria-hidden="true" /></> } : null;
  const choices = [...groups.flatMap((group) => group.choices), ...(all ? [all] : [])];
  const nothing = settled && !found.error && !groups.length;
  const shown = open && choices.length > 0;
  const optionId = (index: number) => `${id}-option-${index}`;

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
  const row = (choice: Choice, className = "") => {
    const at = ++index;
    const link = (
      <Link key={choice.key} id={optionId(at)} role="option" aria-selected={at === chosen} tabIndex={-1} to={choice.to} className={`suggest-row${className}`}
        onClick={(event) => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey) leave(); }}>{choice.body}</Link>
    );
    return choice.boost ? <CountedRow key={choice.key} boost={choice.boost}>{link}</CountedRow> : link;
  };
  return (
    <form ref={formRef} onSubmit={submit} role="search" className="nav-search">
      <input ref={inputRef} type="search" enterKeyHint="search" placeholder="Search fresh produce, dairy, pantry…" aria-label="Search products" aria-keyshortcuts="/"
        role="combobox" aria-expanded={shown} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={shown && chosen >= 0 ? optionId(chosen) : undefined}
        autoComplete="off" autoCorrect="off" spellCheck={false}
        value={query} onChange={(event) => { setQuery(event.target.value); setChosen(-1); show(); }}
        onFocus={show} onClick={show} onKeyDown={onKeyDown} />
      <SearchIcon aria-hidden="true" />
      {showSubmit && <button type="submit" className="nav-search-submit" aria-label="Submit search"><SearchIcon aria-hidden="true" /></button>}
      {query ? <button type="button" className="nav-search-clear" onClick={() => { setQuery(""); setChosen(-1); inputRef.current?.focus(); }} aria-label="Clear search"><XIcon aria-hidden="true" /></button>
        : <kbd aria-hidden="true">/</kbd>}
      {shown && (
        // Pressing in the list doesn't take the focus out of the box, so the keyboard stays and the list isn't closed first.
        <div ref={panelRef} className="suggest" onMouseDown={(event) => event.preventDefault()}>
          <button type="button" className="suggest-close" onClick={() => { close(); inputRef.current?.blur(); }}>Close <XIcon aria-hidden="true" /></button>
          {nothing && <p className="suggest-none">No matching products found.</p>}
          <div id={`${id}-list`} role="listbox" aria-label="Search suggestions">
            {groups.map((group) => (
              <div key={group.title} role="group" aria-label={group.title} className="suggest-group">
                <p className="suggest-title" aria-hidden="true">{group.title}</p>
                {group.choices.map((choice) => row(choice))}
              </div>
            ))}
            {all && row(all, " suggest-all")}
          </div>
        </div>
      )}
      <span role="status" className="sr-only">{shown && settled ? nothing ? "No matching products found." : `${choices.length - 1} suggestions` : ""}</span>
    </form>
  );
}
