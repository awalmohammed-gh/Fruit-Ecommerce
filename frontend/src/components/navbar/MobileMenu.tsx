/**
 * MobileMenu: the tablet and phone menu opened from the header: page links, every category as a round photo and, for
 * guests, the sign-in buttons. Module: components/navbar. Props: open, onClose, isAuthenticated.
 * The closed menu is only collapsed, so its photos load the first time it opens.
 */
import { HomeIcon, LayoutGridIcon, ShoppingBasketIcon, TagIcon } from "lucide-react";
import { useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { navLinks } from "./navConfig";
import { sizedImage } from "../../utils/links";
import { signInReturnPath } from "../../utils/customerRedirect";
import { useActiveCategory, useMenuCategories } from "./useMenuCategories";

interface MobileMenuProps {
  open: boolean;
  onClose: () => void;
  isAuthenticated: boolean;
}

const icons: Record<string, typeof HomeIcon> = { "/": HomeIcon, "/products": LayoutGridIcon, "/deals": TagIcon };

// Tablet and phone menu: the page links, every category as a round photo (like the home page), and for
// guests, sign-in buttons.
const MobileMenu = ({ open, onClose, isAuthenticated }: MobileMenuProps) => {
  const activeSlug = useActiveCategory();
  const signInState = { from: signInReturnPath(useLocation()) };
  // The closed menu is only collapsed, so its photos would otherwise download with every page.
  const [opened, setOpened] = useState(false);
  if (open && !opened) setOpened(true);
  const categories = useMenuCategories(open || opened);

  return (
    <div id="nav-menu" className={`nav-menu${open ? " is-open" : ""}`} inert={!open}>
      <div className="nav-menu-inner">
        <div className="nav-menu-body">
          <div className="nav-menu-links">
            {navLinks.map((link) => {
              const Icon = icons[link.path] ?? LayoutGridIcon;
              return (
                <NavLink key={link.path} to={link.path} end={link.path !== "/deals"} onClick={onClose}
                  className={({ isActive }) => `nav-menu-link${isActive && !activeSlug ? " is-active" : ""}`}>
                  <Icon aria-hidden="true" />{link.name}
                </NavLink>
              );
            })}
          </div>

          {categories.length > 0 && <>
            <p className="nav-menu-title">Shop by category</p>
            <div className="nav-menu-cats">
              {categories.map((category) => (
                <Link key={category.slug} to={`/category/${encodeURIComponent(category.slug)}`} onClick={onClose}
                  className={`nav-menu-cat${activeSlug === category.slug ? " is-current" : ""}`} aria-current={activeSlug === category.slug ? "page" : undefined}>
                  <span className="nav-mega-photo" aria-hidden="true">
                    {category.photo ? opened && <img src={sizedImage(category.photo, 120)} alt="" width={56} height={56} /> : <ShoppingBasketIcon />}
                  </span>
                  {category.name}
                </Link>
              ))}
            </div>
          </>}

          {!isAuthenticated && (
            <div className="nav-menu-account">
              <Link to="/login" state={signInState} onClick={onClose}>Sign in</Link>
              <Link to="/login?mode=signup" state={signInState} onClick={onClose}>Create account</Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default MobileMenu;
