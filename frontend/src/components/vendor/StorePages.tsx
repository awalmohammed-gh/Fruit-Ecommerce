/**
 * StorePages: Previous / Page n / Next links for a seller's shop page (Phase 15, taken out of pages/VendorStore.tsx).
 * Module: components/vendor. Links rather than buttons, because the page number lives in the address.
 * Props: page, totalPages, href(page) (the address of a page). Shows nothing when there is only one page.
 */
import { Link } from "react-router-dom";

/** Page links; see the file comment. */
export default function StorePages({ page, totalPages, href }: { page: number; totalPages: number; href: (page: number) => string }) {
  if (page <= 1 && totalPages <= 1) return null;
  return (
    <nav className="vendor-store-pagination" aria-label="Product pages">
      {page > 1 && <Link to={href(page - 1)} rel="prev">Previous</Link>}
      <span aria-current="page">Page {page}</span>
      {page < totalPages && <Link to={href(page + 1)} rel="next">Next</Link>}
    </nav>
  );
}
