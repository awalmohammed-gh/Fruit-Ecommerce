/**
 * The marketplace vendor directory (/vendors). Feature: marketplace vendor discovery. Parent: MarketplaceVendors.
 * Vendors page redesign (reference layout, top to bottom): a dark green banner with the breadcrumb, "Discover
 * trusted local sellers", "Browse all vendors" and "Become a seller"; one toolbar with the search, category,
 * location and sort; a three-column grid of VendorCard; numbered pages (VendorPagination); and the "Have a
 * business? Start selling on GreenFarm." strip.
 * Phones: the banner is as short as the home page's (photo behind the text, one button), and the three menus open as
 * sheets from the bottom of the screen (components/vendor/VendorMenu).
 * Every filter lives in the URL, so results can be shared and survive a reload; values from the URL are checked here
 * and again by the server (GET /api/vendors?view=directory), which also supplies the location list and the number
 * of pages. Each page is its own address (?page=N), replacing the earlier "Load more vendors" button.
 * Kept from before, outside the reference layout: links with ?minRating= still filter, shown as a removable chip
 * (the rating menu was dropped from the toolbar to match the design; "Top rated" sorting remains), and
 * FeaturedVendors still shows the admin's featured sellers (GET /api/content/featured/sellers) above the results on
 * the plain first page. It shows nothing while loading, on error, or when nothing is featured.
 * Above them, "Sponsored stores": up to three stores whose Store Boost is running (GET /api/home/sponsored-stores), on
 * the plain first page; on a search's first page, up to two whose name matches it. Never on a filtered or sorted list.
 * What is shown there is left out below, so no store is on the page twice.
 * Shows "Loading vendors…", a retry message on error, and an empty message with a link back to all vendors.
 * Security: the page shows public seller data only; nothing here decides what a visitor may see.
 */
import { ArrowRight, ArrowUpDown, LayoutGrid, MapPin, Megaphone, Search, Sparkles, Store, X } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import CountedBoost from "../components/common/CountedBoost";
import VendorCard from "../components/common/VendorCard";
import VendorMenu from "../components/vendor/VendorMenu";
import VendorPagination from "../components/vendor/VendorPagination";
import { toQuery } from "../frontApisRoute/products";
import { publicVendorsApi, type PublicVendor } from "../frontApisRoute/vendors";
import { featuredApi } from "../frontApisRoute/featured";
import { boostsApi } from "../frontApisRoute/boosts";
import { useResource } from "../hooks/useResource";
import { useStoreCategories } from "../hooks/useStoreCategories";
import { categoryPhoto, inHomeOrder } from "../utils/categoryPhotos";
import { responsiveImage } from "../utils/links";
import { sponsoredStoresFor } from "../utils/sponsoredPlaces";
import "./vendors.css";

const sorts = [
  ["", "Recommended"],
  ["rating", "Top rated"],
  ["newest", "Newest"],
  ["name", "Name A–Z"],
];
const ratings = ["3", "4", "4.5"];
const maxPage = 5000;
const HERO_PHOTO = "/content/offers-basket.jpg";
const RECRUIT_PHOTO = "/content/market-hero.jpg";

/** The admin's featured sellers, in their order. Renders nothing until they load, or if none are featured. */
function FeaturedVendors({ without }: { without: ReadonlySet<string> }) {
  const { data } = useResource("vendor-directory-featured", featuredApi.sellers);
  const vendors = data?.vendors.filter(vendor => !without.has(vendor.slug)) ?? [];
  if (!vendors.length) return null;
  return (
    <section className="vendor-featured" aria-labelledby="vendor-featured-heading">
      <h2 id="vendor-featured-heading"><Sparkles aria-hidden="true" /> Featured vendors</h2>
      <ul className="vendor-grid" aria-label="Featured vendors">
        {vendors.map(vendor => <li key={vendor.slug}><VendorCard vendor={vendor} /></li>)}
      </ul>
    </section>
  );
}

