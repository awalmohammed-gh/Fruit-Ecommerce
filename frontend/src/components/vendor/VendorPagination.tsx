/**
 * Numbered page links for the vendor directory (/vendors): "‹ 1 2 3 4 5 ›", with gaps ("…") when there are many
 * pages. Feature: marketplace vendor discovery. Parent: pages/VendorDirectory.
 * Props: page (the current page), pages (how many the filtered list fills, from GET /api/vendors?view=directory)
 * and href (builds the address of a page, keeping the search and filters). Each page is a real link, so pages can
 * be opened in a new tab and the browser's Back button returns to the previous page. Stateless.
 * onNavigate runs when a page link is clicked: the directory uses it to bring its results into view, since the
 * app's ScrollMemory leaves a change of query (here ?page=) to the page itself.
 * Renders nothing when everything fits on one page.
 */
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { pageList } from "./storeLinks";

export default function VendorPagination({ page, pages, href, onNavigate }: {
  page: number;
  pages: number;
  href: (page: number) => string;
  onNavigate?: () => void;
}) {
  if (pages <= 1) return null;
  return (
    <nav className="vendor-pagination" aria-label="Vendor pages">
      {page > 1
        ? <Link onClick={onNavigate} to={href(page - 1)} rel="prev" aria-label="Previous page"><ChevronLeft aria-hidden="true" /></Link>
        : <span aria-hidden="true" className="vendor-page-off"><ChevronLeft /></span>}
      <ol>
        {pageList(page, pages).map((number, index) => (
          <li key={number ?? `gap-${index}`}>
            {number === null ? <span aria-hidden="true" className="vendor-page-gap">…</span>
              : number === page ? <span aria-current="page" className="vendor-page-current">{number}<span className="sr-only">, current page</span></span>
              : <Link onClick={onNavigate} to={href(number)} aria-label={`Page ${number}`}>{number}</Link>}
          </li>
        ))}
      </ol>
      {page < pages
        ? <Link onClick={onNavigate} to={href(page + 1)} rel="next" aria-label="Next page"><ChevronRight aria-hidden="true" /></Link>
        : <span aria-hidden="true" className="vendor-page-off"><ChevronRight /></span>}
    </nav>
  );
}
