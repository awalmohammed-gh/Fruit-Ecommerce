import { useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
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
  query: ProductQuery & { limit: number };
  seeAll: { to: string; label: string };
  kind: "popular" | "deals" | "aisle";
  aislePhoto?: ReactNode;
}

const POPULAR_LIMIT = 12;
const MOBILE_POPULAR_LIMIT = 8;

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

export default function ProductShelf({ id, title, headingDetail, query, seeAll, kind, aislePhoto }: ProductShelfProps) {
  const [expanded, setExpanded] = useState(false);
  const { ref, near } = useNearViewport(true, { margin: "600px 0px" });
  const { data, error, reload } = useResource(near ? `home-products:${id}` : null, () => productsApi.list({ ...query, view: "card" }));
  const maxProducts = kind === "popular" ? POPULAR_LIMIT : query.limit;
  const products = data && (kind === "popular" ? popularSelection(data.products) : data.products.slice(0, maxProducts));
  if (kind === "deals" && products?.length === 0) return null;

  const headingId = `${id}-heading`;
  const gridId = `${id}-products`;
  return (
    <section ref={ref} id={id} className={kind === "aisle" ? "home-aisle-shelf" : `home-${kind}`} aria-labelledby={headingId}>
      {kind === "aisle" && (
        <h3 id={headingId}>
          <Link to={seeAll.to} className="home-aisle">
            {aislePhoto}
            <span>{title} <ArrowRight aria-hidden="true" /></span>
          </Link>
        </h3>
      )}
      <div className="home-section-heading">
        {kind !== "aisle" && <div>
          <h2 id={headingId}>{title}</h2>
          {headingDetail && <p className="home-section-detail">{headingDetail}</p>}
        </div>}
        <Link to={seeAll.to} className="home-section-link" aria-label={kind === "aisle" ? `Shop all ${title}` : undefined}>
          {seeAll.label} <ArrowRight aria-hidden="true" />
        </Link>
      </div>
      {error && !data ? (
        <p className="home-catalog-status" role="alert">We couldn't load these products. <button type="button" onClick={reload}>Try again</button></p>
      ) : products?.length === 0 ? (
        <p className="home-catalog-status">Fresh picks are on their way. <Link to="/products">Explore the shop</Link></p>
      ) : (
        <ul id={gridId} className="home-product-grid" data-mobile-collapsed={kind === "popular" && !expanded ? "true" : undefined}>
          {products
            ? products.map((product, index) => (
              <li key={product._id} data-mobile-extra={kind === "popular" && index >= MOBILE_POPULAR_LIMIT ? true : undefined}>
                <ProductCard product={product} variant={kind === "deals" ? "home-deal" : "home"} />
              </li>
            ))
            : Array.from({ length: maxProducts }, (_, index) => (
              <li key={index} className="home-product-placeholder" aria-hidden="true"
                data-mobile-extra={kind === "popular" && index >= MOBILE_POPULAR_LIMIT ? true : undefined} />
            ))}
        </ul>
      )}
      {kind === "popular" && products && products.length > MOBILE_POPULAR_LIMIT && (
        <button type="button" className="home-more-products" aria-expanded={expanded} aria-controls={gridId}
          onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show fewer products" : "Show more products"}
        </button>
      )}
    </section>
  );
}
