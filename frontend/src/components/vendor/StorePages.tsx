/**
 * StorePages: numbered page links for a seller's shop page, "‹ 1 2 3 ›" with gaps ("…") when there are many pages
 * (Phase 15, taken out of pages/VendorStore.tsx; numbered like the vendor directory's pages since the vendor store
 * polish). Used for the product list (pages/VendorStore) and the Reviews tab (StoreReviews).
 * Module: components/vendor; styles in pages/vendor-store.css. Links rather than buttons, because the page number
 * lives in the address, so a page can be shared, reloaded or opened in a new tab.
 * Props: page, totalPages, href(page) (the address of a page). Shows nothing when there is only one page.
 * A click also brings the shop's content (#vendor-shop-content) into view: the app's ScrollMemory leaves a change of
 * query to the page itself, so without it the visitor would stay at the bottom of the previous page.
 */
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { pageList } from "./storeLinks";

/** Scrolls the shop's tabs and content into view (instantly when the visitor prefers reduced motion). */
function showShopContent() {
  document.getElementById("vendor-shop-content")?.scrollIntoView({
    block: "start",
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  });
}

/** Page links; see the file comment. */
export default function StorePages({ page, totalPages, href }: { page: number; totalPages: number; href: (page: number) => string }) {
  if (page <= 1 && totalPages <= 1) return null;
  // A page past the end (an old link) still gets a way back: the list then runs up to that page.
  const pages = Math.max(totalPages, page);
  return (
    <nav className="vendor-store-pagination" aria-label="Product pages">
      {page > 1
        ? <Link to={href(page - 1)} onClick={showShopContent} rel="prev" aria-label="Previous page"><ChevronLeft aria-hidden="true" /></Link>
        : <span aria-hidden="true" className="vendor-store-page-off"><ChevronLeft /></span>}
      <ol>
        {pageList(page, pages).map((number, index) => (
          <li key={number ?? `gap-${index}`}>
            {number === null ? <span aria-hidden="true" className="vendor-store-page-gap">…</span>
              : number === page ? <span aria-current="page" className="vendor-store-page-current">{number}<span className="sr-only">, current page</span></span>
              : <Link to={href(number)} onClick={showShopContent} aria-label={`Page ${number}`}>{number}</Link>}
          </li>
        ))}
      </ol>
      {page < totalPages
        ? <Link to={href(page + 1)} onClick={showShopContent} rel="next" aria-label="Next page"><ChevronRight aria-hidden="true" /></Link>
        : <span aria-hidden="true" className="vendor-store-page-off"><ChevronRight /></span>}
    </nav>
  );
}
