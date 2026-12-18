/**
 * The marketplace vendor directory (/vendors). Feature: marketplace vendor discovery. Parent: MarketplaceVendors.
 * Search by business name, filter by category, location and minimum rating, sort, and load more. Every filter
 * lives in the URL, so results can be shared and survive a reload; values from the URL are checked here and again
 * by the server (GET /api/vendors?view=directory), which also supplies the location list.
 * State: the "Load more" pages already shown (VendorResults). Children: VendorCard for each seller.
 * Shows "Loading vendors…", a retry message on error, and an empty message with a link back to all vendors.
 * Phase 10 step 4: FeaturedVendors shows the admin's featured sellers (GET /api/content/featured/sellers) above the
 * results on the plain first page (no search or filters). It shows nothing while loading, on error, or when nothing
 * is featured, so the directory itself is never held up by it.
 * Security: the page shows public seller data only; nothing here decides what a visitor may see.
 */
import { Apple, ArrowRight, ChevronDown, Drumstick, Filter, Grid2X2, Leaf, MapPin, Milk, RefreshCw, Search, Sparkles, Star, Store, Wheat } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import VendorCard from "../components/common/VendorCard";
import { toQuery } from "../frontApisRoute/products";
import { publicVendorsApi, type PublicVendor, type VendorDirectoryQuery } from "../frontApisRoute/vendors";
import { featuredApi } from "../frontApisRoute/featured";
import { useResource } from "../hooks/useResource";
import { useStoreCategories } from "../hooks/useStoreCategories";
import { inHomeOrder } from "../utils/categoryPhotos";
import "./vendors.css";

const quickCategories = [
  { slug: "", label: "All vendors", Icon: Grid2X2 },
  { slug: "vegetables-herbs", label: "Vegetables & Herbs", Icon: Leaf },
  { slug: "fresh-fruits", label: "Fresh Fruits", Icon: Apple },
  { slug: "grains-cereals-legumes", label: "Grains & Legumes", Icon: Wheat },
  { slug: "meat-poultry", label: "Meat & Poultry", Icon: Drumstick },
  { slug: "dairy-eggs", label: "Dairy & Eggs", Icon: Milk },
];
const sorts = [
  ["", "Recommended"],
  ["rating", "Top rated"],
  ["newest", "Newest"],
  ["name", "Name A–Z"],
];
const ratings = ["3", "4", "4.5"];
const maxPage = 5000;

function VendorSelect({ label, value, onChange, icon, children }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="vendor-select">
      {icon}
      <select aria-label={label} value={value} onChange={event => onChange(event.target.value)}>{children}</select>
      <ChevronDown aria-hidden="true" />
    </label>
  );
}

/** The admin's featured sellers, in their order. Renders nothing until they load, or if none are featured. */
function FeaturedVendors() {
  const { data } = useResource("vendor-directory-featured", featuredApi.sellers);
  if (!data?.vendors.length) return null;
  return (
    <section className="vendor-featured" aria-labelledby="vendor-featured-heading">
      <h2 id="vendor-featured-heading"><Sparkles aria-hidden="true" /> Featured vendors</h2>
      <ul className="vendor-grid" aria-label="Featured vendors">
        {data.vendors.map(vendor => <li key={vendor.slug}><VendorCard vendor={vendor} /></li>)}
      </ul>
    </section>
  );
}

