/**
 * One seller's shop (/vendors/:vendorSlug). Feature: marketplace vendor discovery. Parent: MarketplaceVendors.
 * Props: slug (from the URL). Hooks: useResource for the public profile (GET /api/vendors/:slug/profile, 404 for a
 * missing or hidden seller), the shop's listings and its reviewed products (GET /api/products?vendor=), and
 * useStoreCategories for category names.
 * Tabs (Shop, About, Reviews), search, filters (category, price, rating, stock), sort, grid or list view and the
 * page number all live in the URL. Shows loading, retry-on-error and empty states for each part; a missing seller
 * gets the "Vendor not found" page. Children: CatalogProductCard (without the seller line), VendorLogo.
 * Phase 15: the shop's parts are separate components in components/vendor: StoreCover (the vendor profile header),
 * StoreAbout, StoreReviews, StoreFilters and StorePages, with the address helpers in storeLinks.ts.
 * Security: only public listings and profile fields come from the server; the slug is just a lookup key.
 */
import { ArrowRight, ChevronDown, LayoutGrid, List, Search, ShoppingBasket } from "lucide-react";
import { type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import CatalogProductCard from "../components/card/CatalogProductCard";
import StoreAbout from "../components/vendor/StoreAbout";
import StoreCover from "../components/vendor/StoreCover";
import StoreFilters from "../components/vendor/StoreFilters";
import StorePages from "../components/vendor/StorePages";
import StoreReviews from "../components/vendor/StoreReviews";
import { count, setShopViewParam, storeHref } from "../components/vendor/storeLinks";
import { productsApi } from "../frontApisRoute/products";
import { publicVendorsApi } from "../frontApisRoute/vendors";
import { useResource } from "../hooks/useResource";
import { useStoreCategories } from "../hooks/useStoreCategories";
import { catalogFilterKeys, changeCatalogFilter, hasListingFilters, vendorListingQuery } from "../utils/catalogFilters";
import { responsiveImage, vendorPath } from "../utils/links";
import { NotFoundView } from "./NotFound";
import "./market.css";
import "./vendor-store.css";

const shopSorts = [
  ["newest", "Newest"], ["rating", "Top rated products"], ["price_asc", "Price: low to high"],
  ["price_desc", "Price: high to low"], ["discount", "Biggest discount"], ["name", "Name A–Z"],
] as const;
const sections = ["Shop", "About", "Reviews"] as const;
type StoreSection = (typeof sections)[number];

export default function VendorStore({ slug }: { slug: string }) {
  const [params, setParams] = useSearchParams();
  const profile = useResource(`public-vendor:${slug}`, () => publicVendorsApi.profile(slug));
  const vendor = !profile.error && profile.data?.vendor;
  const categoryList = profile.data?.categories ?? [];
  const { nameOf } = useStoreCategories(Boolean(categoryList.length));
  const tab: StoreSection = params.get("tab") === "about" ? "About" : params.get("tab") === "reviews" ? "Reviews" : "Shop";
  const layout = params.get("layout") === "list" ? "list" : "grid";
  const query = { ...vendorListingQuery(params, slug), limit: 8 };
  const results = useResource(vendor && tab === "Shop" ? `vendor-listings:${slug}:${JSON.stringify(query)}` : null, () => productsApi.list(query));
  const path = vendorPath(slug);
  const filtered = hasListingFilters(params);
  const change = (key: string, value: string) => setParams(changeCatalogFilter(params, key, value));
  const reset = new URLSearchParams(params);
  for (const key of [...catalogFilterKeys, "q", "page"]) reset.delete(key);
  const resetLink = storeHref(path, reset);
  const search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = changeCatalogFilter(params, "q", String(new FormData(event.currentTarget).get("q") || "").trim().slice(0, 100));
    next.delete("tab");
    setParams(next);
  };

  if (profile.errorStatus === 404) return <NotFoundView title="Vendor not found" text="This seller is currently unavailable on GreenFarm." />;
  if (!vendor) return (
    <div className="vendor-store"><div className="vendor-store-container vendor-store-content">
      {profile.error ? <p className="vendor-store-status" role="alert">{profile.error} <button type="button" onClick={profile.reload}>Try again</button></p>
        : <p className="vendor-store-status" role="status">Loading shop…</p>}
    </div></div>
  );
  const visible = results.data?.products ?? [];
  const productTotal = results.data?.pagination.total;
  const page = query.page ?? 1;

  return (
    <div className="vendor-store">
      <StoreCover vendor={vendor} productCount={profile.data?.productCount} />
      <div className="vendor-store-nav">
        <div className="vendor-store-container vendor-store-nav-inner">
          <nav aria-label="Shop sections" className="vendor-store-tabs">
            {sections.map(section => (
              <Link key={section} to={storeHref(path, setShopViewParam(params, "tab", section === "Shop" ? "" : section.toLowerCase()))}
                aria-current={tab === section ? "page" : undefined}>{section}</Link>
            ))}
          </nav>
          <form key={query.q ?? ""} className="vendor-store-search" role="search" aria-label="Search this shop" onSubmit={search}>
            <Search aria-hidden="true" />
            <input name="q" type="search" defaultValue={query.q} maxLength={100} aria-label={`Search products from ${vendor.name}`} placeholder="Search in this shop…" />
            <button type="submit">Search</button>
          </form>
        </div>
      </div>

      <div id="vendor-shop-content" className="vendor-store-container vendor-store-content">
        {tab === "About" ? <StoreAbout vendor={vendor} />
          : tab === "Reviews" ? <StoreReviews slug={slug} params={params} />
          : (
            <div className="vendor-store-layout">
              <StoreFilters categories={categoryList} nameOf={nameOf} query={query} change={change} filtered={filtered} reset={resetLink}
                setPrice={(min, max) => setParams(changeCatalogFilter(changeCatalogFilter(params, "minPrice", min), "maxPrice", max))} />
              <section className="vendor-store-products" aria-labelledby="vendor-products">
                <div className="vendor-store-toolbar">
                  <div>
                    <h2 id="vendor-products">{query.category ? nameOf(query.category) : "Shop all products"}</h2>
                    {!results.loading && !results.error && productTotal !== undefined && (
                      <p role="status">{count.format(productTotal)} {productTotal === 1 ? "product" : "products"}</p>
                    )}
                  </div>
                  <div className="vendor-store-controls">
                    <label className="vendor-store-sort"><span>Sort by</span>
                      <select value={query.sort} onChange={event => change("sort", event.target.value === "newest" ? "" : event.target.value)}>
                        {shopSorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select><ChevronDown aria-hidden="true" />
                    </label>
                    <div className="vendor-store-view" role="group" aria-label="Product layout">
                      <button type="button" aria-pressed={layout === "grid"} aria-label="Grid view" onClick={() => setParams(setShopViewParam(params, "layout", ""))}><LayoutGrid aria-hidden="true" /></button>
                      <button type="button" aria-pressed={layout === "list"} aria-label="List view" onClick={() => setParams(setShopViewParam(params, "layout", "list"))}><List aria-hidden="true" /></button>
                    </div>
                  </div>
                </div>
                {results.error ? <p className="vendor-store-status" role="alert">{results.error} <button type="button" onClick={results.reload}>Try again</button></p>
                  : results.loading ? <p className="vendor-store-status" role="status">Loading products…</p>
                  : visible.length ? <ul className="vendor-store-grid" data-layout={layout}>
                    {visible.map(product => <li key={product._id}><CatalogProductCard product={product} showSeller={false} /></li>)}
                  </ul>
                  : <div className="vendor-store-status">
                    <ShoppingBasket aria-hidden="true" />
                    {filtered ? <p>No products match these filters. <Link to={resetLink}>Clear filters</Link></p>
                      : page > 1 ? <p><Link to={storeHref(path, changeCatalogFilter(params, "page", ""), true)}>Return to the first page of products</Link></p>
                      : <p>This seller has no public listings yet.</p>}
                  </div>}
                {!results.loading && !results.error && (
                  <StorePages page={page} totalPages={results.data?.pagination.totalPages ?? 1}
                    href={number => storeHref(path, changeCatalogFilter(params, "page", number > 1 ? String(number) : ""), true)} />
                )}
                <aside className="vendor-store-market-link" aria-label="Browse GreenFarm groceries">
                  <img {...responsiveImage("/content/market-hero.jpg", 960, "65vw")} alt="" loading="lazy" />
                  <div>
                    <h3>Find more on GreenFarm</h3>
                    <Link to="/products">Explore groceries <ArrowRight aria-hidden="true" /></Link>
                  </div>
                </aside>
              </section>
            </div>
          )}
      </div>
    </div>
  );
}
