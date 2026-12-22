/**
 * "More Products to Explore" at the end of the home page (2026-12-22 redesign). Feature: storefront discovery.
 * The newest products in stock, a page at a time (GET /api/products?sort=newest&stock=in&view=card), with Load more;
 * a product never shows twice, even if new ones arrive between pages. After MAX_CARDS the button becomes a link to
 * the shop, so the home page never grows without end. Loads only when it comes near the screen.
 * Props: pageSize (cards per page, the admin's row size).
 */
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import ProductCard from "../card/ProductCard";
import { errorMessage } from "../toast/toast";
import { productsApi } from "../../frontApisRoute/products";
import { useNearViewport } from "../../hooks/useNearViewport";
import { useResource } from "../../hooks/useResource";
import type { Product } from "../../types";

const MAX_CARDS = 96;

export default function ExploreProducts({ pageSize }: { pageSize: number }) {
  const { ref, near } = useNearViewport(true, { margin: "600px 0px" });
  const query = { sort: "newest", stock: "in" as const, limit: pageSize, view: "card" as const };
  const first = useResource(near ? `home-explore:${pageSize}` : null, () => productsApi.list({ ...query, page: 1 }));
  const [more, setMore] = useState<{ products: Product[]; page: number; totalPages: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const seen = new Set<string>();
  const products = [...(first.data?.products ?? []), ...(more?.products ?? [])].filter((product) => !seen.has(product._id) && seen.add(product._id));
  const page = more?.page ?? 1;
  const totalPages = more?.totalPages ?? first.data?.pagination.totalPages ?? 1;

  const loadMore = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await productsApi.list({ ...query, page: page + 1 });
      setMore((current) => ({ products: [...(current?.products ?? []), ...next.products], page: page + 1, totalPages: next.pagination.totalPages }));
    } catch (failure) {
      setError(errorMessage(failure, "We couldn't load more products."));
    } finally {
      setBusy(false);
    }
  };

  if (first.data && !first.data.products.length) return null;
  return (
    <section ref={ref} id="explore" className="home-explore" aria-labelledby="explore-heading">
      <div className="home-section-heading">
        <h2 id="explore-heading">More Products to Explore</h2>
        <Link to="/products?sort=newest" className="home-section-link">Shop all products <ArrowRight aria-hidden="true" /></Link>
      </div>
      {first.error && !first.data ? (
        <p className="home-catalog-status" role="alert">We couldn't load these products. <button type="button" onClick={first.reload}>Try again</button></p>
      ) : (
        <ul className="home-product-grid" aria-busy={!first.data || busy || undefined}>
          {first.data
            ? products.map((product) => <li key={product._id}><ProductCard product={product} variant="home" /></li>)
            : Array.from({ length: Math.min(pageSize, 6) }, (_, index) => <li key={index} className="home-product-placeholder" aria-hidden="true" />)}
        </ul>
      )}
      {error && <p className="home-catalog-status" role="alert">{error} <button type="button" onClick={() => { void loadMore(); }}>Try again</button></p>}
      {first.data && page < totalPages && (products.length < MAX_CARDS
        ? <button type="button" className="home-load-more" disabled={busy} onClick={() => { void loadMore(); }}>{busy ? "Loading…" : "Load more products"}</button>
        : <Link to="/products?sort=newest" className="home-load-more">See every product in the shop</Link>)}
    </section>
  );
}