function VendorResults({ query, first, startPage }: {
  query: VendorDirectoryQuery;
  first: { vendors: PublicVendor[]; hasNext: boolean };
  startPage: number;
}) {
  const [page, setPage] = useState(startPage);
  const [previous, setPrevious] = useState<PublicVendor[]>([]);
  const more = useResource(page > startPage ? `vendor-results:${toQuery({ ...query, page })}` : null,
    () => publicVendorsApi.directory({ ...query, page }));
  const current = page === startPage ? first : more.loading || more.error ? null : more.data;
  const vendors = [...new Map([...previous, ...(current?.vendors ?? [])].map(vendor => [vendor.slug, vendor])).values()];

  return (
    <>
      <ul className="vendor-grid" aria-label="Marketplace vendors" aria-busy={more.loading}>
        {vendors.map(vendor => <li key={vendor.slug}><VendorCard vendor={vendor} /></li>)}
      </ul>
      <div className="vendor-pagination">
        {startPage > 1 && <Link className="vendor-load-more" to={`/vendors${toQuery({ ...query, page: startPage - 1 })}`} rel="prev">Previous vendors</Link>}
        {more.error ? <p role="alert">Couldn’t load more vendors. <button type="button" className="vendor-text-link" onClick={more.reload}>Try again</button></p>
          : (more.loading || (current?.hasNext && page < maxPage)) && (
            <button type="button" className="vendor-load-more" disabled={more.loading} onClick={() => {
              setPrevious(vendors);
              setPage(page + 1);
            }}>
              {more.loading ? "Loading vendors…" : "Load more vendors"} <RefreshCw aria-hidden="true" />
            </button>
          )}
      </div>
    </>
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
  const queryKey = toQuery(query);
  const result = useResource(`vendor-directory:${queryKey}`, () => publicVendorsApi.directory(query));
  const locations = result.data?.locations ?? [];
  const filtered = Boolean(q || category || location || minRating);
  const filter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete("page");
    setParams(next);
  };

  return (
    <div className="vendor-directory">
      <div className="vendor-directory-inner">
        <nav aria-label="Breadcrumb" className="vendor-breadcrumb"><Link to="/">Home</Link><span aria-hidden="true">/</span><span aria-current="page">Vendors</span></nav>
        <header className="vendor-directory-heading">
          <div>
            <h1>Marketplace vendors</h1>
            <p>Discover local stores and shop their fresh picks.</p>
          </div>
          <Link to="/sell" className="vendor-primary"><Store aria-hidden="true" /> Become a seller</Link>
        </header>

        <div className="vendor-directory-tools">
          <form key={q} role="search" aria-label="Vendor search" className="vendor-search" onSubmit={event => {
            event.preventDefault();
            filter("q", String(new FormData(event.currentTarget).get("q") || "").trim().slice(0, 100));
          }}>
            <label>
              <Search aria-hidden="true" />
              <input name="q" type="search" defaultValue={q} maxLength={100} aria-label="Search vendors" placeholder="Search vendors…" />
            </label>
            <button type="submit" className="vendor-primary">Search</button>
          </form>
          <div className="vendor-filters" role="group" aria-label="Filter and sort vendors">
            <VendorSelect label="Category" value={category} onChange={value => filter("category", value)} icon={<Filter aria-hidden="true" />}>
              <option value="">Category</option>
              {category && !categories.some(item => item.slug === category) && <option value={category}>{quickCategories.find(item => item.slug === category)?.label ?? category}</option>}
              {inHomeOrder(categories).map(item => <option key={item.slug} value={item.slug}>{item.name}</option>)}
            </VendorSelect>
            <VendorSelect label="Location" value={location} onChange={value => filter("location", value)} icon={<MapPin aria-hidden="true" />}>
              <option value="">Location</option>
              {location && !locations.includes(location) && <option value={location}>{location}</option>}
              {locations.map(value => <option key={value}>{value}</option>)}
            </VendorSelect>
            <VendorSelect label="Minimum rating" value={minRating} onChange={value => filter("minRating", value)} icon={<Star aria-hidden="true" />}>
              <option value="">Rating</option>
              {ratings.map(value => <option key={value} value={value}>{value} stars and up</option>)}
            </VendorSelect>
            <VendorSelect label="Sort vendors" value={sort} onChange={value => filter("sort", value)}>
              {sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </VendorSelect>
          </div>
        </div>

        <div className="vendor-quick-categories" role="group" aria-label="Quick category filters">
          {quickCategories.map(({ slug, label, Icon }) => (
            <button key={slug} type="button" aria-pressed={category === slug} onClick={() => filter("category", slug)}>
              <Icon aria-hidden="true" /> {label}
            </button>
          ))}
        </div>

        {!filtered && page === 1 && <FeaturedVendors />}

        {result.error ? <p className="vendor-directory-status" role="alert">Couldn’t load the vendors. <button type="button" className="vendor-text-link" onClick={result.reload}>Try again</button></p>
          : result.loading ? <p className="vendor-directory-status" role="status">Loading vendors…</p>
          : result.data?.vendors.length ? <VendorResults key={queryKey} query={query} first={result.data} startPage={page} />
          : <p className="vendor-directory-status">No vendors found. {(filtered || page > 1) && <Link to="/vendors" className="vendor-text-link">Browse all vendors</Link>}</p>}
      </div>
      <aside className="vendor-recruit" aria-labelledby="vendor-recruit-heading">
        <span className="vendor-recruit-icon" aria-hidden="true"><Store /></span>
        <div><h2 id="vendor-recruit-heading">Have a store? Grow your business with GreenFarm</h2><p>Reach more customers and increase your sales.</p></div>
        <Link to="/sell" className="vendor-primary">Become a seller <ArrowRight aria-hidden="true" /></Link>
      </aside>
    </div>
  );
}
