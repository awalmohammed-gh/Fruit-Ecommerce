/** Public seller directory and individual marketplace profiles share storefront routes and styles. */
import { Link, useParams, useSearchParams } from "react-router-dom";
import VendorCard, { VendorLogo } from "../components/common/VendorCard";
import { VerifiedVendor } from "../components/common/VendorLink";
import CatalogProductCard from "../components/card/CatalogProductCard";
import { useResource } from "../hooks/useResource";
import { publicVendorsApi } from "../frontApisRoute/vendors";
import { productsApi, toQuery } from "../frontApisRoute/products";
import { sizedImage, vendorPath } from "../utils/links";
import { NotFoundView } from "./NotFound";
import "./market.css";

function pageFrom(params: URLSearchParams) {
  const page = Number(params.get("page"));
  return Number.isSafeInteger(page) && page > 0 ? Math.min(page, 5000) : 1;
}

function PageLinks({ path, page, hasNext, q }: { path: string; page: number; hasNext: boolean; q?: string }) {
  const link = (number: number) => `${path}${toQuery({ q, page: number > 1 ? number : undefined })}`;
  if (page === 1 && !hasNext) return null;
  return <nav aria-label="Pages" className="mt-6 flex items-center gap-5 text-ui-button">
    {page > 1 && <Link to={link(page - 1)} rel="prev" className="text-app-green underline">Previous</Link>}
    <span aria-current="page">Page {page}</span>
    {hasNext && page < 5000 && <Link to={link(page + 1)} rel="next" className="text-app-green underline">Next</Link>}
  </nav>;
}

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
          {result.data.vendors.map(vendor => <li key={vendor.slug}><VendorCard vendor={vendor} /></li>)}
        </ul> : <p>No vendors found. <Link to="/vendors" className="underline">Browse all vendors</Link></p>}
        <PageLinks path="/vendors" page={page} hasNext={Boolean(result.data?.hasNext)} q={q} />
      </>}
  </>;
}

function VendorProfile({ slug }: { slug: string }) {
  const [params] = useSearchParams();
  const page = pageFrom(params);
  const profile = useResource(`public-vendor:${slug}`, () => publicVendorsApi.profile(slug));
  const vendor = !profile.error && profile.data?.vendor;
  const results = useResource(vendor ? `vendor-listings:${slug}:${page}` : null, () =>
    productsApi.list({ vendor: slug, page, limit: 15, sort: "newest", view: "card" }));
  if (profile.errorStatus === 404) return <NotFoundView title="Vendor not found" text="This seller is currently unavailable on GreenFarm." />;
  if (profile.error) return <p role="alert">{profile.error} <button type="button" className="underline" onClick={profile.reload}>Try again</button></p>;
  if (!vendor) return <p role="status">Loading vendor…</p>;
  return <>
    <nav aria-label="Breadcrumb" className="mb-4 text-ui-caption"><Link to="/" className="underline">Home</Link> / <Link to="/vendors" className="underline">Vendors</Link> / {vendor.name}</nav>
    <header className="mb-8 overflow-hidden rounded-3xl border border-app-border bg-white">
      {vendor.coverImage && <img src={sizedImage(vendor.coverImage, 1280)} alt="" className="h-36 w-full object-cover sm:h-56" width="1280" height="320" />}
      <div className="flex items-start gap-4 p-5 sm:p-8">
        <VendorLogo vendor={vendor} />
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-ui-page text-app-green">{vendor.name}{vendor.verified && <VerifiedVendor />}</h1>
          <p className="mt-1 text-app-text-light">{[vendor.businessCategory, vendor.location].filter(Boolean).join(" · ")}</p>
          {vendor.description && <p className="mt-3 max-w-2xl whitespace-pre-line">{vendor.description}</p>}
        </div>
      </div>
    </header>
    <section aria-labelledby="vendor-products">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id="vendor-products" className="text-ui-section text-app-green">Products from {vendor.name}</h2>
        <Link to={`/products${toQuery({ vendor: slug })}`} className="text-ui-button text-app-green underline">Filter these products</Link>
      </div>
      {results.error ? <p role="alert">{results.error} <button type="button" className="underline" onClick={results.reload}>Try again</button></p>
        : results.loading ? <p role="status">Loading products…</p>
        : <>
          {results.data?.products.length ? <div className="market-product-grid">{results.data.products.map(product => <CatalogProductCard key={product._id} product={product} />)}</div>
            : <p>{page === 1 ? "This seller has no public listings yet." : <Link to={vendorPath(slug)} className="underline">Return to the first page of products</Link>}</p>}
          <PageLinks path={vendorPath(slug)} page={page} hasNext={page < (results.data?.pagination.totalPages ?? 1)} />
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
