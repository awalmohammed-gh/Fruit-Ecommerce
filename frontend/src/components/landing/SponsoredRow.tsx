/**
 * The Sponsored row above a category's products (up to four) or a search's results (up to two): products with a paid
 * boost that belong there. Module: storefront. Parent: pages/Product.tsx, which loads them (GET /api/home/sponsored) and
 * leaves them out of the list below, so no product is there twice.
 * Props: products; place, where they are counted when seen or opened (common/CountedBoost.tsx).
 */
import type { Product } from "../../types";
import CatalogProductCard from "../card/CatalogProductCard";
import { CountedProduct } from "../common/CountedBoost";

export default function SponsoredRow({ products, place }: { products: Product[]; place: "category" | "search" }) {
  return (
    <section className="market-sponsored" aria-labelledby="market-sponsored-heading">
      <h2 id="market-sponsored-heading">Sponsored</h2>
      <ul className="market-sponsored-list">
        {products.map((product) => <CountedProduct key={product._id} product={product} place={place}><CatalogProductCard product={product} sponsored /></CountedProduct>)}
      </ul>
    </section>
  );
}
