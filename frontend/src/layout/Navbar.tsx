/**
 * The storefront header: logo, search, notifications, the selling button, the account menu and the basket, and the row
 * of links (components/navbar/CategoryNav.tsx: All Products, Vendors, Deals and the categories). Module: layout.
 * Phones: only the search box, which stays at the top while the page scrolls; the row of links is under it and scrolls
 * away. Everything else is in the bottom tabs (components/navbar/MobileBottomNav.tsx).
 * The selling button and the account menu's selling link come from useSellerLink (one request, made by AppLayout): "Become a
 * Seller" by default, "Seller Dashboard" for a member of an approved seller business, "Seller Application" while an
 * application is being reviewed. Display only; the seller pages check membership on the server.
 */
import { LogInIcon, MenuIcon, SearchIcon, ShoppingCartIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useCart } from "../context/CartContext";
import { useCustomerAuth } from "../context/CustomerAuthContext";
import { useClickOutside } from "../hooks/useClickOutside";
import CategoryNav from "../components/navbar/CategoryNav";
import MobileMenu from "../components/navbar/MobileMenu";
import UserMenu from "../components/navbar/UserMenu";
import type { useSellerLink } from "../components/navbar/useSellerLink";
import { signInReturnPath } from "../utils/customerRedirect";
import { noticeVersion } from "../hooks/useNotifications";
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

const Navbar = ({ mobileNavigation, selling }: { mobileNavigation: boolean; selling: ReturnType<typeof useSellerLink> }) => {
  const { user, isAuthenticated, loading: authLoading, error: authError, retrySession } = useCustomerAuth();
  const { cartCount, items } = useCart();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [searchHidden, setSearchHidden] = useState(false);
  const [desktopQuery, setDesktopQuery] = useState("");
  const [mobileQuery, setMobileQuery] = useState("");
  const navRef = useRef<HTMLElement>(null);
  const searchSlotRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const { pathname } = location;
  // Signing in or up brings the shopper back to the page they are on.
  const signInState = { from: signInReturnPath(location) };
  const subtotal = items.reduce((sum, item) => sum + item.product.price * item.quantity, 0);

  const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), []);
  useClickOutside(navRef, closeMobileMenu, mobileMenuOpen);

  useEffect(() => {
    let last = window.scrollY, frame = 0;
    const update = () => {
      frame = 0;
      const y = window.scrollY;
      setScrolled(y > 4);
      if (!mobileNavigation && Math.abs(y - last) > 8) {
        setSearchHidden(y > last && y > 160 && !document.activeElement?.closest(".nav-search-row"));
        last = y;
      }
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => { window.removeEventListener("scroll", onScroll); cancelAnimationFrame(frame); };
  }, [mobileNavigation]);

  // "/" jumps to the search box, unless the shopper is already typing somewhere.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable=true]")) return;
      const input = [...document.querySelectorAll<HTMLInputElement>(".nav-search input")].find((element) => element.offsetParent !== null);
      if (!input) return;
      event.preventDefault();
      setSearchHidden(false);
      if (input.closest("[inert]")) requestAnimationFrame(() => input.focus());
      else input.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const hideSearch = !mobileNavigation && searchHidden && !mobileMenuOpen;
  const onMobileSearched = () => {
    closeMobileMenu();
    if (mobileNavigation) {
      searchSlotRef.current?.querySelector("input")?.blur();
      // A new search from the results page starts at the top. From any other page, ScrollMemory does that,
      // and scrolling here would move (and remember) the page being left instead.
      if (pathname === "/search") window.scrollTo({ top: 0, behavior: "instant" });
    }
  };
  return (
    <>
    <nav ref={navRef} aria-label="Main" className={`store-navbar${scrolled ? " is-scrolled" : ""}${hideSearch ? " is-search-hidden" : ""}`}>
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
          {user && !authLoading && <NotificationBell key={user._id} account="customer" ownerId={user._id} version={noticeVersion(user)} />}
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
        </div>
      </div>

      <CategoryNav place="bar" />

      <MobileMenu open={mobileMenuOpen} onClose={closeMobileMenu} isAuthenticated={isAuthenticated || authLoading || !!authError} />
    </nav>
    <div ref={searchSlotRef} className="nav-search-slot">
      <div className={`nav-search-row${hideSearch ? " is-hidden" : ""}${scrolled ? " is-scrolled" : ""}`} inert={hideSearch}>
        <NavSearch query={mobileQuery} setQuery={setMobileQuery} showSubmit={mobileNavigation} onSearched={onMobileSearched} />
      </div>
      {/* Phones: the same row, under the search box; it scrolls away with the page. */}
      {mobileNavigation && <CategoryNav place="phone" />}
    </div>
    </>
  );
};

export default Navbar;
