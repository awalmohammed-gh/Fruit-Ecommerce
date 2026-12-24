/**
 * The catalogue page, used for browsing (/products and /category/:slug) and, with search=true, for search
 * results. Feature: marketplace discovery.
 * Filters, sort and page live in the URL (utils/catalogFilters.ts), so results can be shared and survive a
 * reload. A signed-in customer's saved sort is applied when the URL has none, so the page waits for the
 * session before loading. Products come from the public product list, paginated by the server.
 * Children: CatalogFilters (sidebar or mobile drawer) and CatalogProductCard. Shows placeholders while
 * loading, a retry message on error, and an empty state with a link to clear the filters.
 * A list seen or loaded ahead in the last few minutes shows at once and is refreshed behind it
 * (hooks/useCatalogResults.ts, hooks/useCatalogPrefetch.ts).
 * The category menu also leads here: ?subcategory=rice-grains or ?type=rice shows only that part of a category, under its
 * name. The names come from GET /product-types (useProductTypes), requested only for such an address.
 * A category page shows one paid brand advert after its first four products (or under the message when it has none).
 * A category page and a search start with a Sponsored row when paid boosts belong there (components/landing/SponsoredRow.tsx,
 * utils/sponsoredPlaces.ts): the first page only, never on a filtered or sorted list. The list below leaves out what the row shows.
 * An address for one of the retired categories (e.g. /category/fruits-vegetables) leads to its main category
 * once the store no longer lists it, so saved links keep working.
 */
import { useEffect, useRef, useState } from "react";
import { useSyncExternalStore } from "react";
import {
  Link,
  Navigate,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Home,
  Search,
  ShoppingBasket,
  SlidersHorizontal,
  Truck,
  X,
} from "lucide-react";
import CatalogProductCard from "../components/card/CatalogProductCard";
import CatalogFilters from "../components/card/CatalogFilters";
import BrandAdvert from "../components/brands/BrandAdvert";
import { boostsApi } from "../frontApisRoute/boosts";
import SponsoredRow from "../components/landing/SponsoredRow";
import { sponsoredWhere } from "../utils/sponsoredPlaces";
import PromoBanners from "../components/landing/PromoBanner";
import ContentLink from "../components/common/ContentLink";
import { productsApi } from "../frontApisRoute/products";
import { useResource } from "../hooks/useResource";
import { useBrandPicture } from "../hooks/useBrandPicture";
import { useCatalogResults } from "../hooks/useCatalogResults";
import { useProductTypes } from "../hooks/useProductTypes";
import { useStoreCategories } from "../hooks/useStoreCategories";
import { labelFromSlug } from "../frontApisRoute/categories";
import { useSiteContent } from "../hooks/useSiteContent";
import { useCustomerAuth } from "../context/CustomerAuthContext";
import {
  categoryPhoto,
  mainCategorySlugs,
  retiredCategory,
} from "../utils/categoryPhotos";
import { backgroundImage, categoryPath, responsiveImage } from "../utils/links";
import { useNearViewport } from "../hooks/useNearViewport";
import {
  browseQuery,
  catalogFilterKeys,
  catalogKey,
  changeCatalogFilter,
  invalidCatalogBudget,
} from "../utils/catalogFilters";
import "./market.css";

const departmentOrder = mainCategorySlugs;
const fallbackPhotos: Record<string, string> = {
  beverages: "/content/category-beverages.jpg",
};
const mobileFilterLayout = () => window.matchMedia("(max-width: 900px)");
const subscribeToFilterLayout = (notify: () => void) => {
  const layout = mobileFilterLayout();
  layout.addEventListener("change", notify);
  return () => layout.removeEventListener("change", notify);
};
const sidebarVisible = () => !mobileFilterLayout().matches;
// How wide the banner photo is drawn: it covers the banner, which on phones is taller than a 3:1 photo, so
// there it is about three times the banner's height. On wider screens it is the banner's width.
const CATALOG_HERO_SIZES =
  "(max-width: 639px) 52rem, (min-width: 1786px) 96rem, calc(100vw - 4rem)";

/**
 * The route's page. Sends a retired category's address to its main category, but only once the store's list has
 * loaded without it, so a category that is still in use is never redirected away.
 */
