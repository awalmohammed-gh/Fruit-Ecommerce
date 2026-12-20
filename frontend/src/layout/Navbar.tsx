/**
 * The storefront header: logo, search, categories, notifications, the selling button, the account menu and the basket,
 * with the phone layout and its pop-up search. Module: layout.
 * The selling button and the account menu's selling link come from useSellerLink (one request for both): "Become a
 * Seller" by default, "Seller Dashboard" for a member of an approved seller business, "Seller Application" while an
 * application is being reviewed. Display only; the seller pages check membership on the server.
 */
import { LogInIcon, MenuIcon, RefreshCwIcon, SearchIcon, ShoppingCartIcon, UserIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useCart } from "../context/CartContext";
import { useCustomerAuth } from "../context/CustomerAuthContext";
import { useClickOutside } from "../hooks/useClickOutside";
import CategoriesDropdown from "../components/navbar/CategoriesDropdown";
import MobileMenu from "../components/navbar/MobileMenu";
import UserMenu from "../components/navbar/UserMenu";
import { useSellerLink } from "../components/navbar/useSellerLink";
import { signInReturnPath } from "../utils/customerRedirect";
import { navCatalogLinks, phoneViewport } from "../components/navbar/navConfig";
import NotificationBell from "../components/notifications/NotificationBell";
import StoreIcon from "../components/brand/StoreIcon";
import "./navbar.css";

const money = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

function NavSearch({ onSearched, query, setQuery, showSubmit = false }: {
  onSearched: () => void;
  query: string;
  setQuery: (value: string) => void;
  showSubmit?: boolean;
}) {
  const navigate = useNavigate();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = query.trim();
    if (!text) return;
    navigate(`/search?q=${encodeURIComponent(text)}`);
    setQuery("");
    onSearched();
  };
  return (
    <form onSubmit={submit} role="search" className="nav-search">
      <input type="search" enterKeyHint="search" placeholder="Search fresh produce, dairy, pantry…" aria-label="Search products" aria-keyshortcuts="/"
        value={query} onChange={(event) => setQuery(event.target.value)} />
      <SearchIcon aria-hidden="true" />
      {showSubmit && <button type="submit" className="nav-search-submit" aria-label="Submit search"><SearchIcon aria-hidden="true" /></button>}
      {query ? <button type="button" className="nav-search-clear" onClick={() => setQuery("")} aria-label="Clear search"><XIcon aria-hidden="true" /></button>
        : <kbd aria-hidden="true">/</kbd>}
    </form>
  );
}

