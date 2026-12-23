/**
 * The Sponsored row above a category's products or a search's results: up to four products with a paid boost that
 * belong there. Module: storefront. Parent: pages/Product.tsx.
 * Props: where (utils/sponsoredPlaces.ts). API: GET /api/home/sponsored (services/boosts.ts picks them, in turns).
 * Each card is counted when it is seen or opened (common/CountedBoost.tsx).
 * An extra: nothing is shown while it loads, when it fails or when there are none.
 */
import { boostsApi } from "../../frontApisRoute/boosts";
import { useResource } from "../../hooks/useResource";
import type { SponsoredWhere } from "../../utils/sponsoredPlaces";
import CatalogProductCard from "../card/CatalogProductCard";
import { CountedProduct } from "../common/CountedBoost";

export default function SponsoredRow({ where }: { where: SponsoredWhere }) {
  // The key is also the owner, so one category's products never show on another while it loads.
  const key = `sponsored-row:${JSON.stringify(where)}`;
  const { data } = useResource(key, () => boostsApi.sponsoredFor(where), key);
  if (!data?.products.length) return null;
  return (
    <section className="market-sponsored" aria-labelledby="market-sponsored-heading">
      <h2 id="market-sponsored-heading">Sponsored</h2>
      <ul className="market-sponsored-list">
        {data.products.map((product) => <CountedProduct key={product._id} product={product} place={where.q ? "search" : "category"}><CatalogProductCard product={product} sponsored /></CountedProduct>)}
      </ul>
    </section>
  );
}
