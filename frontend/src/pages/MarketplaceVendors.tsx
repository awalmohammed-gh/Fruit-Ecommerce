/**
 * The public vendor directory (/vendors) and seller profile pages (/vendors/:vendorSlug). Feature: marketplace vendor
 * discovery (Phase 8). Both render inside the normal storefront layout (header, navigation, footer and cart), so a
 * seller's page is a profile within GreenFarm, never a separate shop: products open GreenFarm product pages and are
 * bought through GreenFarm's cart.
 * Directory: searchable by business name, paginated by the server, one VendorCard per seller with product previews.
 * Profile: cover, logo, description, verification and "selling since" details, the seller's categories as chips,
 * and the seller's products with search, sort and in-stock filters (CatalogProductCard grid, server pagination).
 * State lives in the URL (search, category, sort, stock, page) so every view can be shared and survives a reload.
 * Data: publicVendorsApi (directory and profile) and productsApi.list for listings, all through useResource; category
 * names come from useStoreCategories. Each part has its own loading, error-with-retry and empty states; a missing or
 * hidden seller shows the shared "not found" view.
 * Security: the product query always pins the vendor to the route's slug (vendorListingQuery), and the server only
 * returns public fields for visible sellers.
 */
import type { FormEvent } from "react";
import { BadgeCheck, CalendarDays, Search, Store } from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import VendorCard, { VendorLogo } from "../components/common/VendorCard";
import { VerifiedVendor } from "../components/common/VendorLink";
import CatalogProductCard from "../components/card/CatalogProductCard";
import { useResource } from "../hooks/useResource";
import { useStoreCategories } from "../hooks/useStoreCategories";
import { publicVendorsApi, type PublicVendor } from "../frontApisRoute/vendors";
import { productsApi, toQuery } from "../frontApisRoute/products";
import { changeCatalogFilter, hasListingFilters, vendorListingQuery } from "../utils/catalogFilters";
import { sizedImage, vendorPath } from "../utils/links";
import { NotFoundView } from "./NotFound";
import "./market.css";

/** Sort choices offered on a seller profile; all are supported by the public product list. */
const PROFILE_SORTS = [
  ["newest", "Newest"],
  ["rating", "Top rated"],
  ["price_asc", "Price: low to high"],
  ["price_desc", "Price: high to low"],
  ["discount", "Biggest discount"],
] as const;

function pageFrom(params: URLSearchParams) {
  const page = Number(params.get("page"));
  return Number.isSafeInteger(page) && page > 0 ? Math.min(page, 5000) : 1;
}

/** Previous / Next links. `href` builds the link for a page so each page keeps its own filters. */
function PageLinks({ page, hasNext, href }: { page: number; hasNext: boolean; href: (page: number) => string }) {
  if (page === 1 && !hasNext) return null;
  return <nav aria-label="Pages" className="mt-6 flex items-center gap-5 text-ui-button">
    {page > 1 && <Link to={href(page - 1)} rel="prev" className="text-app-green underline">Previous</Link>}
    <span aria-current="page">Page {page}</span>
    {hasNext && page < 5000 && <Link to={href(page + 1)} rel="next" className="text-app-green underline">Next</Link>}
  </nav>;
}

const withQuery = (path: string, params: URLSearchParams) => {
  const query = params.toString();
  return query ? `${path}?${query}` : path;
};

