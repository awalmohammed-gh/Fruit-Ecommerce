/**
 * CategoryAccordion: the categories on phones and tablets: each food category is a row that opens, when tapped, to show
 * its products under it, one category at a time. Module: components/navbar. Used by MobileBottomNav (the phone's
 * Categories sheet) and MobileMenu (the tablet menu), which only render it once they open.
 * Props: onNavigate, called with the click when a link is followed (to close the menu).
 * State: chosen, the open category; the current page's at first. Data: useCategoryMenu, the same list as the desktop menu
 * and the same single request, so opening a category asks for nothing.
 */
import { ArrowRightIcon, ChevronDownIcon, ShoppingBasketIcon } from "lucide-react";
import { useId, useState, type MouseEvent } from "react";
import { Link } from "react-router-dom";
import { productCount } from "../../utils/categoryMenu";
import { sizedImage } from "../../utils/links";
import { useCategoryMenu } from "./useMenuCategories";

export default function CategoryAccordion({ onNavigate }: { onNavigate: (event: MouseEvent<HTMLAnchorElement>) => void }) {
  const id = useId();
  const { menu, loading, error, reload, here, activeType } = useCategoryMenu(true);
  // undefined until a row is pressed; "" when the open one was closed.
  const [chosen, setChosen] = useState<string>();
  const opened = chosen ?? here?.category.code;

  if (!menu.length) return (
    <p className="nav-acc-note" role="status">
      {error ? <>Categories are unavailable. <button type="button" onClick={reload}>Try again</button></> : loading ? "Loading categories…" : "No categories are available."}
    </p>
  );
  return (
    <ul className="nav-acc">
      {menu.map((category) => {
        const { code, name, path, photo, count, items, parent } = category;
        const open = code === opened, panel = `${id}-${code}`;
        const current = here?.exact && here.category === category && !activeType ? "page" : undefined;
        const label = <>
          <span className="nav-mega-photo" aria-hidden="true">
            {photo ? <img src={sizedImage(photo, 96)} alt="" width={40} height={40} loading="lazy" /> : <ShoppingBasketIcon />}
          </span>
          <span className="nav-mega-label">
            <span>{name}</span>
            {count !== null && <span className="nav-mega-count">{productCount(count)}</span>}
          </span>
        </>;
        return (
          <li key={code} className={open ? "is-open" : undefined}>
            {/* A category that isn't divided further has nothing to open, so its row leads straight to its products. */}
            {items.length === 0 ? <Link to={path} onClick={onNavigate} aria-current={current} className="nav-acc-row">{label}<ArrowRightIcon aria-hidden="true" /></Link> : <>
              <button type="button" className="nav-acc-row" aria-expanded={open} aria-controls={open ? panel : undefined} onClick={() => setChosen(open ? "" : code)}>
                {label}<ChevronDownIcon aria-hidden="true" />
              </button>
              {open && (
                <ul id={panel} className="nav-acc-items">
                  <li><Link to={path} onClick={onNavigate} aria-current={current} className="nav-acc-all" aria-label={`View all products in ${name}`}>View all products <ArrowRightIcon aria-hidden="true" /></Link></li>
                  {items.map((item) => (
                    <li key={item.code}><Link to={item.path} onClick={onNavigate} aria-current={item.code === activeType ? "page" : undefined}>{item.name}</Link></li>
                  ))}
                  {parent && <li><Link to={parent.path} onClick={onNavigate} className="nav-acc-parent">More in {parent.name}</Link></li>}
                </ul>
              )}
            </>}
          </li>
        );
      })}
    </ul>
  );
}
