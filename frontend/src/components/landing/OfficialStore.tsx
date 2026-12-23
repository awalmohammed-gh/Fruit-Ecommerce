/**
 * The paid "<Store> Official Store" row on the home page (2026-12-22). Feature: storefront landing page.
 * A seller that paid for an Official Store advert (Seller → Boosts) gets its own row: its name with "Official Store",
 * its logo, a Sponsored label, its products that are in stock (best rated first) and a link to its shop. When several
 * stores have paid, the server picks one, taking turns every 10 minutes. Nothing shows while no store has paid.
 * The row is counted as a whole when it is seen or one of its links is opened (hooks/useBoostCount.ts).
 * Props: limit (cards in the row, the admin's row size). Loads only when it comes near the screen.
 * API: boostsApi.officialStore (GET /api/home/official-store, cached about 30 seconds).
 */
import { BadgeCheck } from "lucide-react";
import ProductShelf from "./ProductShelf";
import { useNearViewport } from "../../hooks/useNearViewport";
import { useResource } from "../../hooks/useResource";
import { boostsApi } from "../../frontApisRoute/boosts";
import { responsiveImage } from "../../utils/links";

export default function OfficialStore({ limit }: { limit: number }) {
  const { ref, near } = useNearViewport(true, { margin: "600px 0px" });
  const { data } = useResource(near ? `home-official-store:${limit}` : null, () => boostsApi.officialStore(limit));

  // Until it loads, an empty marker holds the place (it notices when the shopper scrolls near); none paid: nothing.
  if (!data) return <section ref={ref} aria-hidden="true" />;
  const { store, products } = data;
  if (!store || !products.length) return null;
  return (
    <ProductShelf id="official-store" eager tone="store" limit={limit} cacheKey={`official-store:${store.slug}:${limit}`}
      counted={{ visit: data, shown: { place: "home", store: store.slug } }} title={`${store.name} Official Store`} load={() => Promise.resolve({ products })}
      detail="Shop this seller's best products, all in stock."
      badge={<>
        {store.logo && <img {...responsiveImage(store.logo, 64, "2rem")} alt="" className="home-store-logo" width="32" height="32" loading="lazy" decoding="async" />}
        <span className="home-store-official"><BadgeCheck aria-hidden="true" /> Official Store</span>
        <span className="home-sponsored-tag">Sponsored</span>
      </>}
      links={[{ to: `/vendors/${encodeURIComponent(store.slug)}`, label: "Visit store" }]} />
  );
}
