/**
 * CategoryAccordion: the categories on phones and tablets, where nothing can be hovered: each main category is a row that
 * opens to show its subcategories, and a subcategory opens to show its products. One of each is open at a time.
 * Module: components/navbar. Used by MobileBottomNav (the phone's Categories sheet) and MobileMenu (the tablet menu),
 * which only render it once they open.
 * Props: onNavigate, called with the click when a link is followed (to close the menu).
 * State: which category and which subcategory are open; the current page's at first. Data: useCategoryMenu, the same list
 * as the desktop menu.
 */
import { ArrowRightIcon, ChevronDownIcon, ShoppingBasketIcon } from "lucide-react";
import { useId, useState, type MouseEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { sizedImage } from "../../utils/links";
import { productCount, type MenuLink } from "../../utils/categoryMenu";
import { useCategoryMenu } from "./useMenuCategories";

/** A row that shows or hides what is under it. */
function Section({ open, onToggle, label, className, children }: { open: boolean; onToggle: () => void; label: ReactNode; className: string; children: ReactNode }) {
  const id = useId();
  return (
    <li className={open ? "is-open" : undefined}>
      <button type="button" className={className} aria-expanded={open} aria-controls={open ? id : undefined} onClick={onToggle}>
        {label}<ChevronDownIcon aria-hidden="true" />
      </button>
      {open && <ul id={id} className="nav-acc-items">{children}</ul>}
    </li>
  );
}

/** A category's or subcategory's name, with how many products it has under it. */
const Label = ({ name, count }: { name: string; count: number | null }) => (
  <span className="nav-mega-label">
    <span>{name}</span>
    {count !== null && <span className="nav-mega-count">{productCount(count)}</span>}
  </span>
);

export default function CategoryAccordion({ onNavigate }: { onNavigate: (event: MouseEvent<HTMLAnchorElement>) => void }) {
  const { menu, loading, error, reload, here, activeSubcategory, activeType } = useCategoryMenu(true);
  // undefined until a row is pressed; "" when the open one was closed.
  const [chosen, setChosen] = useState<string>();
  const [chosenGroup, setChosenGroup] = useState<string>();
  const opened = chosen ?? here?.slug;
  const openedGroup = chosenGroup ?? activeSubcategory;

  if (!menu.length) return (
    <p className="nav-acc-note" role="status">
      {error ? <>Categories are unavailable. <button type="button" onClick={reload}>Try again</button></> : loading ? "Loading categories…" : "No categories are available."}
    </p>
  );
  const viewAll = (name: string, path: string, current: boolean) => (
    <li><Link to={path} onClick={onNavigate} aria-current={current ? "page" : undefined} className="nav-acc-all">View all {name} <ArrowRightIcon aria-hidden="true" /></Link></li>
  );
  const links = (items: MenuLink[]) => items.map((item) => (
    <li key={item.code}><Link to={item.path} onClick={onNavigate} aria-current={item.code === activeType ? "page" : undefined}>{item.name}</Link></li>
  ));
  return (
    <ul className="nav-acc">
      {menu.map((category) => {
        const { slug, name, path, photo, count, groups } = category;
        const current = here === category && !activeSubcategory;
        const label = <>
          <span className="nav-mega-photo" aria-hidden="true">
            {photo ? <img src={sizedImage(photo, 96)} alt="" width={40} height={40} loading="lazy" /> : <ShoppingBasketIcon />}
          </span>
          <Label name={name} count={count} />
        </>;
        if (!groups.length) return <li key={slug}><Link to={path} onClick={onNavigate} aria-current={current ? "page" : undefined} className="nav-acc-row">{label}<ArrowRightIcon aria-hidden="true" /></Link></li>;
        return (
          <Section key={slug} className="nav-acc-row" label={label} open={slug === opened} onToggle={() => { setChosen(slug === opened ? "" : slug); setChosenGroup(""); }}>
            {viewAll(name, path, current)}
            {groups.length === 1 ? links(groups[0]!.items) : groups.map((group) => (
              <Section key={group.code} className="nav-acc-group" label={<Label name={group.name} count={group.count} />}
                open={group.code === openedGroup} onToggle={() => setChosenGroup(group.code === openedGroup ? "" : group.code)}>
                {viewAll(group.name, group.path, group.code === activeSubcategory && !activeType)}
                {links(group.items)}
              </Section>
            ))}
          </Section>
        );
      })}
    </ul>
  );
}
