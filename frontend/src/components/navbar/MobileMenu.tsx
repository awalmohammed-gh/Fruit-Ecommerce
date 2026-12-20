/**
 * MobileMenu: the tablet menu opened from the header: page links, the food categories (CategoryAccordion) and, for
 * guests, the sign-in buttons. Module: components/navbar. Props: open, onClose, isAuthenticated.
 * The closed menu is only collapsed, so the categories and their photos load the first time it opens.
 */
import { HomeIcon, LayoutGridIcon, TagIcon } from "lucide-react";
import { useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { navLinks } from "./navConfig";
import { signInReturnPath } from "../../utils/customerRedirect";
import CategoryAccordion from "./CategoryAccordion";
import { useActiveCategory } from "./useMenuCategories";

interface MobileMenuProps {
  open: boolean;
  onClose: () => void;
  isAuthenticated: boolean;
}

const icons: Record<string, typeof HomeIcon> = { "/": HomeIcon, "/products": LayoutGridIcon, "/deals": TagIcon };

const MobileMenu = ({ open, onClose, isAuthenticated }: MobileMenuProps) => {
  const activeSlug = useActiveCategory();
  const signInState = { from: signInReturnPath(useLocation()) };
  const [opened, setOpened] = useState(false);
  if (open && !opened) setOpened(true);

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

          {opened && <>
            <p className="nav-menu-title">Shop by category</p>
            <CategoryAccordion onNavigate={onClose} />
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
