/**
 * One seller's shop (/vendors/:vendorSlug). Feature: marketplace vendor discovery. Parent: MarketplaceVendors.
 * Props: slug (from the URL). Hooks: useResource for the public profile (GET /api/vendors/:slug/profile, 404 for a
 * missing or hidden seller), the shop's listings and its reviewed products (GET /api/products?vendor=), and
 * useStoreCategories for category names.
 * Tabs (Shop, About, Reviews), search, filters (category, price, rating, stock), sort, grid or list view and the
 * page number all live in the URL. Shows loading, retry-on-error and empty states for each part; a missing seller
 * gets the "Vendor not found" page. Children: CatalogProductCard (without the seller line), VendorLogo.
 * Security: only public listings and profile fields come from the server; the slug is just a lookup key.
 */
import {
  ArrowRight, BadgeCheck, CalendarDays, ChevronDown, LayoutGrid, List, MapPin,
  Package, Search, ShoppingBasket, Star, Store, Tag,
} from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import CatalogProductCard from "../components/card/CatalogProductCard";
import { VendorLogo } from "../components/common/VendorCard";
import { VerifiedVendor } from "../components/common/VendorLink";
import { productsApi, type ProductQuery } from "../frontApisRoute/products";
import { publicVendorsApi, type PublicVendor, type VendorCategoryCount } from "../frontApisRoute/vendors";
import { useResource } from "../hooks/useResource";
import { useStoreCategories } from "../hooks/useStoreCategories";
import { catalogFilterKeys, changeCatalogFilter, hasListingFilters, vendorListingQuery } from "../utils/catalogFilters";
import { productPath, responsiveImage, sizedImage, vendorPath } from "../utils/links";
import { NotFoundView } from "./NotFound";
import "./market.css";
import "./vendor-store.css";

const DEFAULT_SHOP_COVER = "/content/market-hero.jpg";
const count = new Intl.NumberFormat("en-GH");
const shopSorts = [
  ["newest", "Newest"], ["rating", "Top rated products"], ["price_asc", "Price: low to high"],
  ["price_desc", "Price: high to low"], ["discount", "Biggest discount"], ["name", "Name A–Z"],
] as const;
const priceRanges = [
  { label: "Any price", min: "", max: "" },
  { label: "Under GH₵20", min: "", max: "19.99" },
  { label: "GH₵20–49.99", min: "20", max: "49.99" },
  { label: "GH₵50–99.99", min: "50", max: "99.99" },
  { label: "GH₵100 and above", min: "100", max: "" },
];
const ratingChoices = [4.5, 4, 3.5];
const sections = ["Shop", "About", "Reviews"] as const;
type StoreSection = (typeof sections)[number];

function storeHref(path: string, params: URLSearchParams, jump = false) {
  const query = params.toString();
  return `${path}${query ? `?${query}` : ""}${jump ? "#vendor-shop-content" : ""}`;
}

function setShopViewParam(params: URLSearchParams, key: string, value: string) {
  const next = new URLSearchParams(params);
  if (value) next.set(key, value);
  else next.delete(key);
  return next;
}

function StoreCover({ vendor, productCount }: { vendor: PublicVendor; productCount?: number }) {
  const [failedCover, setFailedCover] = useState("");
  const customCover = vendor.coverImage?.trim();
  const cover = customCover && customCover !== failedCover ? customCover : DEFAULT_SHOP_COVER;

  return (
    <header className="vendor-store-hero">
      <img key={cover} className="vendor-store-cover" {...responsiveImage(cover, 1920, "(max-width: 767px) 850px, 100vw")}
        alt="" fetchPriority="high" width={1920} height={640}
        onError={cover === DEFAULT_SHOP_COVER ? undefined : () => setFailedCover(cover)} />
      <div className="vendor-store-container vendor-store-hero-inner">
        <nav className="vendor-store-breadcrumb" aria-label="Breadcrumb">
          <Link to="/vendors">Marketplace vendors</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{vendor.name}</span>
        </nav>
        <div className="vendor-store-identity">
          <div className="vendor-store-logo"><VendorLogo vendor={vendor} size="lg" /></div>
          <div className="vendor-store-hero-copy">
            <h1>{vendor.name}{vendor.verified && <VerifiedVendor />}</h1>
            {vendor.description && <p className="vendor-store-hero-description">{vendor.description}</p>}
            <ul className="vendor-store-meta">
              {vendor.location && <li><MapPin aria-hidden="true" />{vendor.location}</li>}
              {vendor.businessCategory && <li><Store aria-hidden="true" />{vendor.businessCategory}</li>}
              {productCount !== undefined && <li><Package aria-hidden="true" />{count.format(productCount)} {productCount === 1 ? "product" : "products"}</li>}
            </ul>
          </div>
        </div>
      </div>
    </header>
  );
}

