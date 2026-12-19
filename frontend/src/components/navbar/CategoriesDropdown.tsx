/**
 * CategoriesDropdown: the header's "All categories" menu on large screens, with each category's photo and links to all
 * products and deals. Module: components/navbar. The photos load the first time the menu opens, so they never compete
 * with the page's own pictures.
 * The panel is as wide as the page's content (the home page banner's width). While it is open the rest of the page is
 * blurred under a backdrop: a press there only closes the menu. Moving on with Tab closes it too.
 * Hooks: useMenuCategories, useActiveCategory (highlights the open category).
 */
import { ArrowRightIcon, ChevronDownIcon, MenuIcon, ShoppingBasketIcon, TagIcon } from "lucide-react";
import { useCallback, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { useClickOutside } from "../../hooks/useClickOutside";
import { sizedImage } from "../../utils/links";
import { useActiveCategory, useMenuCategories } from "./useMenuCategories";

const CategoriesDropdown = () => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  // The closed panel is only hidden, so its photos would otherwise download with every page, competing
  // with the hero image. They load the first time it opens and stay for the closing animation.
  const [opened, setOpened] = useState(false);
  if (open && !opened) setOpened(true);
  const categories = useMenuCategories(open || opened);
  useClickOutside(ref, close, open);
  const activeSlug = useActiveCategory();
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && open) { close(); button.current?.focus(); }
  };

  // Tabbing past the last link would move into the blurred page. (A press on the panel itself has no new target.)
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close();
  };

  return (
    <div ref={ref} className="nav-categories" onKeyDown={onKeyDown} onBlur={onBlur}>
      <button ref={button} type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-controls="nav-categories-panel"
        className={`nav-link${activeSlug ? " is-active" : ""}`}>
        <MenuIcon aria-hidden="true" /> All Categories <ChevronDownIcon aria-hidden="true" />
      </button>

      <div id="nav-categories-panel" className={`nav-mega${open ? " is-open" : ""}`} inert={!open}>
        <p className="nav-mega-title">Shop by category</p>
        <div className="nav-mega-grid">
          {categories.map((category) => (
            <Link key={category.slug} to={`/category/${encodeURIComponent(category.slug)}`} onClick={close}
              className={`nav-mega-item${activeSlug === category.slug ? " is-current" : ""}`} aria-current={activeSlug === category.slug ? "page" : undefined}>
              <span className="nav-mega-photo" aria-hidden="true">
                {category.photo ? opened && <img src={sizedImage(category.photo, 96)} alt="" width={46} height={46} /> : <ShoppingBasketIcon />}
              </span>
              <span className="min-w-0">
                <span className="nav-mega-name">{category.name}</span>
                <span className="nav-mega-count">{category.productCount} {category.productCount === 1 ? "product" : "products"}</span>
              </span>
            </Link>
          ))}
        </div>
        <div className="nav-mega-foot">
          <Link to="/products" onClick={close}>Browse all products <ArrowRightIcon aria-hidden="true" /></Link>
          <Link to="/deals" onClick={close}><TagIcon aria-hidden="true" />Today's deals</Link>
        </div>
      </div>
      {/* On the page itself: inside the header, the header's own blur effect would keep it to the header's box. */}
      {createPortal(<div className={`nav-backdrop${open ? " is-open" : ""}`} aria-hidden="true" onClick={close} />, document.body)}
    </div>
  );
};

export default CategoriesDropdown;
