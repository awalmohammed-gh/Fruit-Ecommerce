/**
 * The Categories page (/categories): every main category down the left side, and what is inside the chosen one beside it.
 * Opened by the Categories tab on phones; it also works on wider screens. Parent: AppLayout.
 * Left: a rail that stays in place while the page scrolls, one photo and name per category. Right: a green card with the
 * category and "Shop all", then its subcategories, each with a tile per product type, and a link to the next category.
 * A tile shows a photo of one of its own products, or a drawing (components/category/typeIcons.ts) while it has none.
 * Subcategories and types with products come first; the others say "None yet" and still open, so a shopper is never told less than is true.
 * The chosen category is in the address (?show=grains-cereals-legumes), so Back from a list of products returns to it. Choosing another
 * replaces the address, so Back leaves the page instead of stepping through every category looked at.
 * Data: useCategoryMenu, the same lists as the header's drop-downs (fetched once per visit).
 */
import { ArrowRightIcon, ShoppingBasketIcon } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { typeIcon } from "../components/category/typeIcons";
import { useCategoryMenu } from "../components/navbar/useMenuCategories";
import type { TypeSummary } from "../frontApisRoute/productTypes";
import { categoriesPath, productCount, stockedFirst, type MenuCategory, type MenuGroup } from "../utils/categoryMenu";
import { sizedImage } from "../utils/links";
import "./categories.css";

/** Soft backgrounds behind the pictures, one per category in turn. */
const TINTS = ["#e4efdc", "#fbe6d3", "#f7ecc9", "#e3ece6"];

function Tiles({ group, types }: { group: MenuGroup; types: TypeSummary | null }) {
  return (
    <ul className="cats-tiles">
      {stockedFirst(group.items, types).map((item) => {
        const found = types?.[item.code], Icon = typeIcon(item.name, group.name);
        return (
          <li key={item.code}>
            <Link to={item.path} className={`cats-tile${types && !found ? " is-empty" : ""}`}>
              <span className="cats-tile-picture" aria-hidden="true">
                {found?.image ? <img src={sizedImage(found.image, 320)} alt="" width={160} height={110} loading="lazy" /> : <Icon />}
              </span>
              <span className="cats-tile-name">{item.name}</span>
              {types && <span className="cats-tile-count">{found ? productCount(found.count) : "None yet"}</span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Inside({ category, next, types, choose, fresh }: { category: MenuCategory; next: MenuCategory | undefined; types: TypeSummary | null; choose: () => void; fresh: boolean }) {
  const { name, path, photo, count, groups } = category;
  const several = groups.length > 1;
  return (
    <section className={`cats-inside${fresh ? "" : " is-changed"}`} aria-labelledby="cats-title">
      <Link to={path} className="cats-hero">
        <div className="cats-hero-text">
          <h1 id="cats-title">{name}</h1>
          <span className="cats-hero-count">{count ? productCount(count) : "No products yet"}</span>
          <span className="cats-hero-button">Shop all <ArrowRightIcon aria-hidden="true" /></span>
        </div>
        <span className="cats-hero-photo" aria-hidden="true">
          {photo ? <img src={sizedImage(photo, 320)} alt="" width={120} height={120} /> : <ShoppingBasketIcon />}
        </span>
      </Link>
      {[...groups].sort((a, b) => Number(!!b.count) - Number(!!a.count)).filter((group) => group.items.length).map((group) => (
        <section key={group.code} className="cats-group" aria-labelledby={`cats-${group.code}`}>
          <div className="cats-group-head">
            <h2 id={`cats-${group.code}`}>{several ? group.name : "Shop by type"}</h2>
            {several && <Link to={group.path} aria-label={`See all ${group.name}`}><ArrowRightIcon aria-hidden="true" /></Link>}
          </div>
          <Tiles group={group} types={types} />
        </section>
      ))}
      {next && (
        <Link to={categoriesPath(next.slug)} replace onClick={choose} className="cats-next">
          <span><small>Next category</small>{next.name}</span><ArrowRightIcon aria-hidden="true" />
        </Link>
      )}
    </section>
  );
}

export default function Categories() {
  const { menu, types, loading, error, reload } = useCategoryMenu(true);
  const [params] = useSearchParams();
  const shown = menu.findIndex((category) => category.slug === params.get("show"));
  const index = Math.max(shown, 0), category = menu[index];
  const pageRef = useRef<HTMLDivElement>(null), railRef = useRef<HTMLUListElement>(null);

  // Keeps the chosen category in sight in the rail, without moving the page.
  useEffect(() => {
    const rail = railRef.current, row = rail?.children[index];
    if (!rail || !(row instanceof HTMLElement)) return;
    rail.scrollTo({ top: row.offsetTop - (rail.clientHeight - row.offsetHeight) / 2, left: 0, behavior: "instant" });
  }, [index, menu.length]);

  // Another category starts at its own top, just under the header; the search box stays away if it had scrolled off.
  // The first category arrives with the page (components/navbar/categoriesMotion.ts); only later ones fade in themselves.
  const [fresh, setFresh] = useState(true);
  const choose = () => {
    setFresh(false);
    const page = pageRef.current;
    if (!page) return;
    const top = page.getBoundingClientRect().top + window.scrollY - parseFloat(getComputedStyle(page).scrollMarginTop);
    if (window.scrollY > top) window.scrollTo({ top, behavior: "instant" });
  };

  if (!category) return (
    <div className="cats is-waiting">
      {loading ? <>
        <p className="sr-only" role="status">Loading categories…</p>
        <div className="cats-rail" aria-hidden="true">{Array.from({ length: 7 }, (_, key) => <span key={key} className="cats-bone is-round" />)}</div>
        <div className="cats-inside" aria-hidden="true"><span className="cats-bone is-hero" /><div className="cats-tiles">{Array.from({ length: 6 }, (_, key) => <span key={key} className="cats-bone is-tile" />)}</div></div>
      </> : <div className="cats-note" role="status">
        <h1>Categories</h1>
        <p>{error ? "The categories couldn't be loaded." : "There are no categories yet."}</p>
        {error ? <button type="button" onClick={reload}>Try again</button> : <Link to="/products">See all products</Link>}
      </div>}
    </div>
  );
  return (
    <div ref={pageRef} className="cats" style={{ "--cats-tint": TINTS[index % TINTS.length] } as CSSProperties}>
      <nav aria-label="Categories" className="cats-side">
        <ul ref={railRef} className="cats-rail">
          {menu.map(({ slug, name, photo }, position) => (
            <li key={slug}>
              <Link to={categoriesPath(slug)} replace onClick={choose} aria-current={position === index ? "true" : undefined}>
                <span className="cats-rail-photo" aria-hidden="true">
                  {photo ? <img src={sizedImage(photo, 96)} alt="" width={48} height={48} loading="lazy" /> : <ShoppingBasketIcon />}
                </span>
                {name}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <Inside key={category.slug} category={category} next={menu[index + 1]} types={types} choose={choose} fresh={fresh} />
    </div>
  );
}