export default function Products({ search = false }: { search?: boolean }) {
  const { slug } = useParams<{ slug: string }>();
  const { data } = useStoreCategories();
  const [searchParams] = useSearchParams();
  const moved = slug ? retiredCategory(slug) : undefined;
  if (
    moved !== undefined &&
    data &&
    !data.categories.some((item) => item.slug === slug)
  ) {
    const query = searchParams.toString();
    return (
      <Navigate
        replace
        to={`${moved ? categoryPath(moved) : "/products"}${query ? `?${query}` : ""}`}
      />
    );
  }
  return <Catalogue search={search} />;
}

/** Both search and browse use the same URL filters and server-paginated catalogue. */
function Catalogue({ search }: { search: boolean }) {
  const { user, loading: sessionLoading } = useCustomerAuth();
  const [searchParams] = useSearchParams();
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { params, query } = browseQuery(searchParams, {
    slug,
    search,
    savedSort: user?.preferences?.productSort,
  });
  const category = query.category || "";
  const categoryResource = useStoreCategories();
  const { nameOf } = categoryResource;
  const categories = categoryResource.categories
    .filter(
      (item) => departmentOrder.includes(item.slug) || item.productCount > 0,
    )
    .sort((a, b) => {
      const rank = (value: string) => {
        const index = departmentOrder.indexOf(value);
        return index < 0 ? departmentOrder.length : index;
      };
      return rank(a.slug) - rank(b.slug);
    });
  const selectedCategory = categoryResource.data?.categories.find(
    (item) => item.slug === category,
  );
  const categoryPending = !!category && categoryResource.loading;
  // The part of the category being shown: one product type (Rice), or one subcategory (Rice & Grains).
  const shelfCode = query.type ?? query.subcategory;
  const { catalogue, loading: shelfLoading } = useProductTypes(!!shelfCode);
  const nameIn = (list: { code: string; name: string }[] | undefined, code = "") =>
    list?.find((entry) => entry.code === code)?.name ??
    (shelfLoading ? "" : labelFromSlug(code));
  const subcategoryName = nameIn(catalogue?.subcategories, query.subcategory);
  const typeName = nameIn(catalogue?.types, query.type);
  const shelf = query.type ? typeName : subcategoryName;
  const badBudget = invalidCatalogBudget(params);
  const ready =
    (search || !sessionLoading || searchParams.has("sort")) &&
    !badBudget &&
    (!category || !!selectedCategory);
  const results = useCatalogResults(
    ready ? catalogKey(query) : null,
    () => productsApi.list(query),
  );
  const productsLoading =
    results.loading ||
    (!ready && !badBudget && (sessionLoading || categoryPending));
  const [filterOpen, setFilterOpen] = useState(false);
  const showSidebar = useSyncExternalStore(
    subscribeToFilterLayout,
    sidebarVisible,
  );
  const priceBounds = useResource(
    showSidebar || filterOpen ? "catalog-price-ceiling" : null,
    () => productsApi.list({ sort: "price_desc", limit: 1, view: "card" }),
  );
  const ceiling = Math.max(
    600,
    Math.ceil((priceBounds.data?.products[0]?.price ?? 600) / 100) * 100,
    Number(query.maxPrice || 0),
    Number(query.minPrice || 0),
  );
  const { data: content } = useSiteContent();
  const delivery = content?.banners.find(
    (banner) => banner.placement === "home-middle",
  );
  // The delivery banner's photo is a CSS background at the bottom of the page; it loads near the screen.
  const { ref: deliveryRef, near: deliveryNear } = useNearViewport();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(() => new URLSearchParams(params));
  const [failedHero, setFailedHero] = useState("");
  const total = results.data?.pagination.total ?? 0;
  const page = results.data?.pagination.page ?? 1;
  const totalPages = results.data?.pagination.totalPages ?? 1;
  const visible = results.data?.products ?? [];
  const activeFilters = catalogFilterKeys.filter((key) => !!params.get(key));
  const firstPage = Math.max(1, Math.min(page - 2, totalPages - 4));
  const pageNumbers = Array.from(
    { length: Math.min(5, totalPages) },
    (_, index) => firstPage + index,
  );
  const categoryHero =
    selectedCategory?.image?.trim() ||
    fallbackPhotos[category] ||
    categoryPhoto({ slug: category });
  const heroImage = category ? categoryHero : "/content/market-hero.jpg";
  const applyParams = (next: URLSearchParams, replace = false) => {
    const updated = new URLSearchParams(next);
    const selected = updated.get("category");
    if (!search) updated.delete("category");
    const path = search
      ? "/search"
      : selected
        ? `/category/${encodeURIComponent(selected)}`
        : "/products";
    navigate(updated.size ? `${path}?${updated}` : path, { replace });
  };
  const legacyCategory = !search && !slug && searchParams.get("category");
  useEffect(() => {
    if (!legacyCategory) return;
    const next = new URLSearchParams(searchParams);
    next.delete("category");
    navigate(
      `/category/${encodeURIComponent(legacyCategory)}${next.size ? `?${next}` : ""}`,
      { replace: true },
    );
  }, [legacyCategory, searchParams, navigate]);

  // A stale shared link may point beyond the last page after products are removed.
  useEffect(() => {
    if (ready && !results.loading && results.data && page > totalPages) {
      applyParams(
        changeCatalogFilter(params, "page", String(totalPages)),
        true,
      );
    }
    // The result key already includes every filter and page parameter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, results.loading, results.data]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!filterOpen || !dialog) return;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [filterOpen]);

  const updateFilter = (key: string, value: string) =>
    applyParams(changeCatalogFilter(params, key, value));
  const updatePrice = (source: URLSearchParams, min: string, max: string) =>
    changeCatalogFilter(
      changeCatalogFilter(source, "minPrice", min),
      "maxPrice",
      max,
    );
  const reset = (source: URLSearchParams) => {
    const next = new URLSearchParams(source);
    catalogFilterKeys.forEach((key) => next.delete(key));
    next.delete("page");
    return next;
  };
  const clearFilters = () => applyParams(reset(params));
  /** Back to the whole category, keeping the other filters. */
  const leaveShelf = () =>
    applyParams(
      changeCatalogFilter(
        changeCatalogFilter(params, "type", ""),
        "subcategory",
        "",
      ),
    );
  const goToPage = (value: number) => {
    updateFilter("page", String(value));
    document
      .getElementById("catalog-results")
      ?.scrollIntoView({
        block: "start",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
  };
  const brandPicture = useBrandPicture("category", category, !search && !!selectedCategory);
  const brandAdvert = brandPicture && (
    <aside key="brand-advert" className="market-brand-row" aria-label="Advertisement">
      <BrandAdvert key={brandPicture.id} advert={brandPicture} sizes="(max-width: 900px) 100vw, 60rem" />
    </aside>
  );
  const sponsored = sponsoredWhere(searchParams, { category: slug && selectedCategory ? slug : "", search });
  // The key is also the owner, so one list's paid products never show on another while it loads. An extra: if they can't be
  // read, there is no row.
  const sponsoredKey = sponsored && `sponsored-row:${JSON.stringify(sponsored)}`;
  const paid = useResource(sponsoredKey, () => boostsApi.sponsoredFor(sponsored!), sponsoredKey).data?.products ?? [];
  const photo = heroImage && failedHero !== heroImage;
  const unavailableCategory =
    category &&
    !categoryPending &&
    (categoryResource.error || !selectedCategory);
  const paidShown = paid.length > 0 && !unavailableCategory && !results.error;
  const listed = paidShown ? visible.filter((product) => !paid.some((shown) => shown._id === product._id)) : visible;
  const labels: Record<string, string> = {
    category: nameOf(category),
    subcategory: subcategoryName,
    type: typeName,
    organic: "Organic",
    inStock: "In stock",
    availability: "Pre-order",
    stock:
      params.get("stock") === "all"
        ? "All availability"
        : query.stock === "out"
          ? "Out of stock"
          : "In stock",
    vendor:
      visible[0]?.seller?.slug === query.vendor
        ? (visible[0]?.seller?.name ?? "Selected vendor")
        : "Selected vendor",
    location: query.location ?? "Seller location",
    minRating: `${query.minRating} stars and up`,
    onSale: "On sale",
    minPrice: `From GHS ${query.minPrice}`,
    maxPrice: `Up to GHS ${query.maxPrice}`,
  };
  const labelFor = (key: string) => labels[key];

  return (
    <div className="market-page">
      {search ? (
        <header className="catalog-container py-8">
          <Link
            to="/products"
            className="text-ui-caption text-app-green underline"
          >
            Browse all products
          </Link>
          <h1 className="mt-3 text-ui-page text-app-green">
            {query.q ? `Results for “${query.q}”` : "Search the market"}
          </h1>
          <form
            key={query.q}
            className="mt-4 flex max-w-xl gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              updateFilter(
                "q",
                String(new FormData(event.currentTarget).get("q") || "").trim(),
              );
            }}
          >
            <input
              type="search"
              name="q"
              aria-label="Search products"
              defaultValue={query.q}
              placeholder="Search products"
              maxLength={100}
              className="min-w-0 flex-1 rounded-lg border border-app-border bg-white px-3 py-2"
            />
            <button
              type="submit"
              className="rounded-lg bg-app-green px-4 py-2 text-white"
            >
              Search
            </button>
          </form>
        </header>
      ) : (
        <header
          className={`catalog-hero catalog-container${category ? " catalog-category-hero" : ""}`}
        >
          <img
            className="catalog-hero-bg"
            {...responsiveImage(
              !category && photo ? heroImage : "/content/market-hero.jpg",
              1920,
              CATALOG_HERO_SIZES,
            )}
            alt=""
            fetchPriority="high"
            decoding="sync"
          />
          <div className="catalog-hero-overlay" aria-hidden="true" />
          <div className="catalog-hero-inner">
            <div className="catalog-hero-main">
              <nav aria-label="Breadcrumb" className="market-breadcrumb">
                <Link to="/" aria-label="Home">
                  <Home size={14} />
                </Link>
                <Link to="/">Home</Link>
                <ChevronRight size={13} aria-hidden="true" />
                {category ? (
                  <>
                    <Link to="/products">Products</Link>
                    <ChevronRight size={13} aria-hidden="true" />
                    {shelfCode && !categoryPending ? (
                      <>
                        <Link to={categoryPath(category)}>
                          {nameOf(category)}
                        </Link>
                        <ChevronRight size={13} aria-hidden="true" />
                        <span aria-current="page">{shelf || "Loading..."}</span>
                      </>
                    ) : (
                      <span aria-current="page">
                        {categoryPending ? "Loading..." : nameOf(category)}
                      </span>
                    )}
                  </>
                ) : (
                  <span aria-current="page">Products</span>
                )}
              </nav>

              <div className="catalog-hero-copy">
                <div className="catalog-hero-tags">
                  <p className="market-eyebrow">
                    <span />
                    {category ? "Department" : "The GreenFarm Market"}
                  </p>
                  {!productsLoading && !unavailableCategory && total > 0 && (
                    <span className="catalog-hero-count">
                      {total} {total === 1 ? "item" : "items"}
                    </span>
                  )}
                </div>
                <h1>
                  {categoryPending ? (
                    "Your fresh picks..."
                  ) : category ? (
                    shelf || selectedCategory?.name || "Explore the market"
                  ) : (
                    <>
                      Fresh from the farm,{" "}
                      <span>stocked for your kitchen.</span>
                    </>
                  )}
                </h1>
                <p className="catalog-hero-lead">
                  {category
                    ? selectedCategory?.description ||
                      "Handpicked quality groceries delivered straight to your doorstep, anywhere in Ghana."
                    : "Explore crisp produce, bakery favourites, dairy, beverages and everyday pantry staples, all delivered across Ghana."}
                </p>
              </div>
            </div>

            {category && photo && (
              <div className="catalog-hero-medallion" aria-hidden="true">
                <img
                  {...responsiveImage(heroImage, 480, "11rem")}
                  alt=""
                  onError={() => setFailedHero(heroImage)}
                />
              </div>
            )}
          </div>
        </header>
      )}
      <div className="catalog-container">
        {!search && (
          <PromoBanners
            placement={category ? "category" : "products"}
            category={category}
            className="market-promos"
          />
        )}
        {categoryResource.error && !category && (
          <div className="catalog-category-error" role="alert">
            Departments could not be loaded.{" "}
            <button onClick={categoryResource.reload}>Try again</button>
          </div>
        )}
        <div className="catalog-layout">
          <aside className="catalog-sidebar" aria-label="Product filters">
            <CatalogFilters
              categories={categories}
              params={params}
              ceiling={ceiling}
              updateFilter={updateFilter}
              setPrice={(min, max) =>
                applyParams(updatePrice(params, min, max))
              }
              clearFilters={clearFilters}
            />
          </aside>
          <section
            id="catalog-results"
            className="catalog-results"
            aria-label="Products"
          >
            <div className="catalog-toolbar">
              <p role="status" aria-live="polite">
                {productsLoading ? (
                  "Loading products..."
                ) : (
                  <>
                    <strong>{total}</strong>{" "}
                    {total === 1 ? "product" : "products"} in{" "}
                    {shelf || (category ? nameOf(category) : "All Groceries")}
                  </>
                )}
              </p>
              <button
                className="catalog-mobile-filter"
                type="button"
                aria-haspopup="dialog"
                onClick={() => {
                  setDraft(new URLSearchParams(params));
                  setFilterOpen(true);
                }}
              >
                <SlidersHorizontal size={18} /> Filters
              </button>
              <div className="market-sort">
                <label htmlFor="market-sort">Sort by</label>
                <select
                  id="market-sort"
                  value={query.sort}
                  onChange={(event) => updateFilter("sort", event.target.value)}
                >
                  <option value="newest">Newest arrivals</option>
                  <option value="rating">Highest rated</option>
                  <option value="price_asc">Price: low to high</option>
                  <option value="price_desc">Price: high to low</option>
                  <option value="name">Name: A to Z</option>
                </select>
                <ChevronDown size={16} aria-hidden="true" />
              </div>
            </div>
            {activeFilters.length > 0 && (
              <div className="market-active-filters">
                {activeFilters.map((key) => (
                  <button
                    key={key}
                    onClick={() => updateFilter(key, "")}
                    aria-label={`Remove ${labelFor(key)} filter`}
                  >
                    {labelFor(key)}
                    <X size={13} />
                  </button>
                ))}
              </div>
            )}
            {paidShown && <SponsoredRow products={paid} place={search ? "search" : "category"} />}
            {unavailableCategory ? (
              <div className="market-empty" role="alert">
                <ShoppingBasket size={30} />
                <h2>
                  {categoryResource.error
                    ? "We couldn't load this department."
                    : "Category not found"}
                </h2>
                <p>
                  {categoryResource.error ||
                    "This category is currently unavailable."}
                </p>
                <button
                  onClick={
                    categoryResource.error
                      ? categoryResource.reload
                      : clearFilters
                  }
                >
                  {categoryResource.error
                    ? "Try again"
                    : "Browse all groceries"}
                </button>
              </div>
            ) : results.error ? (
              <div className="market-empty" role="alert">
                <AlertCircle size={30} />
                <h2>We couldn't load the products.</h2>
                <p>{results.error}</p>
                <button onClick={results.reload}>Try again</button>
              </div>
            ) : productsLoading ? (
              <div
                className="market-product-grid"
                aria-busy="true"
                aria-label="Loading products"
              >
                {Array.from({ length: 15 }, (_, index) => (
                  <div key={index} className="catalog-card-skeleton" />
                ))}
              </div>
            ) : visible.length && !listed.length ? (
              <p className="market-all-sponsored">Everything found here is in the Sponsored row above.</p>
            ) : visible.length && !badBudget ? (
              <div className="market-product-grid">
                {listed.slice(0, 4).map((product) => (
                  <CatalogProductCard key={product._id} product={product} />
                ))}
                {brandAdvert}
                {listed.slice(4).map((product) => (
                  <CatalogProductCard key={product._id} product={product} />
                ))}
              </div>
            ) : (
              <div className="market-empty">
                <Search size={30} />
                <h2>No products found.</h2>
                <p>
                  {badBudget
                    ? "The minimum price must be less than the maximum price."
                    : shelf && category
                      ? `Nothing is listed under ${shelf} right now.`
                      : activeFilters.length
                        ? "Try another department or adjust your filters."
                        : "Check the spelling, or look through everything we sell."}
                </p>
                {shelf && category && !badBudget ? (
                  <button onClick={leaveShelf}>
                    View all {nameOf(category)}
                  </button>
                ) : activeFilters.length ? (
                  <button onClick={clearFilters}>Clear filters</button>
                ) : (
                  <button onClick={() => navigate("/products")}>Browse all groceries</button>
                )}
              </div>
            )}
            {!productsLoading && !results.error && (!listed.length || badBudget) && brandAdvert}
            {!results.loading &&
              !results.error &&
              !unavailableCategory &&
              totalPages > 1 && (
                <nav className="market-pagination" aria-label="Product pages">
                  <button
                    aria-label="Previous page"
                    disabled={page <= 1}
                    onClick={() => goToPage(page - 1)}
                  >
                    <ArrowLeft size={18} />
                  </button>
                  {pageNumbers.map((value) => (
                    <button
                      key={value}
                      aria-label={`Page ${value}`}
                      aria-current={value === page ? "page" : undefined}
                      onClick={() => goToPage(value)}
                    >
                      {value}
                    </button>
                  ))}
                  <button
                    aria-label="Next page"
                    disabled={page >= totalPages}
                    onClick={() => goToPage(page + 1)}
                  >
                    <ArrowRight size={18} />
                  </button>
                </nav>
              )}
          </section>
        </div>
        {!search && (!content || delivery) && (
          <section
            ref={deliveryRef}
            data-near={deliveryNear || undefined}
            className="catalog-delivery"
            aria-labelledby="catalog-delivery-title"
            style={
              deliveryNear &&
              delivery?.image &&
              ![
                "/content/delivery-van.png",
                "/content/delivery-van.webp",
              ].includes(delivery.image)
                ? { backgroundImage: backgroundImage(delivery.image, 1920) }
                : undefined
            }
          >
            <div>
              <p>
                <Truck size={19} aria-hidden="true" /> From our farm to your
                doorstep
              </p>
              <h2 id="catalog-delivery-title">
                {delivery?.title || "Your weekly shop."}
                <br />
                <span>{delivery?.highlight || "Without the trip."}</span>
              </h2>
              <p>
                Fresh groceries, pantry staples, and more - delivered
                <br className="catalog-desktop-break" /> reliably across Ghana.
              </p>
              <ContentLink
                to={delivery?.buttonLink || "/products"}
                className="catalog-delivery-cta"
              >
                {delivery?.buttonText || "Start shopping"}{" "}
                <ArrowRight size={18} />
              </ContentLink>
            </div>
          </section>
        )}
        {!search && (
          <PromoBanners
            placement="home-bottom"
            className="catalog-extra-promos"
          />
        )}
      </div>
      <dialog
        ref={dialogRef}
        className="catalog-filter-dialog"
        aria-labelledby="catalog-mobile-filter-title"
        onClose={() => setFilterOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            const rect = event.currentTarget.getBoundingClientRect();
            if (
              event.clientX < rect.left ||
              event.clientX > rect.right ||
              event.clientY < rect.top ||
              event.clientY > rect.bottom
            )
              setFilterOpen(false);
          }
        }}
      >
        <div className="catalog-dialog-heading">
          <h2 id="catalog-mobile-filter-title">Filter products</h2>
          <button
            onClick={() => setFilterOpen(false)}
            aria-label="Close filters"
          >
            <X size={24} />
          </button>
        </div>
        <div className="catalog-dialog-body">
          <CatalogFilters
            categories={categories}
            params={draft}
            ceiling={ceiling}
            updateFilter={(key, value) =>
              setDraft((previous) => changeCatalogFilter(previous, key, value))
            }
            setPrice={(min, max) =>
              setDraft((previous) => updatePrice(previous, min, max))
            }
            clearFilters={() => setDraft(reset(draft))}
          />
        </div>
        <div className="catalog-dialog-footer">
          <button onClick={() => setDraft(reset(draft))}>Clear all</button>
          <button
            disabled={invalidCatalogBudget(draft)}
            onClick={() => {
              applyParams(draft);
              setFilterOpen(false);
            }}
          >
            Show products <ArrowRight size={18} />
          </button>
        </div>
      </dialog>
    </div>
  );
}
