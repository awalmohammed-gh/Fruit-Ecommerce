/**
 * The product page's two product rows. Feature: storefront (product page redesign). Used by pages/ProductPage.tsx;
 * replaces components/common/RelatedProduct.tsx ("You may also like" only).
 * Props: product (the one on the page, with its seller summary).
 * - "More from {seller}": the seller's best-rated other products, from other categories first (topped up from the same
 *   category when the seller has few), with a link to the seller's store.
 * - "You may also like": the best-rated other products in the same category, from any seller, leaving out those
 *   already shown in the first row so no product appears twice.
 * Each row shows up to four cards and is left out when it has none. Both lists load once the rows are close to the
 * screen (GET /api/products, public listings only, card fields only).
 */
import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import * as m from "motion/react-m";
import ProductCard from "../card/ProductCard";
import { cardIn, fadeUp, revealOnScroll } from "../common/motion";
import { productsApi } from "../../frontApisRoute/products";
import { useResource } from "../../hooks/useResource";
import { useNearViewport } from "../../hooks/useNearViewport";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { categoryPath, vendorPath } from "../../utils/links";
import type { Product } from "../../types";

const PER_ROW = 4;

/** One titled row of product cards with a "View …" link. oneSeller hides the seller line on each card. */
function Shelf({ id, title, link, linkText, products, oneSeller = false }: { id: string; title: string; link: string; linkText: string; products: Product[]; oneSeller?: boolean }) {
  return (
    <section aria-labelledby={id} className={oneSeller ? "pd-shelf is-seller" : "pd-shelf"}>
      <m.div {...revealOnScroll} variants={fadeUp} className="pd-shelf-head">
        <h2 id={id}>{title}</h2>
        <Link to={link}>{linkText} <ArrowRight aria-hidden="true" /></Link>
      </m.div>
      <div className="pd-shelf-grid">
        {products.map((item, index) => <m.div key={item._id} custom={index} variants={cardIn} {...revealOnScroll} className="grid min-w-0"><ProductCard product={item} /></m.div>)}
      </div>
    </section>
  );
}

/** "More from {seller}" and "You may also like", without repeats between them. */
export default function ProductShelves({ product }: { product: Product }) {
  const { ref, near } = useNearViewport();
  const seller = product.seller;
  const fromSeller = useResource(near && seller ? `pd-seller-shelf:${seller.slug}` : null, () => productsApi.list({ vendor: seller!.slug, sort: "rating", limit: 13, view: "card" }));
  const inCategory = useResource(near ? `pd-category-shelf:${product.category}` : null, () => productsApi.list({ category: product.category, sort: "rating", limit: 9, view: "card" }));
  const isPublic = useStoreCategories().categories.some((item) => item.slug === product.category);

  const others = (fromSeller.data?.products ?? []).filter((item) => item._id !== product._id);
  // Other categories first, so this row shows more of the seller's range; same-category ones only fill the gaps.
  const sellerPicks = [...others.filter((item) => item.category !== product.category), ...others.filter((item) => item.category === product.category)].slice(0, PER_ROW);
  const shown = new Set([product._id, ...sellerPicks.map((item) => item._id)]);
  const related = (inCategory.data?.products ?? []).filter((item) => !shown.has(item._id)).slice(0, PER_ROW);

  if (!near) return <section ref={ref} aria-hidden="true" />;
  // Both rows appear together, so a product never shows in the second row and then jumps to the first.
  if ((seller && !fromSeller.data && !fromSeller.error) || (!inCategory.data && !inCategory.error)) return null;
  return (
    <>
      {seller && sellerPicks.length > 0 && <Shelf id="pd-seller-shelf" title={`More from ${seller.name}`} link={vendorPath(seller.slug)} linkText="View vendor store" products={sellerPicks} oneSeller />}
      {related.length > 0 && <Shelf id="pd-related-shelf" title="You may also like" link={isPublic ? categoryPath(product.category) : "/products"} linkText="View more products" products={related} />}
    </>
  );
}
