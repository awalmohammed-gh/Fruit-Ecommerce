/**
 * AdminMarketplaceProducts (/admin/marketplace/products, "Vendors Products"): every independent vendor's listings and the
 * review queue. GreenFarm's own goods stay on the Products page. Module: pages/admin (marketplace moderation).
 * The path at the top (catalogue/ListingPath.tsx) shows where all listings stand and opens each list; "In review" comes
 * first, longest waiting at the top. A listing opens in catalogue/ListingReview.tsx, where the decision is made.
 * The list, vendor, category, search, page and open listing live in the address, so a view can be shared.
 * API: marketplaceListingsApi.list and summary. The server needs catalogue permission to look and catalog:write to decide,
 * and nothing on this page can change a vendor's price, text or photos.
 */
import { FlagIcon, FolderTreeIcon, RotateCcwIcon, ShieldCheckIcon, StoreIcon } from "lucide-react";
import Panel from "../../components/admin/Panel";
import Pagination from "../../components/admin/Pagination";
import { SearchInput } from "../../components/admin/Filters";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useAdminPreferences } from "../../context/AdminPreferencesContext";
import { adminCan } from "../../frontApisRoute/auth";
import { marketplaceListingsApi, type ListingState } from "../../frontApisRoute/marketplaceListings";
import { useResource } from "../../hooks/useResource";
import { adminLive, PRODUCT_DUTIES, useLiveChanges } from "../../hooks/useLiveChanges";
import CatalogueHeader from "./catalogue/CatalogueHeader";
import ListingCard from "./catalogue/ListingCard";
import ListingPath from "./catalogue/ListingPath";
import ListingReview from "./catalogue/ListingReview";
import ListStates from "./catalogue/ListStates";
import { useListParams, useRealPage } from "./catalogue/useListParams";
import { useAdminStats } from "./lib/AdminStats";
import { number } from "./lib/format";
import { useCategories } from "./lib/useCategories";
import { Pick } from "./orders/OrderFilters";
import styles from "./catalogue/catalogue.module.css";

/** Each list, with what to say when it is empty. */
const EMPTY: Record<ListingState, string> = {
  review: "Nothing is waiting for you",
  reported: "No shopper has reported a listing",
  live: "No vendor's listing is live",
  draft: "No vendor has a draft",
  rejected: "Nothing is waiting for a vendor to fix",
  removed: "GreenFarm hasn't removed any listing",
  archived: "No vendor has archived a listing",
  all: "No vendor has listed a product yet",
};
const HINT: Partial<Record<ListingState, string>> = {
  review: "New listings, and changes from vendors who aren't trusted yet, come here before shoppers see them.",
  reported: "Listings that shoppers report come here, most reported first.",
};

export default function AdminMarketplaceProducts() {
  const { preferences } = useAdminPreferences();
  const { admin } = useAdminAuth();
  const stats = useAdminStats();
  const categories = useCategories();
  const { get, set, only, clear, page } = useListParams();
  const state = Object.hasOwn(EMPTY, get("state")) ? get("state") as ListingState : "review";
  const filters = { vendor: get("vendor"), category: get("category"), q: get("q") }, reviewing = get("review");
  const query = { state, ...filters, page, limit: preferences.pageSize };
  const listings = useResource(`marketplace-listings:${JSON.stringify(query)}`, () => marketplaceListingsApi.list(query));
  const summary = useResource(`marketplace-listing-counts:${filters.vendor}`, () => marketplaceListingsApi.summary(filters.vendor || undefined));
  const rows = listings.data?.products ?? null, pagination = listings.data?.pagination, counts = summary.data?.counts;
  useRealPage(pagination, only);
  // New and changed listings, and other staff's decisions, show within seconds. An open review stays as it is.
  useLiveChanges(adminCan(admin, ...PRODUCT_DUTIES) ? adminLive(admin?._id) : null, "products", () => { listings.reload(); summary.reload(); });
  const narrowed = !!(filters.vendor || filters.category || filters.q);

  /** Opens a review as a step in the browser's history, so Back closes it, and keeps the page of the list. */
  const open = (id: string) => set("review", id);
  const decided = () => { listings.reload(); summary.reload(); stats.refresh("listings"); };
  /** The listing after this one on the page, offered once a decision is made. */
  const after = (id: string) => rows?.slice(rows.findIndex((row) => row._id === id) + 1).find((row) => row._id !== id) ?? null;

  return (
    <>
      <CatalogueHeader icon={ShieldCheckIcon} title="Vendors Products" count={counts ? `${number(counts.review)} to review` : undefined}
        text="Look at what vendors want to sell before shoppers see it. You decide; only the vendor changes the price, words and photos." />
      <ListingPath state={state} counts={counts} onChange={(next) => set("state", next === "review" ? "" : next)} />

      <Panel flush>
        <div className={styles.filters}>
          <SearchInput label="Search listings" placeholder="Search by product name" value={filters.q} onChange={(value) => set("q", value)} />
          <Pick icon={StoreIcon} name="Vendor" plain value={filters.vendor} options={[{ value: "", label: "All vendors" }, ...(summary.data?.sellers ?? []).map(({ _id, name }) => ({ value: _id, label: name }))]} onChange={(value) => set("vendor", value)} />
          <Pick icon={FolderTreeIcon} name="Category" plain value={filters.category} options={[{ value: "", label: "All categories" }, ...categories.options]} onChange={(value) => set("category", value)} />
          {narrowed && <button type="button" className={styles.clear} onClick={() => clear("vendor", "category", "q")}><RotateCcwIcon aria-hidden="true" /> Clear filters</button>}
        </div>
        <ListStates rows={rows} error={listings.error} onRetry={listings.reload} empty={narrowed
          ? { icon: StoreIcon, title: "No listings match", text: "Try another vendor, category or word, or clear the filters." }
          : { icon: state === "review" ? ShieldCheckIcon : state === "reported" ? FlagIcon : StoreIcon, title: EMPTY[state], text: HINT[state] }}>
          <ul className={styles.rows} aria-label="Vendors' listings" aria-busy={listings.loading} data-compact={preferences.tableDensity === "compact" || undefined}>
            {rows?.map((listing) => <ListingCard key={listing._id} listing={listing} category={categories.nameOf(listing.category)} queue={state === "review"} onOpen={() => open(listing._id)} />)}
          </ul>
        </ListStates>
        {pagination && <Pagination page={pagination.page} totalPages={pagination.totalPages} total={pagination.total} pageSize={preferences.pageSize} noun="listings" onChange={(next) => set("page", String(next))} />}
      </Panel>

      {reviewing && <ListingReview key={reviewing} id={reviewing} categoryName={categories.nameOf} next={after(reviewing)} onOpen={open} onChanged={decided} onClose={() => set("review", "")} />}
    </>
  );
}
