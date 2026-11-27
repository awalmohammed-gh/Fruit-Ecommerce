import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import ProductCard from "../card/ProductCard";
import { productsApi, type ProductQuery } from "../../frontApisRoute/products";
import { useResource } from "../../hooks/useResource";
import type { Product } from "../../types";
import { sizedImage } from "../../utils/links";

export interface ShelfResult { products: Product[]; total: number }

interface ProductShelfProps {
  /** Unique per shelf: the section's id and the cache key of its request. */
  id: string;
  query: ProductQuery;
  /** The heading block: eyebrow, title, and anything else (e.g. a category photo). */
  heading: ReactNode;
  seeAll: { to: string; label: string };
  /** A tile shown before the products, e.g. the deals summary. Gets the loaded result. */
  lead?: (result: ShelfResult) => ReactNode;
  /** A last tile linking to everything, so a short shelf still looks finished and a long one ends somewhere. */
  end?: { title: string; detail: string; image?: string };
  /** Wait until the shelf is close to the screen before loading (everything below the first screen). */
  lazy?: boolean;
}

const SKELETONS = 5;

/**
 * A horizontal row of product cards, like a shelf in a market aisle. Scrolls with touch, trackpad or the arrow
 * buttons, snapping to cards; the next card peeks in at the edge so it's clear there's more. Hidden entirely
 * when there's nothing to show, so an empty aisle never leaves a gap in the page.
 */
export default function ProductShelf({ id, query, heading, seeAll, lead, end, lazy = false }: ProductShelfProps) {
  const section = useRef<HTMLElement>(null);
  const track = useRef<HTMLUListElement>(null);
  // Without IntersectionObserver (very old browsers) every shelf simply loads straight away.
  const [near, setNear] = useState(() => !lazy || !("IntersectionObserver" in window));
  const [edges, setEdges] = useState({ start: true, end: true });

  // Start loading a screen and a half before the shelf scrolls into view, so it's ready when it arrives.
  useEffect(() => {
    if (near || !section.current) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) setNear(true); }, { rootMargin: "150% 0px" });
    observer.observe(section.current);
    return () => observer.disconnect();
  }, [near]);

  const key = `shelf:${id}:${JSON.stringify(query)}`;
  const { data, error, reload } = useResource<ShelfResult | null>(near ? key : `${key}:later`, async () => {
    if (!near) return null;
    const result = await productsApi.list({ ...query, view: "card" });
    return { products: result.products, total: result.pagination.total };
  });

  // Which ends still have cards past them: drives the arrow buttons and the edge fades. Scroll events fire
  // many times a frame, so this runs at most once per frame.
  const frame = useRef(0);
  const measure = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const element = track.current;
      if (!element) return;
      const start = element.scrollLeft <= 4;
      const end = element.scrollLeft + element.clientWidth >= element.scrollWidth - 4;
      setEdges((previous) => (previous.start === start && previous.end === end ? previous : { start, end }));
    });
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  useEffect(() => {
    const element = track.current;
    if (!element) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [data]);

  // A page at a time, landing exactly on a card's edge: forward brings the first cut-off card to the front,
  // back brings in the cards that fill the view before the current first one.
  const scroll = (direction: 1 | -1) => {
    const element = track.current;
    if (!element) return;
    const inset = parseFloat(getComputedStyle(element).paddingLeft) || 0;
    const items = [...element.children] as HTMLElement[];
    const viewStart = element.scrollLeft, viewEnd = viewStart + element.clientWidth;
    const target = direction === 1
      ? items.find((item) => item.offsetLeft + item.offsetWidth > viewEnd + 1)
      : items.find((item) => item.offsetLeft - inset >= viewStart - element.clientWidth + inset - 1);
    const left = target ? target.offsetLeft - inset : direction === 1 ? element.scrollWidth : 0;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollTo({ left, behavior: smooth ? "smooth" : "auto" });
  };

  if (data && !data.products.length) return null;
  const headingId = `${id}-heading`;
  return (
    <section ref={section} id={id} className="shelf" aria-labelledby={headingId}>
      <div className="shelf-head">
        <div className="shelf-title" id={headingId}>{heading}</div>
        <div className="shelf-actions">
          <Link to={seeAll.to} className="shelf-see-all">{seeAll.label} <ArrowRight aria-hidden="true" /></Link>
          {!(edges.start && edges.end) && <div className="shelf-arrows">
            <button type="button" onClick={() => scroll(-1)} disabled={edges.start} aria-controls={`${id}-track`} aria-label="Scroll back"><ChevronLeft aria-hidden="true" /></button>
            <button type="button" onClick={() => scroll(1)} disabled={edges.end} aria-controls={`${id}-track`} aria-label="Scroll forward"><ChevronRight aria-hidden="true" /></button>
          </div>}
        </div>
      </div>
      {error && !data ? (
        <p className="home-catalog-status" role="alert">We couldn't load these products. <button type="button" onClick={reload}>Try again</button></p>
      ) : (
        // The edge fades are drawn over the row by .shelf-viewport, not as a mask on the scrolling list:
        // a mask is redrawn on every scroll frame, an overlay isn't.
        <div className="shelf-viewport" data-start={edges.start} data-end={edges.end}>
        <ul ref={track} id={`${id}-track`} className="shelf-track" onScroll={measure}>
          {data ? <>
            {lead && <li className="shelf-lead">{lead(data)}</li>}
            {data.products.map((product) => <li key={product._id} className="shelf-item"><ProductCard product={product} /></li>)}
            {end && <li className="shelf-item">
              <Link to={seeAll.to} className="shelf-end">
                {end.image && <img src={sizedImage(end.image, 200)} alt="" loading="lazy" decoding="async" width="96" height="96" />}
                <span className="shelf-end-title">{end.title}</span>
                <span className="shelf-end-detail">{end.detail}</span>
                <span className="shelf-end-arrow" aria-hidden="true"><ArrowRight /></span>
              </Link>
            </li>}
          </> : Array.from({ length: SKELETONS }, (_, index) => <li key={index} className="shelf-item" aria-hidden="true"><div className="shelf-skeleton" /></li>)}
        </ul>
        </div>
      )}
    </section>
  );
}
