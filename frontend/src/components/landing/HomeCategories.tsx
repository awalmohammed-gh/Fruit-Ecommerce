/**
 * "Shop by Category" on the home page: GreenFarm's main categories as small round photos in one sliding row,
 * then "All products". Feature: storefront discovery. Not reusable outside the home page.
 * Props: none. State: whether the row can slide back or forward (shows or hides the arrow buttons).
 * Hooks: useStoreCategories (the store's list; names, photos and counts), useSiteContent (the section heading).
 * The main categories always show, in order (utils/categoryPhotos storefrontCategories), even while the list loads,
 * so the row never jumps; retired categories never show. Swipe or scroll the row; on wider screens the arrows slide it.
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronLeft, ChevronRight, ShoppingBasket } from "lucide-react";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { useSiteContent } from "../../hooks/useSiteContent";
import { responsiveImage } from "../../utils/links";
import { storefrontCategories } from "../../utils/categoryPhotos";

export default function HomeCategories() {
  const { data, error, reload } = useStoreCategories();
  const heading = useSiteContent().data?.sections.categories;
  const categories = storefrontCategories(data?.categories);
  const row = useRef<HTMLUListElement>(null);
  const [ends, setEnds] = useState({ back: false, forward: false });

  // Shows each arrow only when there is more to see that way. Runs on scroll and whenever the row changes size.
  useEffect(() => {
    const list = row.current;
    if (!list) return;
    const measure = () => setEnds({
      back: list.scrollLeft > 4,
      forward: list.scrollLeft + list.clientWidth < list.scrollWidth - 4,
    });
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    list.addEventListener("scroll", measure, { passive: true });
    return () => { observer.disconnect(); list.removeEventListener("scroll", measure); };
  }, []);

  /** Slides the row by most of its visible width. */
  const slide = (direction: 1 | -1) => {
    const list = row.current;
    if (!list) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.scrollBy({ left: direction * list.clientWidth * 0.8, behavior: smooth ? "smooth" : "auto" });
  };

  return (
    <section id="categories" className="home-categories" aria-labelledby="categories-heading">
      <div className="home-section-heading">
        <div>
          <h2 id="categories-heading">{heading?.heading || "Shop by Category"}</h2>
          {heading?.description && heading.description !== "From fresh picks to the essentials you reach for every day." &&
            <p className="home-section-detail">{heading.description}</p>}
        </div>
        <Link to="/products" className="home-section-link" aria-label="View all categories in the shop">
          View all <ArrowRight aria-hidden="true" />
        </Link>
      </div>
      <div className="category-slider">
        {ends.back && (
          <button type="button" className="category-slide category-slide-back" onClick={() => slide(-1)} aria-label="Show earlier categories">
            <ChevronLeft aria-hidden="true" />
          </button>
        )}
        <ul ref={row} className="category-row">
          {categories.map((category) => (
            <li key={category.slug}>
              <Link to={`/category/${encodeURIComponent(category.slug)}`} className="category-chip">
                <span className="category-chip-photo">
                  {category.photo
                    ? <img {...responsiveImage(category.photo, 160, "5rem")} alt="" loading="lazy" decoding="async" width="80" height="80" />
                    : <ShoppingBasket aria-hidden="true" />}
                </span>
                <span className="category-chip-name">{category.name}</span>
              </Link>
            </li>
          ))}
          <li>
            <Link to="/products" className="category-chip category-chip-all">
              <span className="category-chip-photo"><ShoppingBasket aria-hidden="true" /></span>
              <span className="category-chip-name">All products</span>
            </Link>
          </li>
        </ul>
        {ends.forward && (
          <button type="button" className="category-slide category-slide-forward" onClick={() => slide(1)} aria-label="Show more categories">
            <ChevronRight aria-hidden="true" />
          </button>
        )}
      </div>
      {error && (
        <p className="category-retry">
          The category list is temporarily unavailable. <button onClick={reload}>Try again</button>
        </p>
      )}
    </section>
  );
}
