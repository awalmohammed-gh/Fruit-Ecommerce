/**
 * The marketplace vendor directory (/vendors). Feature: marketplace vendor discovery. Parent: MarketplaceVendors.
 * Vendors page redesign 2 (the owner's picture, 2026-12-26), top to bottom: a dark green banner with the market
 * seller's photo, the breadcrumb, "Discover trusted local sellers", "Explore stores" and "Become a seller"; a strip of
 * four promises (verified sellers, delivery across Ghana, fresh products, deals); one toolbar with the search,
 * category, location, sort and "Clear filters"; "Featured Stores" (StoreTile); "All Stores" with how many stores
 * match, as a grid of VendorCard; numbered pages (VendorPagination); and the "Have a business? Start selling on
 * GreenFarm." strip. The store's navbar and footer are the layout's and are not part of this page.
 * Phones: the banner is as short as the home page's (photo behind the text, one button), the promises are a 2 × 2
 * grid, the featured stores scroll sideways, and the three menus open as sheets from the bottom of the screen
 * (components/vendor/VendorMenu).
 * Every filter lives in the URL, so results can be shared and survive a reload; values from the URL are checked here
 * and again by the server (GET /api/vendors?view=directory), which also supplies the location list, the number of
 * matching stores and the number of pages. The search finds a store by its name, its business category or what it
 * sells (backend services/publicVendors.ts). Each page is its own address (?page=N).
 * Kept from before: links with ?minRating= still filter, shown as a removable chip (there is no rating menu; "Top
 * rated" sorting remains). Featured Stores are the admin's featured sellers (GET /api/content/featured/sellers), on
 * the plain first page only; three show, "View all featured" shows the rest. Nothing shows while they load, on
 * error, or when nothing is featured.
 * Above them, "Sponsored stores": up to three stores whose Store Boost is running (GET /api/home/sponsored-stores), on
 * the plain first page; on a search's first page, up to two whose name matches it. Never on a filtered or sorted list.
 * What is shown there is left out below, so no store is on the page twice.
 * Shows "Loading stores…", a retry message on error, and an empty message with a way back to all stores.
 * Security: the page shows public seller data only; nothing here decides what a visitor may see.
 */