/** Stores with a paid boost running now, counted when seen or opened (any link of the card). */
function SponsoredStores({ vendors, place }: { vendors: PublicVendor[]; place: "vendors" | "vendorsearch" }) {
  return (
    <section className="vendor-featured vendor-sponsored" aria-labelledby="vendor-sponsored-heading">
      <h2 id="vendor-sponsored-heading"><Megaphone aria-hidden="true" /> Sponsored stores</h2>
      <ul className="vendor-grid" aria-label="Sponsored stores">
        {vendors.map(vendor => <CountedBoost key={vendor.slug} boost={{ visit: vendor, shown: { place, store: vendor.slug } }}><VendorCard vendor={vendor} /></CountedBoost>)}
      </ul>
    </section>
  );
}

export default function VendorDirectory() {
  const [params, setParams] = useSearchParams();
  const { categories } = useStoreCategories();
  const category = params.get("category") ?? "";
  const location = params.get("location")?.trim().slice(0, 120) ?? "";
  const q = params.get("q")?.trim().slice(0, 100) ?? "";
  const rawRating = params.get("minRating") ?? "";
  const minRating = ratings.includes(rawRating) ? rawRating : "";
  const rawSort = params.get("sort") ?? "";
  const sort = sorts.some(([value]) => value === rawSort) ? rawSort : "";
  const requestedPage = Number(params.get("page"));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, maxPage) : 1;
  const query = { q, category, location, minRating, sort, page };
  const result = useResource(`vendor-directory:${toQuery(query)}`, () => publicVendorsApi.directory(query));
  const locations = result.data?.locations ?? [];
  // An older server without a page count: number the pages seen so far, plus the next one when there is one.
  const pages = result.data ? result.data.pages ?? page + (result.data.hasNext ? 1 : 0) : 1;
  const filtered = Boolean(q || category || location || minRating);
  // The key is also the owner, so one search's paid stores never show on another. If they can't be read, there are none.
  const paidFor = sponsoredStoresFor({ q, category, location, minRating, sort, page });
  const paidKey = paidFor === null ? null : `vendor-directory-sponsored:${paidFor}`;
  const paid = useResource(paidKey, () => boostsApi.sponsoredStores(paidFor!), paidKey).data?.vendors ?? [];
  const paidSlugs = new Set(paid.map(vendor => vendor.slug));
  const found = result.data?.vendors ?? [];
  const listed = found.filter(vendor => !paidSlugs.has(vendor.slug));
  const filter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete("page");
    setParams(next);
  };
  // Bring the results into view after a page link or "Browse all vendors" (like the products page does). Opened
  // fresh, their addresses' #vendor-results does the same through ScrollMemory.
  const showResults = () => document.getElementById("vendor-results")?.scrollIntoView({
    block: "start",
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  });
  // A page's address keeps the search and filters and names the results section.
  const pageHref = (number: number) => `/vendors${toQuery({ ...query, page: number > 1 ? number : undefined })}#vendor-results`;

  return (
    <div className="vendor-directory">
      <div className="vendor-directory-inner">
        <section className="vendor-hero" aria-labelledby="vendor-hero-heading">
          <img className="vendor-hero-photo" {...responsiveImage(HERO_PHOTO, 960, "(max-width: 767px) 38rem, 44rem")} alt="" width={960} height={320} fetchPriority="high" decoding="async" />
          <div className="vendor-hero-copy">
            <nav aria-label="Breadcrumb" className="vendor-breadcrumb"><Link to="/">Home</Link><span aria-hidden="true">›</span><span aria-current="page">Vendors</span></nav>
            <p className="vendor-hero-eyebrow">GreenFarm marketplace</p>
            <h1 id="vendor-hero-heading">Discover trusted local sellers</h1>
            <p className="vendor-hero-text">Explore verified businesses, discover fresh products and shop from independent vendors across Ghana.</p>
            <div className="vendor-hero-actions">
              <Link to="/vendors#vendor-results" onClick={showResults} className="vendor-orange">Browse all vendors <ArrowRight aria-hidden="true" /></Link>
              <Link to="/sell" className="vendor-outline">Become a seller</Link>
            </div>
          </div>
        </section>

        <div className="vendor-toolbar">
          <form key={q} role="search" aria-label="Vendor search" className="vendor-search" onSubmit={event => {
            event.preventDefault();
            filter("q", String(new FormData(event.currentTarget).get("q") || "").trim().slice(0, 100));
          }}>
            <button type="submit" aria-label="Search vendors"><Search aria-hidden="true" /></button>
            {/* The server matches business names only, so the hint says so. */}
            <input name="q" type="search" defaultValue={q} maxLength={100} aria-label="Search vendors by name" placeholder="Search vendors by name…" />
          </form>
          <VendorMenu label="Category" icon={<LayoutGrid aria-hidden="true" />} value={category} onChange={value => filter("category", value)} options={[
            { value: "", label: "All categories", photo: "" },
            ...(category && !categories.some(item => item.slug === category) ? [{ value: category, label: category, photo: "" }] : []),
            ...inHomeOrder(categories).map(item => ({ value: item.slug, label: item.name, photo: categoryPhoto(item) })),
          ]} />
          <VendorMenu label="Location" icon={<MapPin aria-hidden="true" />} value={location} onChange={value => filter("location", value)} options={[
            { value: "", label: "All locations" },
            ...(location && !locations.includes(location) ? [{ value: location, label: location }] : []),
            ...locations.map(value => ({ value, label: value })),
          ]} />
          <VendorMenu label="Sort by" icon={<ArrowUpDown aria-hidden="true" />} value={sort} onChange={value => filter("sort", value)}
            options={sorts.map(([value, label]) => ({ value: value!, label: label! }))} />
        </div>

        {minRating && (
          <p className="vendor-active-filter">
            <span>Rated {minRating} stars and up</span>
            <button type="button" onClick={() => filter("minRating", "")} aria-label="Remove the rating filter"><X aria-hidden="true" /></button>
          </p>
        )}

        {paid.length > 0 && <SponsoredStores vendors={paid} place={q ? "vendorsearch" : "vendors"} />}
        {!filtered && page === 1 && <FeaturedVendors without={paidSlugs} />}

        <section id="vendor-results" className="vendor-results" aria-label="Marketplace vendors" aria-busy={result.loading}>
          {result.error ? <p className="vendor-directory-status" role="alert">Couldn’t load the vendors. <button type="button" className="vendor-text-link" onClick={result.reload}>Try again</button></p>
            : result.loading ? <p className="vendor-directory-status" role="status">Loading vendors…</p>
            : found.length ? (
              <>
                {listed.length ? <ul className="vendor-grid">
                  {listed.map(vendor => <li key={vendor.slug}><VendorCard vendor={vendor} /></li>)}
                </ul> : <p className="vendor-directory-status">{q ? "No other vendors match your search." : "Every vendor on this page is shown above."}</p>}
                <VendorPagination page={page} pages={Math.min(pages, maxPage)} href={pageHref} onNavigate={showResults} />
              </>
            )
            : <p className="vendor-directory-status">No vendors found. {(filtered || page > 1) && <Link to="/vendors" className="vendor-text-link">Browse all vendors</Link>}</p>}
        </section>

        <aside className="vendor-recruit" aria-labelledby="vendor-recruit-heading">
          <span className="vendor-recruit-icon" aria-hidden="true"><Store /></span>
          <div className="vendor-recruit-copy">
            <h2 id="vendor-recruit-heading">Have a business? Start selling on GreenFarm.</h2>
            <p>Register your business, reach more customers and grow your sales on Ghana’s trusted fresh food marketplace.</p>
          </div>
          <Link to="/sell" className="vendor-orange">Become a seller <ArrowRight aria-hidden="true" /></Link>
          <img className="vendor-recruit-photo" {...responsiveImage(RECRUIT_PHOTO, 640, "20rem")} alt="" width={640} height={213} loading="lazy" decoding="async" />
        </aside>
      </div>
    </div>
  );
}
