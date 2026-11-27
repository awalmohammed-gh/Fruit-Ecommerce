import { LogInIcon, MenuIcon, SearchIcon, ShoppingCartIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useCart } from "../context/CartContext";
import { useCustomerAuth } from "../context/CustomerAuthContext";
import { useClickOutside } from "../hooks/useClickOutside";
import CategoriesDropdown from "../components/navbar/CategoriesDropdown";
import MobileMenu from "../components/navbar/MobileMenu";
import UserMenu from "../components/navbar/UserMenu";
import { navLinks } from "../components/navbar/navConfig";
import NotificationBell from "../components/notifications/NotificationBell";
import StoreIcon from "../components/brand/StoreIcon";
import "./navbar.css";

const money = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

// A product search box. There are two (in the bar, and under it on phones); "/" focuses whichever is showing.
function NavSearch({ onSearched }: { onSearched: () => void }) {
  const [query, setQuery] = useState("");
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
      {query ? <button type="button" className="nav-search-clear" onClick={() => setQuery("")} aria-label="Clear search"><XIcon aria-hidden="true" /></button>
        : <kbd aria-hidden="true">/</kbd>}
    </form>
  );
}

const Navbar = () => {
  const { user, isAuthenticated, loading: authLoading, error: authError, retrySession } = useCustomerAuth();
  const { cartCount, items } = useCart();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [searchHidden, setSearchHidden] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const location = useLocation();
  const { search, pathname } = location;
  const hasCategory = new URLSearchParams(search).has("category");
  const subtotal = items.reduce((sum, item) => sum + item.product.price * item.quantity, 0);

  const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), []);
  useClickOutside(navRef, closeMobileMenu, mobileMenuOpen);

  // Shadow once the page moves; on phones the search row tucks away while scrolling down and returns on the way up.
  useEffect(() => {
    let last = window.scrollY, frame = 0;
    const update = () => {
      frame = 0;
      const y = window.scrollY;
      setScrolled(y > 4);
      if (Math.abs(y - last) > 8) { setSearchHidden(y > last && y > 160); last = y; }
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); cancelAnimationFrame(frame); };
  }, []);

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
      input.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const linkClass = ({ isActive }: { isActive: boolean }) => `nav-link${isActive ? " is-active" : ""}`;

  const hideSearch = searchHidden && !mobileMenuOpen;
  return (
    <>
    <nav ref={navRef} aria-label="Main" className={`store-navbar${scrolled ? " is-scrolled" : ""}${hideSearch ? " is-search-hidden" : ""}`}>
      <div className="nav-bar">
        {/* Menu (tablet and phone) */}
        <button type="button" className="nav-icon-btn nav-burger" onClick={() => setMobileMenuOpen((open) => !open)}
          aria-label={mobileMenuOpen ? "Close menu" : "Open menu"} aria-expanded={mobileMenuOpen} aria-controls="nav-menu">
          {mobileMenuOpen ? <XIcon aria-hidden="true" /> : <MenuIcon aria-hidden="true" />}
        </button>

        <Link to="/" onClick={closeMobileMenu} className="nav-brand" aria-label="GreenFarm home">
          <StoreIcon size={36} /><span aria-hidden="true">GreenFarm</span>
        </Link>

        <div className="nav-links">
          {navLinks.slice(0, 2).map((link) => (
            <NavLink key={link.path} to={link.path} end className={({ isActive }) => linkClass({ isActive: isActive && !hasCategory })}>{link.name}</NavLink>
          ))}
          <CategoriesDropdown />
          {navLinks.slice(2).map((link) => <NavLink key={link.path} to={link.path} className={linkClass}>{link.name}</NavLink>)}
        </div>

        <NavSearch onSearched={closeMobileMenu} />

        <div className="nav-actions">
          {user && !authLoading && <NotificationBell key={`${user._id}:${JSON.stringify(user.preferences?.notifications)}`} account="customer" ownerId={user._id} />}
          <Link to="/cart" onClick={() => { closeMobileMenu(); window.scrollTo(0, 0); }} className={`nav-cart${cartCount > 0 ? " has-items" : ""}`}
            aria-label={cartCount > 0 ? `Basket, ${cartCount} item${cartCount === 1 ? "" : "s"}, ${money(subtotal)}` : "Basket, empty"}>
            <span className="nav-cart-icon">
              <ShoppingCartIcon aria-hidden="true" />
              {cartCount > 0 && <span className="nav-badge" aria-hidden="true">{cartCount > 99 ? "99+" : cartCount}</span>}
            </span>
            {cartCount > 0 && <span className="nav-cart-total" aria-hidden="true">{money(subtotal)}</span>}
          </Link>
          {authLoading ? <span role="status" aria-label="Loading account" className="nav-account-loading" />
            : authError ? <button type="button" onClick={retrySession} className="nav-link" title={authError}>Retry account</button>
            : user ? <UserMenu key={user._id} user={user} />
            : <Link to="/login" state={{ from: pathname + search }} className="nav-signin"><LogInIcon aria-hidden="true" /><span>Sign in</span></Link>}
        </div>
      </div>

      <MobileMenu open={mobileMenuOpen} onClose={closeMobileMenu} isAuthenticated={isAuthenticated || authLoading || !!authError} />
    </nav>
    {/* Phones: search on its own strip, sticky just under the bar. It slides up behind the bar while scrolling
        down instead of collapsing, so the page never changes height under the shopper's finger. */}
    <div className={`nav-search-row${hideSearch ? " is-hidden" : ""}${scrolled ? " is-scrolled" : ""}`} inert={hideSearch}>
      <NavSearch onSearched={closeMobileMenu} />
    </div>
    </>
  );
};

export default Navbar;