import { useState, type ReactNode } from "react";
import {
  ArrowRight, ArrowUpDown, BadgePercent, Crown, LayoutGrid, Leaf, MapPin, Megaphone, RotateCcw, Search, ShieldCheck,
  Sprout, Store, Truck, X,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import CountedBoost from "../components/common/CountedBoost";
import VendorCard from "../components/common/VendorCard";
import StoreTile from "../components/vendor/StoreTile";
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
/** How many stores a directory page holds: the server's default, three rows of four. */
const PER_PAGE = 12;
/** Featured stores shown before "View all featured". */
const FEATURED_FIRST = 3;
const HERO_PHOTO = "/content/hero-seller-market.jpg";
const RECRUIT_PHOTO = "/content/market-hero.jpg";
const promises = [
  { icon: ShieldCheck, title: "Verified Sellers", text: "Trusted and approved businesses" },
  { icon: Truck, title: "Delivery Across Ghana", text: "Fresh orders brought to your door" },
  { icon: Leaf, title: "Fresh & Quality Products", text: "From the farm to your doorstep" },
  { icon: BadgePercent, title: "Great Deals", text: "Shop and save from top sellers" },
];
const count = new Intl.NumberFormat("en-GH");
/** The search hint: the picture's full sentence, or a shorter one that fits a phone's search box. */
const searchHint = () => window.matchMedia("(max-width: 767px)").matches ? "Store, product or category…" : "Search vendors by name, products or category…";

/** A section heading with its icon, a line under it and, on the right, a link or a count. */
function SectionHead({ id, icon, title, text, children }: { id: string; icon: ReactNode; title: string; text: string; children?: ReactNode }) {
  return (
    <div className="vendor-section-head">
      <span className="vendor-section-icon" aria-hidden="true">{icon}</span>
      <div>
        <h2 id={id}>{title}</h2>
        <p>{text}</p>
      </div>
      {children}
    </div>
  );
}

/** The admin's featured sellers, in their order. Renders nothing until they load, or if none are featured. */
function FeaturedStores({ without }: { without: ReadonlySet<string> }) {
  const { data } = useResource("vendor-directory-featured", featuredApi.sellers);
  const [all, setAll] = useState(false);
  const vendors = data?.vendors.filter(vendor => !without.has(vendor.slug)) ?? [];
  if (!vendors.length) return null;
  const shown = all ? vendors : vendors.slice(0, FEATURED_FIRST);
  return (
    <section className="vendor-section" aria-labelledby="vendor-featured-heading">
      <SectionHead id="vendor-featured-heading" icon={<Crown />} title="Featured Stores" text="Top and verified stores on GreenFarm">
        {vendors.length > FEATURED_FIRST && (
          <button type="button" className="vendor-head-link" aria-expanded={all} aria-controls="vendor-featured-list" onClick={() => setAll(open => !open)}>
            {all ? "Show fewer" : <>View all<span className="vendor-wide-only"> featured</span> ({vendors.length})</>} <ArrowRight aria-hidden="true" />
          </button>
        )}
      </SectionHead>
      <ul id="vendor-featured-list" className="store-tile-row">
        {shown.map(vendor => <li key={vendor.slug}><StoreTile vendor={vendor} /></li>)}
      </ul>
    </section>
  );
}

/** Stores with a paid boost running now, counted when seen or opened (the tile's link). */
function SponsoredStores({ vendors, place }: { vendors: PublicVendor[]; place: "vendors" | "vendorsearch" }) {
  return (
    <section className="vendor-section" aria-labelledby="vendor-sponsored-heading">
      <SectionHead id="vendor-sponsored-heading" icon={<Megaphone />} title="Sponsored stores" text="Stores promoting their shop on GreenFarm" />
      <ul className="store-tile-row">
        {vendors.map(vendor => <CountedBoost key={vendor.slug} boost={{ visit: vendor, shown: { place, store: vendor.slug } }}><StoreTile vendor={vendor} sponsored /></CountedBoost>)}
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
  const anythingSet = filtered || Boolean(sort) || page > 1;
  // The key is also the owner, so one search's paid stores never show on another. If they can't be read, there are none.
  const paidFor = sponsoredStoresFor({ q, category, location, minRating, sort, page });
  const paidKey = paidFor === null ? null : `vendor-directory-sponsored:${paidFor}`;
  const paid = useResource(paidKey, () => boostsApi.sponsoredStores(paidFor!), paidKey).data?.vendors ?? [];
  const paidSlugs = new Set(paid.map(vendor => vendor.slug));
  const found = result.data?.vendors ?? [];
  const listed = found.filter(vendor => !paidSlugs.has(vendor.slug));
  const total = result.data?.total;
  const first = (page - 1) * PER_PAGE + 1;
  const showing = total === undefined || total <= found.length
    ? `Showing ${count.format(found.length)} ${found.length === 1 ? "store" : "stores"}`
    : `Showing ${count.format(first)}–${count.format(first + found.length - 1)} of ${count.format(total)} stores`;
  const filter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete("page");
    setParams(next);
  };
  // Bring the results into view after a page link or "Explore stores" (like the products page does). Opened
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
          <img className="vendor-hero-photo" {...responsiveImage(HERO_PHOTO, 960, "(max-width: 767px) 38rem, 46rem")} alt="" width={960} height={540} fetchPriority="high" decoding="async" />
          <div className="vendor-hero-copy">
            <nav aria-label="Breadcrumb" className="vendor-breadcrumb"><Link to="/">Home</Link><span aria-hidden="true">›</span><span aria-current="page">Vendors</span></nav>
            <p className="vendor-hero-eyebrow">GreenFarm marketplace</p>
            <h1 id="vendor-hero-heading">Discover trusted local sellers</h1>
            <p className="vendor-hero-text">Shop from verified businesses, market vendors and farmers delivering quality products across Ghana.</p>
            <div className="vendor-hero-actions">
              <Link to="/vendors#vendor-results" onClick={showResults} className="vendor-orange"><Store aria-hidden="true" /> Explore stores <ArrowRight aria-hidden="true" /></Link>
              <Link to="/sell" className="vendor-outline"><Sprout aria-hidden="true" /> Become a seller</Link>
            </div>
          </div>
        </section>

        <ul className="vendor-promises" aria-label="Why shop with GreenFarm sellers">
          {promises.map(({ icon: Icon, title, text }) => (
            <li key={title}>
              <span aria-hidden="true"><Icon /></span>
              <p><strong>{title}</strong><span>{text}</span></p>
            </li>
          ))}
        </ul>

        <div className="vendor-toolbar">
          <form key={q} role="search" aria-label="Store search" className="vendor-search" onSubmit={event => {
            event.preventDefault();
            filter("q", String(new FormData(event.currentTarget).get("q") || "").trim().slice(0, 100));
          }}>
            <button type="submit" aria-label="Search stores"><Search aria-hidden="true" /></button>
            {/* The server matches a store's name, its business category and the names and categories of its products. */}
            <input name="q" type="search" defaultValue={q} maxLength={100} aria-label="Search stores by name, product or category" placeholder={searchHint()} />
          </form>
          <VendorMenu label="Category" icon={<LayoutGrid aria-hidden="true" />} value={category} onChange={value => filter("category", value)} options={[
            { value: "", label: "All Categories", photo: "" },
            ...(category && !categories.some(item => item.slug === category) ? [{ value: category, label: category, photo: "" }] : []),
            ...inHomeOrder(categories).map(item => ({ value: item.slug, label: item.name, photo: categoryPhoto(item) })),
          ]} />
          <VendorMenu label="Location" icon={<MapPin aria-hidden="true" />} value={location} onChange={value => filter("location", value)} options={[
            { value: "", label: "All Locations" },
            ...(location && !locations.includes(location) ? [{ value: location, label: location }] : []),
            ...locations.map(value => ({ value, label: value })),
          ]} />
          <VendorMenu label="Sort by" icon={<ArrowUpDown aria-hidden="true" />} value={sort} onChange={value => filter("sort", value)}
            options={sorts.map(([value, label]) => ({ value: value!, label: label! }))} />
          <button type="button" className="vendor-clear" disabled={!anythingSet} onClick={() => setParams(new URLSearchParams())}>
            <RotateCcw aria-hidden="true" /> Clear filters
          </button>
        </div>

        {minRating && (
          <p className="vendor-active-filter">
            <span>Rated {minRating} stars and up</span>
            <button type="button" onClick={() => filter("minRating", "")} aria-label="Remove the rating filter"><X aria-hidden="true" /></button>
          </p>
        )}

        {paid.length > 0 && <SponsoredStores vendors={paid} place={q ? "vendorsearch" : "vendors"} />}
        {!filtered && page === 1 && <FeaturedStores without={paidSlugs} />}

        <section id="vendor-results" className="vendor-section vendor-results" aria-labelledby="vendor-all-heading" aria-busy={result.loading}>
          <SectionHead id="vendor-all-heading" icon={<Store />} title={q ? `Stores for “${q}”` : "All Stores"} text={q ? "By name, category or what they sell" : "Browse all vendors on GreenFarm"}>
            {result.data && found.length > 0 && <p className="vendor-count" role="status">{showing}</p>}
          </SectionHead>
          {result.error ? <p className="vendor-directory-status" role="alert">Couldn’t load the stores. <button type="button" className="vendor-text-link" onClick={result.reload}>Try again</button></p>
            : result.loading ? <p className="vendor-directory-status" role="status">Loading stores…</p>
            : found.length ? (
              <>
                {listed.length ? <ul className="vendor-grid">
                  {listed.map(vendor => <li key={vendor.slug}><VendorCard vendor={vendor} /></li>)}
                </ul> : <p className="vendor-directory-status">{q ? "No other stores match your search." : "Every store on this page is shown above."}</p>}
                <VendorPagination page={page} pages={Math.min(pages, maxPage)} href={pageHref} onNavigate={showResults} />
              </>
            )
            : (
              <div className="vendor-directory-status vendor-empty">
                <span aria-hidden="true"><Search /></span>
                <p><strong>No stores found</strong>{anythingSet ? "Try another word, or clear the filters to see every store." : "There are no stores to show yet."}</p>
                {anythingSet && <button type="button" className="vendor-text-link" onClick={() => setParams(new URLSearchParams())}>Clear filters</button>}
              </div>
            )}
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