const Navbar = ({ mobileNavigation }: { mobileNavigation: boolean }) => {
  const { user, isAuthenticated, loading: authLoading, error: authError, retrySession } = useCustomerAuth();
  const { cartCount, items } = useCart();
  const selling = useSellerLink(user);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [searchHidden, setSearchHidden] = useState(false);
  const [searchPassed, setSearchPassed] = useState(false);
  const [searchLocation, setSearchLocation] = useState<string | null>(null);
  const [desktopQuery, setDesktopQuery] = useState("");
  const [mobileQuery, setMobileQuery] = useState("");
  const navRef = useRef<HTMLElement>(null);
  const searchSlotRef = useRef<HTMLDivElement>(null);
  const searchPopupRef = useRef<HTMLDivElement>(null);
  const searchToggleRef = useRef<HTMLButtonElement>(null);
  const searchId = useId();
  const location = useLocation();
  const { pathname, key } = location;
  // Signing in or up brings the shopper back to the page they are on.
  const signInState = { from: signInReturnPath(location) };
  if (searchLocation !== null && searchLocation !== key) setSearchLocation(null);
  const searchPopup = mobileNavigation && searchPassed && searchLocation === key;
  const subtotal = items.reduce((sum, item) => sum + item.product.price * item.quantity, 0);

  const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), []);
  useClickOutside(navRef, closeMobileMenu, mobileMenuOpen);

  // Keep measuring the in-flow field while the header panel is open.
  useEffect(() => {
    const phone = window.matchMedia(phoneViewport);
    let last = window.scrollY, frame = 0;
    const update = () => {
      frame = 0;
      const y = window.scrollY;
      setScrolled(y > 4);
      const nav = navRef.current;
      if (mobileNavigation && phone.matches && nav) {
        const field = searchSlotRef.current?.querySelector("input");
        if (field) {
          const bounds = field.getBoundingClientRect();
          const passed = bounds.height > 0 && bounds.bottom <= nav.getBoundingClientRect().bottom;
          setSearchPassed(passed);
          if (!passed) setSearchLocation(null);
        }
      } else {
        setSearchPassed(false);
        setSearchLocation(null);
      }
      if (!mobileNavigation && Math.abs(y - last) > 8) {
        setSearchHidden(y > last && y > 160 && !document.activeElement?.closest(".nav-search-row"));
        last = y;
      }
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    const observer = mobileNavigation ? new ResizeObserver(onScroll) : null;
    if (searchSlotRef.current) observer?.observe(searchSlotRef.current);
    if (navRef.current) observer?.observe(navRef.current);
    onScroll();
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      observer?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [mobileNavigation]);

  const openSearchWithFocus = useCallback(() => {
    flushSync(() => setSearchLocation(key));
    searchPopupRef.current?.querySelector("input")?.focus({ preventScroll: true });
  }, [key]);

  useEffect(() => {
    if (!searchPopup) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !searchPopupRef.current?.contains(event.target) &&
        !searchToggleRef.current?.contains(event.target)) setSearchLocation(null);
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented ||
        (event.target instanceof Element && event.target.closest("dialog[open]"))) return;
      event.preventDefault();
      setSearchLocation(null);
      searchToggleRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, [searchPopup]);

  // "/" jumps to the search box, unless the shopper is already typing somewhere.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable=true]")) return;
      if (mobileNavigation && searchPassed && window.matchMedia(phoneViewport).matches) {
        event.preventDefault();
        openSearchWithFocus();
        return;
      }
      const input = [...document.querySelectorAll<HTMLInputElement>(".nav-search input")].find((element) => element.offsetParent !== null);
      if (!input) return;
      event.preventDefault();
      setSearchHidden(false);
      if (input.closest("[inert]")) requestAnimationFrame(() => input.focus());
      else input.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileNavigation, openSearchWithFocus, searchPassed]);

  const linkClass = ({ isActive }: { isActive: boolean }) => `nav-link${isActive ? " is-active" : ""}`;

  const hideSearch = !mobileNavigation && searchHidden && !mobileMenuOpen;
  const onMobileSearched = () => {
    closeMobileMenu();
    if (mobileNavigation) {
      const searchArea = searchPopup ? searchPopupRef.current : searchSlotRef.current;
      searchArea?.querySelector("input")?.blur();
      setSearchLocation(null);
      // A new search from the results page starts at the top. From any other page, ScrollMemory does that,
      // and scrolling here would move (and remember) the page being left instead.
      if (pathname === "/search") window.scrollTo({ top: 0, behavior: "instant" });
    }
  };
  return (
    <>
    <nav ref={navRef} aria-label="Main" className={`store-navbar${scrolled ? " is-scrolled" : ""}${hideSearch || (searchPassed && !searchPopup) ? " is-search-hidden" : ""}`}>
      <div className="nav-bar">
        {/* The compact header menu remains available on tablet and outside the shopping layout. */}
        <button type="button" className="nav-icon-btn nav-burger" onClick={() => setMobileMenuOpen((open) => !open)}
          aria-label={mobileMenuOpen ? "Close menu" : "Open menu"} aria-expanded={mobileMenuOpen} aria-controls="nav-menu">
          {mobileMenuOpen ? <XIcon aria-hidden="true" /> : <MenuIcon aria-hidden="true" />}
        </button>

        <Link to="/" onClick={closeMobileMenu} className="nav-brand" aria-label="GreenFarm home">
          <StoreIcon size={36} /><span aria-hidden="true">GreenFarm</span>
        </Link>

        <NavSearch query={desktopQuery} setQuery={setDesktopQuery} onSearched={closeMobileMenu} showSubmit />

        <div className="nav-actions">
          {mobileNavigation && searchPassed && (
            <button ref={searchToggleRef} type="button" className="nav-icon-btn nav-search-toggle" aria-controls={searchPopup ? searchId : undefined}
              aria-expanded={searchPopup} aria-label={searchPopup ? "Close search" : "Open search"}
              onClick={(event) => {
                if (searchPopup) setSearchLocation(null);
                else if (event.detail === 0) openSearchWithFocus();
                else setSearchLocation(key);
              }}>
              {searchPopup ? <XIcon aria-hidden="true" /> : <SearchIcon aria-hidden="true" />}
            </button>
          )}
          {user && !authLoading && <NotificationBell key={`${user._id}:${JSON.stringify(user.preferences?.notifications)}`} account="customer" ownerId={user._id} />}
          <div className="nav-desktop-account">
          <NavLink to={selling.link.path} className="nav-seller" onClick={closeMobileMenu}>{selling.link.name}</NavLink>
          {authLoading ? <span role="status" aria-label="Loading account" className="nav-account-loading" />
            : authError ? <button type="button" onClick={retrySession} className="nav-link" title={authError}>Retry account</button>
            : user ? <UserMenu key={user._id} user={user} selling={selling.link} onOpen={selling.refresh} />
            : <Link to="/login" state={signInState} className="nav-signin"><LogInIcon aria-hidden="true" /><span>Sign in</span></Link>}
          <Link to="/cart" onClick={closeMobileMenu} className={`nav-cart${cartCount > 0 ? " has-items" : ""}`}
            aria-label={cartCount > 0 ? `Basket, ${cartCount} item${cartCount === 1 ? "" : "s"}, ${money(subtotal)}` : "Basket, empty"}>
            <span className="nav-cart-icon">
              <ShoppingCartIcon aria-hidden="true" />
              {cartCount > 0 && <span className="nav-badge" aria-hidden="true">{cartCount > 99 ? "99+" : cartCount}</span>}
            </span>
          </Link>
          </div>
          {/* Phones: the basket lives in the header, beside the account (the bottom tabs have Vendors instead). */}
          {mobileNavigation && (
            <NavLink to="/cart" onClick={closeMobileMenu} className="nav-icon-btn nav-mobile-cart"
              aria-label={cartCount > 0 ? `Basket, ${cartCount} item${cartCount === 1 ? "" : "s"}` : "Basket, empty"}>
              <ShoppingCartIcon aria-hidden="true" />
              {cartCount > 0 && <span className="nav-badge" aria-hidden="true">{cartCount > 99 ? "99+" : cartCount}</span>}
            </NavLink>
          )}
          {authLoading ? <span role="status" aria-label="Loading account" className="nav-mobile-account nav-account-loading" />
            : authError ? <button type="button" onClick={retrySession} className="nav-mobile-account nav-icon-btn" aria-label="Retry account" title={authError}>
              <RefreshCwIcon aria-hidden="true" />
            </button>
            : user ? <UserMenu key={user._id} user={user} variant="phone" selling={selling.link} onOpen={selling.refresh} />
            : <NavLink to="/login" end state={signInState} className="nav-mobile-account nav-icon-btn" aria-label="Sign in to your account">
              <UserIcon aria-hidden="true" />
            </NavLink>}
        </div>
      </div>

      <div className="nav-links">
        <CategoriesDropdown />
        <NavLink to={navCatalogLinks.freshProduce} className={linkClass}>Fresh Produce</NavLink>
        <NavLink to={navCatalogLinks.groceries} className={linkClass}>Groceries</NavLink>
        <NavLink to="/vendors" className={linkClass}>Vendors</NavLink>
        <NavLink to="/deals" className={linkClass}>Deals</NavLink>
      </div>

      <MobileMenu open={mobileMenuOpen} onClose={closeMobileMenu} isAuthenticated={isAuthenticated || authLoading || !!authError} />
      {searchPopup && (
        <div ref={searchPopupRef} id={searchId} className="nav-search-popup">
          <NavSearch query={mobileQuery} setQuery={setMobileQuery} showSubmit onSearched={onMobileSearched} />
        </div>
      )}
    </nav>
    <div ref={searchSlotRef} className="nav-search-slot">
      <div className={`nav-search-row${hideSearch ? " is-hidden" : ""}${scrolled ? " is-scrolled" : ""}${searchPopup ? " is-covered" : ""}`}
        inert={hideSearch || (mobileNavigation && searchPassed)}>
        <NavSearch query={mobileQuery} setQuery={setMobileQuery} showSubmit={mobileNavigation} onSearched={onMobileSearched} />
      </div>
    </div>
    </>
  );
};

export default Navbar;
