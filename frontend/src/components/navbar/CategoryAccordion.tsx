/**
 * CategoryAccordion: the categories on phones and tablets, where nothing can be hovered: each food category is a row that
 * opens to show its products, one at a time. Module: components/navbar. Used by MobileBottomNav (the phone's Categories
 * sheet) and MobileMenu (the tablet menu), which only render it once they open.
 * Props: onNavigate, called with the click when a link is followed (to close the menu).
 * State: which category is open; the current page's at first. Data: useCategoryMenu, the same list as the desktop menu.
 */
import { ArrowRightIcon, ChevronDownIcon, ShoppingBasketIcon } from "lucide-react";
import { useId, useState, type MouseEvent } from "react";
import { Link } from "react-router-dom";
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
        const open = category.code === opened, panel = `${id}-${category.code}`;
        const current = here?.exact && here.category === category && !activeType ? "page" : undefined;
        const label = <>
          <span className="nav-mega-photo" aria-hidden="true">
            {category.photo ? <img src={sizedImage(category.photo, 96)} alt="" width={36} height={36} loading="lazy" /> : <ShoppingBasketIcon />}
          </span>
          <span className="nav-acc-name">{category.name}</span>
        </>;
        return (
          <li key={category.code} className={open ? "is-open" : undefined}>
            {category.items.length === 0 ? <Link to={category.path} onClick={onNavigate} aria-current={current} className="nav-acc-row">{label}</Link> : <>
              <button type="button" className="nav-acc-row" aria-expanded={open} aria-controls={open ? panel : undefined} onClick={() => setChosen(open ? "" : category.code)}>
                {label}<ChevronDownIcon aria-hidden="true" />
              </button>
              {open && (
                <ul id={panel} className="nav-acc-items">
                  <li><Link to={category.path} onClick={onNavigate} aria-current={current} className="nav-acc-all">View all {category.name} <ArrowRightIcon aria-hidden="true" /></Link></li>
                  {category.items.map((item) => (
                    <li key={item.code}><Link to={item.path} onClick={onNavigate} aria-current={item.code === activeType ? "page" : undefined}>{item.name}</Link></li>
                  ))}
                  {category.parent && <li><Link to={category.parent.path} onClick={onNavigate} className="nav-acc-parent">More in {category.parent.name}</Link></li>}
                </ul>
              )}
            </>}
          </li>
        );
      })}
    </ul>
  );
}