function StoreAbout({ vendor }: { vendor: PublicVendor }) {
  const since = vendor.joinedAt ? new Date(vendor.joinedAt) : null;
  return (
    <section className="vendor-store-info" aria-labelledby="vendor-about-heading">
      <h2 id="vendor-about-heading">About {vendor.name}</h2>
      {vendor.description && <p className="vendor-store-about-description">{vendor.description}</p>}
      <ul className="vendor-store-details">
        {vendor.location && <li><MapPin aria-hidden="true" />{vendor.location}</li>}
        {vendor.businessCategory && <li><Store aria-hidden="true" />{vendor.businessCategory}</li>}
        {vendor.official ? <li><Store aria-hidden="true" />GreenFarm’s own store. Products are sold and delivered by GreenFarm.</li>
          : <>{vendor.verified && <li><BadgeCheck aria-hidden="true" />Verified by GreenFarm</li>}
            {since && !Number.isNaN(since.getTime()) && (
              <li><CalendarDays aria-hidden="true" />Selling on GreenFarm since {since.toLocaleDateString("en-GH", { month: "long", year: "numeric" })}</li>
            )}</>}
      </ul>
    </section>
  );
}

function StorePages({ page, totalPages, href }: { page: number; totalPages: number; href: (page: number) => string }) {
  if (page <= 1 && totalPages <= 1) return null;
  return (
    <nav className="vendor-store-pagination" aria-label="Product pages">
      {page > 1 && <Link to={href(page - 1)} rel="prev">Previous</Link>}
      <span aria-current="page">Page {page}</span>
      {page < totalPages && <Link to={href(page + 1)} rel="next">Next</Link>}
    </nav>
  );
}

function StoreReviews({ slug, params }: { slug: string; params: URLSearchParams }) {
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

function StoreFilters({ categories, nameOf, query, change, setPrice, reset, filtered }: {
  categories: VendorCategoryCount[];
  nameOf: (slug: string) => string;
  query: ProductQuery;
  change: (key: string, value: string) => void;
  setPrice: (min: string, max: string) => void;
  reset: string;
  filtered: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const filtersId = useId();
  const matchedRange = priceRanges.findIndex(range => range.min === String(query.minPrice ?? "") && range.max === String(query.maxPrice ?? ""));
  const selectedRating = query.minRating;
  return (
    <aside className="vendor-store-sidebar" aria-label="Shop filters">
      <div className="vendor-store-filter-panel" data-expanded={expanded || undefined}>
        <button className="vendor-store-filter-toggle" type="button" aria-expanded={expanded} aria-controls={filtersId} onClick={() => setExpanded(!expanded)}>
          Filter products <ChevronDown aria-hidden="true" />
        </button>
        <div id={filtersId} className="vendor-store-filter-fields">
          {categories.length > 0 && (
            <fieldset>
              <legend><LayoutGrid aria-hidden="true" /> Categories</legend>
              <label><input type="radio" name="shop-category" checked={!query.category} onChange={() => change("category", "")} /> All products</label>
              {categories.map(category => (
                <label key={category.slug}><input type="radio" name="shop-category" checked={query.category === category.slug} onChange={() => change("category", category.slug)} />
                  <span>{nameOf(category.slug)}</span><small>{count.format(category.count)}</small>
                </label>
              ))}
            </fieldset>
          )}
          <fieldset>
            <legend><Tag aria-hidden="true" /> Price range</legend>
            {priceRanges.map(({ label, min, max }, index) => (
              <label key={label}><input type="radio" name="shop-price" checked={matchedRange === index} onChange={() => setPrice(min, max)} />{label}</label>
            ))}
            {matchedRange === -1 && <label><input type="radio" name="shop-price" checked readOnly /> Custom price range</label>}
          </fieldset>
          <fieldset>
            <legend><Star aria-hidden="true" /> Product rating</legend>
            <label><input type="radio" name="shop-rating" checked={!selectedRating} onChange={() => change("minRating", "")} /> Any rating</label>
            {ratingChoices.map(rating => (
              <label key={rating}><input type="radio" name="shop-rating" checked={selectedRating === rating} onChange={() => change("minRating", String(rating))} /> {rating.toFixed(1)} stars and above</label>
            ))}
            {selectedRating && !ratingChoices.includes(selectedRating) && <label><input type="radio" name="shop-rating" checked readOnly /> {selectedRating} stars and above</label>}
          </fieldset>
          <fieldset>
            <legend><Package aria-hidden="true" /> Availability</legend>
            <label><input type="checkbox" checked={query.stock === "in"} onChange={event => change("stock", event.target.checked ? "in" : "")} /> In stock only</label>
            {query.stock === "out" && <label><input type="checkbox" checked onChange={() => change("stock", "")} /> Out of stock only</label>}
          </fieldset>
          {filtered && <Link to={reset} className="vendor-store-reset">Clear filters</Link>}
        </div>
      </div>
    </aside>
  );
}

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
