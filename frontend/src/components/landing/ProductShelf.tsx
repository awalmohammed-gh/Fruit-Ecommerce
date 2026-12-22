/**
 * One titled row of product cards on the home page (2026-12-22 redesign): Sponsored Products, Affordable Finds, Popular
 * Products, Deals, the category rows and Recently Viewed all use it. Feature: storefront landing page.
 *
 * Props: id (also the cache key, unless `cacheKey` is given), title and optional detail; load (where the cards come
 * from: one request, at most `limit` cards); links ("See all" pages); tone (the row's background: sponsored, deals,
 * store (the paid Official Store row) or plain); badge (labels beside the title, such as Sponsored); sponsored (marks every card "Sponsored", only for paid boosts); variant (the card's look); action (a button
 * beside the links, such as Clear); eager (load at once instead of when the row comes near the screen).
 *
 * The row slides sideways: six cards across on desktops, five on laptops, four on tablets and a little over two on
 * phones, which swipe it (arrow buttons on wider screens). It loads only when it comes near the screen, so the first
 * view stays fast. A row with nothing to show is left out entirely; one that couldn't load says so, with Try again.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import ProductCard from "../card/ProductCard";
import { useNearViewport } from "../../hooks/useNearViewport";
import { useResource } from "../../hooks/useResource";
import type { Product } from "../../types";

interface ProductShelfProps {
  id: string;
  title: string;
  detail?: ReactNode;
  load: () => Promise<{ products: Product[] }>;
  /** The resource key, when the same row can show different lists (Recently Viewed, signed in or not). */
  cacheKey?: string;
  limit: number;
  links?: { to: string; label: string }[];
  tone?: "plain" | "sponsored" | "deals" | "store";
  badge?: ReactNode;
  sponsored?: boolean;
  variant?: "home" | "home-deal" | "home-new";
  action?: ReactNode;
  eager?: boolean;
}

export default function ProductShelf({ id, title, detail, load, cacheKey, limit, links = [], tone = "plain", badge, sponsored = false, variant = "home", action, eager = false }: ProductShelfProps) {
  const { ref, near } = useNearViewport(true, { margin: "600px 0px" });
  const { data, error, reload } = useResource(eager || near ? `home-row:${cacheKey ?? id}` : null, load);
  const row = useRef<HTMLUListElement>(null);
  const [ends, setEnds] = useState({ back: false, forward: false });
  const products = data?.products.slice(0, limit);

  // Shows each arrow only when there is more to see that way: on scroll and whenever the row changes size.
  useEffect(() => {
    const list = row.current;
    if (!list) return;
    const measure = () => setEnds({ back: list.scrollLeft > 4, forward: list.scrollLeft + list.clientWidth < list.scrollWidth - 4 });
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    list.addEventListener("scroll", measure, { passive: true });
    return () => { observer.disconnect(); list.removeEventListener("scroll", measure); };
  }, [products?.length]);

  const slide = (direction: 1 | -1) => {
    const list = row.current;
    if (!list) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.scrollBy({ left: direction * list.clientWidth * 0.9, behavior: smooth ? "smooth" : "auto" });
  };

  // Nothing to show: the row is left out (the placeholder keeps its place until the answer comes).
  if (products && !products.length) return null;
  const headingId = `${id}-heading`;
  return (
    <section ref={ref} id={id} className="home-shelf" data-tone={tone} aria-labelledby={headingId}>
      <div className="home-section-heading">
        <div>
          {badge ? <div className="home-section-title"><h2 id={headingId}>{title}</h2>{badge}</div> : <h2 id={headingId}>{title}</h2>}
          {detail && <p className="home-section-detail">{detail}</p>}
        </div>
        {(links.length > 0 || action) && <div className="home-section-links">
          {action}
          {links.map((link) => (
            <Link key={link.to} to={link.to} className="home-section-link">{link.label} <ArrowRight aria-hidden="true" /></Link>
          ))}
        </div>}
      </div>
      {error && !data ? (
        <p className="home-catalog-status" role="alert">We couldn't load these products. <button type="button" onClick={reload}>Try again</button></p>
      ) : (
        <div className="home-shelf-slider">
          {ends.back && <button type="button" className="home-shelf-slide home-shelf-slide-back" onClick={() => slide(-1)} aria-label={`Show earlier products in ${title}`}><ChevronLeft aria-hidden="true" /></button>}
          <ul ref={row} className="home-shelf-row" aria-busy={!products || undefined}>
            {products
              ? products.map((product) => <li key={product._id}><ProductCard product={product} variant={variant} sponsored={sponsored} /></li>)
              : Array.from({ length: Math.min(limit, 6) }, (_, index) => <li key={index} className="home-product-placeholder" aria-hidden="true" />)}
          </ul>
          {ends.forward && <button type="button" className="home-shelf-slide home-shelf-slide-forward" onClick={() => slide(1)} aria-label={`Show more products in ${title}`}><ChevronRight aria-hidden="true" /></button>}
        </div>
      )}
    </section>
  );
}