function VendorDirectory() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q")?.trim().slice(0, 100);
  const page = pageFrom(params);
  const result = useResource(`public-vendors:${page}:${q ?? ""}`, () => publicVendorsApi.list({ q, page }));
  return <>
    <nav aria-label="Breadcrumb" className="text-ui-caption"><Link to="/" className="underline">Home</Link> / Vendors</nav>
    <header className="my-6 flex flex-wrap items-end justify-between gap-4">
      <div><h1 className="text-ui-page text-app-green">Marketplace vendors</h1><p className="mt-2 text-app-text-light">Find the businesses selling on GreenFarm.</p></div>
      <Link to="/sell" className="rounded-full border border-app-green px-5 py-2 font-semibold text-app-green">Become a seller</Link>
    </header>
    <form key={q} className="mb-6 flex max-w-lg gap-2" onSubmit={event => {
      event.preventDefault();
      const value = String(new FormData(event.currentTarget).get("q") || "").trim();
      setParams(value ? { q: value } : {});
    }}>
      <input name="q" type="search" defaultValue={q} maxLength={100} aria-label="Search vendors by business name" placeholder="Search vendor names" className="min-w-0 flex-1 rounded-lg border border-app-border bg-white px-3 py-2" />
      <button type="submit" className="rounded-lg bg-app-green px-4 py-2 font-semibold text-white">Search</button>
    </form>
    {result.error ? <p role="alert">{result.error} <button type="button" className="underline" onClick={result.reload}>Try again</button></p>
      : result.loading ? <p role="status">Loading vendors…</p>
      : <>
        {result.data?.vendors.length ? <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {result.data.vendors.map(vendor => <li key={vendor.slug}><VendorCard vendor={vendor} headingLevel="h2" /></li>)}
        </ul> : <p>No vendors found. <Link to="/vendors" className="underline">Browse all vendors</Link></p>}
        <PageLinks page={page} hasNext={Boolean(result.data?.hasNext)}
          href={number => `/vendors${toQuery({ q, page: number > 1 ? number : undefined })}`} />
      </>}
  </>;
}

/**
 * Trust details under the seller's description: GreenFarm's own store, the verification decision, and how long the
 * seller has been on GreenFarm. Shows nothing negative: an unverified seller simply has no verification line.
 */
