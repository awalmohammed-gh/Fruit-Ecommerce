/**
 * StoreReviews: the Reviews tab of a seller's shop page (Phase 15, taken out of pages/VendorStore.tsx).
 * Module: components/vendor; styles in pages/vendor-store.css.
 *
 * The seller's reviewed products, best rated first, 12 a page, each linking to its reviews on the product page.
 * Props: slug (the seller), params (the address query, which holds reviewPage).
 * API: GET /api/products?vendor=<slug>&minRating=1&sort=rating (public listings only). Loading, error with
 * Try again, and empty states.
 */
import { Link } from "react-router-dom";
import { ArrowRight, Star } from "lucide-react";
import { productsApi } from "../../frontApisRoute/products";
import { useResource } from "../../hooks/useResource";
import { productPath, sizedImage, vendorPath } from "../../utils/links";
import StorePages from "./StorePages";
import { count, setShopViewParam, storeHref } from "./storeLinks";

/** The Reviews tab; see the file comment. */
export default function StoreReviews({ slug, params }: { slug: string; params: URLSearchParams }) {
  const requested = Number(params.get("reviewPage"));
  const page = Number.isSafeInteger(requested) && requested > 0 ? requested : 1;
  const results = useResource(`shop-reviews:${slug}:${page}`, () =>
    productsApi.list({ vendor: slug, minRating: 1, sort: "rating", page, limit: 12, view: "card" }));
  const visible = results.data?.products ?? [];
  return (
    <section className="vendor-store-info" aria-labelledby="vendor-reviews-heading">
      <h2 id="vendor-reviews-heading">Product reviews</h2>
      {results.error ? <p className="vendor-store-status" role="alert">{results.error} <button type="button" onClick={results.reload}>Try again</button></p>
        : results.loading ? <p className="vendor-store-status" role="status">Loading reviews…</p>
        : visible.length ? (
          <ul className="vendor-store-reviews">
            {visible.map(product => (
              <li key={product._id}>
                <Link to={`${productPath(product)}#product-reviews`}>
                  <img src={sizedImage(product.image, 160)} alt="" loading="lazy" width={64} height={64} />
                  <span><strong>{product.name}</strong><span className="vendor-store-review-score">
                    <Star aria-hidden="true" /> {product.rating} out of 5 · {count.format(product.reviewCount)} {product.reviewCount === 1 ? "review" : "reviews"}
                  </span></span>
                  <ArrowRight aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="vendor-store-status">No product reviews on this page yet.</p>}
      {!results.loading && !results.error && (
        <StorePages page={page} totalPages={results.data?.pagination.totalPages ?? 1}
          href={number => storeHref(vendorPath(slug), setShopViewParam(params, "reviewPage", number > 1 ? String(number) : ""), true)} />
      )}
    </section>
  );
}
