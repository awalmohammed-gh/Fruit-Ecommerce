/**
 * A titled row of product cards on the home page, with a "see all" link. Feature: storefront landing page.
 * Used by the home page's featured products, new arrivals, popular products and deals.
 * Props: id (cache key), title and optional headingDetail, query (sent to the public product list) or, instead,
 * load (another public source, such as the featured products: Phase 10 step 4) with limit, the seeAll link, and
 * kind ("popular", "deals", "newest" or "featured", which sets the layout and ordering).
 * Loads its products only when it comes near the viewport (useNearViewport), to keep the first page load light.
 * Shows placeholder cards while loading, a retry message on error, and an empty message when nothing matches;
 * a deals or featured shelf with nothing to show is hidden entirely.
 */
import type { ReactNode } from "react";
import { ArrowRight, Flame, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import ProductCard from "../card/ProductCard";
import { productsApi, type ProductQuery } from "../../frontApisRoute/products";
import { useNearViewport } from "../../hooks/useNearViewport";
import { useResource } from "../../hooks/useResource";
import type { Product } from "../../types";

interface ProductShelfProps {
  id: string;
  title: string;
  headingDetail?: ReactNode;
  /** Asks the public product list. Leave out when load is given. */
  query?: ProductQuery & { limit: number };
  /** Another public source of product cards, used instead of query and shown in the order it returns. */
  load?: () => Promise<{ products: Product[] }>;
  /** How many cards to show (and placeholders while loading) when load is used. */
  limit?: number;
  seeAll: { to: string; label: string };
  kind: "popular" | "deals" | "newest" | "featured";
}

const POPULAR_LIMIT = 12;

// Rotate through departments while preserving the ranking within each one.
function popularSelection(products: Product[]) {
  const byCategory = new Map<string, Product[]>();
  for (const product of products) {
    const group = byCategory.get(product.category);
    if (group) group.push(product);
    else byCategory.set(product.category, [product]);
  }
  const picks: Product[] = [];
  const limit = Math.min(products.length, POPULAR_LIMIT);
  for (let rank = 0; picks.length < limit; rank++) {
    for (const group of byCategory.values()) {
      const product = group[rank];
      if (product) picks.push(product);
      if (picks.length === limit) break;
    }
  }
  return picks;
}

export default function ProductShelf({ id, title, headingDetail, query, load, limit, seeAll, kind }: ProductShelfProps) {
  const { ref, near } = useNearViewport(true, { margin: "600px 0px" });
  const { data, error, reload } = useResource(near ? `home-products:${id}` : null,
    () => (load ? load() : productsApi.list({ ...query, view: "card" })));
  const maxProducts = kind === "popular" ? POPULAR_LIMIT : query?.limit ?? limit ?? 8;
  const products = data && (kind === "popular" ? popularSelection(data.products) : data.products.slice(0, maxProducts));
  if ((kind === "deals" || kind === "featured") && products?.length === 0) return null;

  const headingId = `${id}-heading`;
  const gridId = `${id}-products`;
  return (
    <section ref={ref} id={id} className={`home-${kind}`} aria-labelledby={headingId}>
      <div className="home-section-heading">
        <div>
          <h2 id={headingId}>{title}{kind === "deals" && <Flame className="home-deal-flame" aria-hidden="true" />}{kind === "featured" && <Sparkles className="home-featured-icon" aria-hidden="true" />}</h2>
          {headingDetail && <p className="home-section-detail">{headingDetail}</p>}
        </div>
        <Link to={seeAll.to} className="home-section-link">
          {seeAll.label} <ArrowRight aria-hidden="true" />
        </Link>
      </div>
      {error && !data ? (
        <p className="home-catalog-status" role="alert">We couldn't load these products. <button type="button" onClick={reload}>Try again</button></p>
      ) : products?.length === 0 ? (
        <p className="home-catalog-status">Fresh picks are on their way. <Link to="/products">Explore the shop</Link></p>
      ) : (
        // Columns per screen size are set in home.css (Flash Sales, New Arrivals and deals show one full row).
        <ul id={gridId} className="home-product-grid">
          {products
            ? products.map((product) => (
              <li key={product._id}>
                <ProductCard product={product} variant={kind === "deals" ? "home-deal" : kind === "newest" ? "home-new" : "home"} />
              </li>
            ))
            : Array.from({ length: maxProducts }, (_, index) => (
              <li key={index} className="home-product-placeholder" aria-hidden="true" />
            ))}
        </ul>
      )}
    </section>
  );
}