function VendorTrust({ vendor }: { vendor: PublicVendor }) {
  const since = vendor.joinedAt ? new Date(vendor.joinedAt) : null;
  const lines = vendor.official
    ? [<><Store className="size-4 shrink-0" aria-hidden="true" /> GreenFarm's own store. Products are sold and delivered by GreenFarm.</>]
    : [
      vendor.verified && <><BadgeCheck className="size-4 shrink-0" aria-hidden="true" /> Verified by GreenFarm: we have checked this business's details.</>,
      since && !Number.isNaN(since.getTime()) && <><CalendarDays className="size-4 shrink-0" aria-hidden="true" /> Selling on GreenFarm since {since.toLocaleDateString("en-GH", { month: "long", year: "numeric" })}</>,
    ].filter(Boolean);
  if (!lines.length) return null;
  return <ul className="mt-4 flex flex-col gap-1.5 text-ui-caption text-app-text-light">
    {lines.map((line, index) => <li key={index} className="flex items-center gap-1.5">{line}</li>)}
  </ul>;
}

function VendorProfile({ slug }: { slug: string }) {
  const [params, setParams] = useSearchParams();
  const profile = useResource(`public-vendor:${slug}`, () => publicVendorsApi.profile(slug));
  const vendor = !profile.error && profile.data?.vendor;
  const query = vendorListingQuery(params, slug);
  const results = useResource(vendor ? `vendor-listings:${slug}:${JSON.stringify(query)}` : null, () => productsApi.list(query));
  const { nameOf } = useStoreCategories(Boolean(profile.data?.categories.length));
  const path = vendorPath(slug);
  const filtered = hasListingFilters(params);
  const change = (key: string, value: string) => setParams(changeCatalogFilter(params, key, value));
  const search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    change("q", String(new FormData(event.currentTarget).get("q") || "").trim().slice(0, 100));
  };

  if (profile.errorStatus === 404) return <NotFoundView title="Vendor not found" text="This seller is currently unavailable on GreenFarm." />;
  if (profile.error) return <p role="alert">{profile.error} <button type="button" className="underline" onClick={profile.reload}>Try again</button></p>;
  if (!vendor) return <p role="status">Loading vendor…</p>;
  const categories = profile.data?.categories ?? [];
  const total = results.data?.pagination.total;
  return <>
    <nav aria-label="Breadcrumb" className="mb-4 text-ui-caption"><Link to="/" className="underline">Home</Link> / <Link to="/vendors" className="underline">Vendors</Link> / {vendor.name}</nav>
    <header className="mb-8 overflow-hidden rounded-3xl border border-app-border bg-white">
      {vendor.coverImage && <img src={sizedImage(vendor.coverImage, 1280)} alt="" className="h-36 w-full object-cover sm:h-56" width="1280" height="320" />}
      <div className="flex items-start gap-4 p-5 sm:p-8">
        <VendorLogo vendor={vendor} size="lg" />
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-ui-page text-app-green">{vendor.name}{vendor.verified && <VerifiedVendor />}</h1>
          <p className="mt-1 text-app-text-light">{[vendor.businessCategory, vendor.location].filter(Boolean).join(" · ")}</p>
          {vendor.description && <p className="mt-3 max-w-2xl whitespace-pre-line">{vendor.description}</p>}
          <VendorTrust vendor={vendor} />
        </div>
      </div>
    </header>

    <section aria-labelledby="vendor-products">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="vendor-products" className="text-ui-section text-app-green">Products from {vendor.name}</h2>
        {total !== undefined && !results.loading && <p className="text-ui-caption text-app-text-light" role="status">{total} {total === 1 ? "product" : "products"}</p>}
      </div>

      {categories.length > 1 && <nav aria-label={`${vendor.name} categories`} className="mb-4 flex flex-wrap gap-2">
        {[{ slug: "", label: "All products" }, ...categories.map(category => ({ slug: category.slug, label: `${nameOf(category.slug)} (${category.count})` }))]
          .map(chip => {
            const selected = (query.category ?? "") === chip.slug;
            return <Link key={chip.slug || "all"} to={withQuery(path, changeCatalogFilter(params, "category", chip.slug))}
              aria-current={selected ? "page" : undefined}
              className={`rounded-full border px-3 py-1.5 text-ui-caption font-semibold transition-colors ${selected ? "border-app-green bg-app-green text-white" : "border-app-border bg-white text-app-green hover:border-app-green/50"}`}>
              {chip.label}
            </Link>;
          })}
      </nav>}

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <form key={query.q ?? ""} role="search" onSubmit={search} className="flex min-w-0 flex-1 basis-64 gap-2">
          <input name="q" type="search" defaultValue={query.q} maxLength={100} aria-label={`Search products from ${vendor.name}`}
            placeholder={`Search ${vendor.name}`} className="min-w-0 flex-1 rounded-lg border border-app-border bg-white px-3 py-2" />
          <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-app-green px-4 py-2 font-semibold text-white"><Search className="size-4" aria-hidden="true" />Search</button>
        </form>
        <label className="flex items-center gap-2 text-ui-caption">
          <span>Sort by</span>
          <select value={query.sort} onChange={event => change("sort", event.target.value === "newest" ? "" : event.target.value)}
            className="rounded-lg border border-app-border bg-white px-2 py-2">
            {PROFILE_SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-ui-caption">
          <input type="checkbox" checked={query.stock === "in"} onChange={event => change("stock", event.target.checked ? "in" : "")} className="size-4 accent-app-green" />
          In stock only
        </label>
        {filtered && <Link to={path} className="text-ui-caption text-app-green underline">Clear filters</Link>}
        {/* Price and rating filters live on the full catalogue page, already narrowed to this seller. */}
        <Link to={`/products${toQuery({ vendor: slug, q: query.q, category: query.category })}`} className="text-ui-caption text-app-green underline">More filters</Link>
      </div>

      {results.error ? <p role="alert">{results.error} <button type="button" className="underline" onClick={results.reload}>Try again</button></p>
        : results.loading ? <p role="status">Loading products…</p>
        : <>
          {results.data?.products.length ? <div className="market-product-grid">{results.data.products.map(product => <CatalogProductCard key={product._id} product={product} />)}</div>
            : filtered ? <p>No products match these filters. <Link to={path} className="underline">Clear filters</Link></p>
            : query.page && query.page > 1 ? <p><Link to={path} className="underline">Return to the first page of products</Link></p>
            : <p>This seller has no public listings yet.</p>}
          <PageLinks page={query.page ?? 1} hasNext={(query.page ?? 1) < (results.data?.pagination.totalPages ?? 1)}
            href={number => withQuery(path, changeCatalogFilter(params, "page", number > 1 ? String(number) : ""))} />
        </>}
    </section>
  </>;
}

export default function MarketplaceVendors() {
  const { vendorSlug } = useParams();
  return <div className="catalog-container min-h-[50vh] py-8 sm:py-12">
    {vendorSlug ? <VendorProfile key={vendorSlug} slug={vendorSlug} /> : <VendorDirectory />}
  </div>;
}
