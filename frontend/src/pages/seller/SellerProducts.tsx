/**
 * Seller products page (Phase 9), at /seller/:slug/products: every listing of this business, with tabs by listing
 * state (live, in review, not approved, drafts, archived, removed by GreenFarm), search, category and stock filters, sorting and paging.
 * Row actions: edit, update stock, set a discount, publish or move to drafts, archive (the seller's "delete") and
 * restore. Filters live in the address (?listing=&q=&category=&stock=&sort=&page=), so a view can be bookmarked.
 *
 * Module: pages/seller. Parent: SellerLayout (SellerGate: catalog:read). Children: the shared admin components
 * PageHeader, Tabs, Toolbar, SearchInput, Select, DataTable, Thumb, Badge, ActionMenu, Pagination, ConfirmDialog,
 * and the admin StockModal and PricingModal, given the seller's own save calls.
 * State: stocking, pricing, confirm (the archive dialog), busy. Hooks: useSellerWorkspace, useSearchParams,
 * useResource, useStoreCategories. API: GET /api/vendors/:slug/products (filtered and paged by the server),
 * PATCH and DELETE /api/vendors/:slug/products/:id. States: loading skeleton, error with retry, empty per filter.
 * Members without catalog:write (or a business that can't sell yet) see the list without actions.
 *
 * Security: the server lists only this business's listings and checks the permission and owner on every change.
 */
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useState } from "react";
import {
  ArchiveIcon, ArchiveRestoreIcon, BadgePercentIcon, BanknoteIcon, BoxesIcon, EyeIcon, EyeOffIcon, PackageIcon, PencilIcon, PlusIcon, SendIcon,
} from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Thumb from "../../components/admin/Thumb";
import Badge from "../../components/admin/Badge";
import ActionMenu, { type MenuAction } from "../../components/admin/ActionMenu";
import Pagination from "../../components/admin/Pagination";
import { ConfirmDialog } from "../../components/admin/Modal";
import { SearchInput, Select, Tabs, Toolbar } from "../../components/admin/Filters";
import { Notice } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import toast, { errorMessage } from "../../components/toast/toast";
import { useResource } from "../../hooks/useResource";
import { sellerLive, useLiveChanges } from "../../hooks/useLiveChanges";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { sellerApi, type SellerProduct, type SellerProductQuery } from "../../frontApisRoute/vendors";
import { listPricePrefix, unitText } from "../../utils/sellingOptions";
import { productStockState } from "../admin/lib/stock";
import StockModal from "../admin/components/StockModal";
import PricingModal from "../admin/components/PricingModal";
import { money, number, relativeDate } from "../admin/lib/format";
import { LISTING_TABS, listingFromParam, listingState } from "./lib/listings";
import { sellerReady } from "./lib/navigation";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./SellerLayout.module.css";

const PAGE_SIZE = 20;
const SORTS = [
  { value: "newest", label: "Newest first" },
  { value: "updated", label: "Recently updated" },
  { value: "name", label: "Name A–Z" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
  { value: "stock_asc", label: "Stock: lowest first" },
];
const STOCK = [
  { value: "", label: "Any stock" },
  { value: "in", label: "In stock" },
  { value: "low", label: "Low stock" },
  { value: "out", label: "Out of stock" },
];

export default function SellerProducts() {
  const { seller, path } = useSellerWorkspace();
  const canWrite = seller.permissions.includes("catalog:write") && sellerReady(seller);
  const trusted = seller.trustedSeller === true;
  const categories = useStoreCategories();
  const [params, setParams] = useSearchParams();
  const [stocking, setStocking] = useState<SellerProduct | null>(null);
  const [pricing, setPricing] = useState<SellerProduct | null>(null);
  const [confirm, setConfirm] = useState<SellerProduct | null>(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  const filters = {
    listing: listingFromParam(params.get("listing")),
    q: params.get("q") ?? "",
    category: params.get("category") ?? "",
    stock: (params.get("stock") ?? "") as NonNullable<SellerProductQuery["stock"]> | "",
    sort: params.get("sort") ?? "newest",
  };
  const page = Math.max(1, Number(params.get("page")) || 1);
  const query: SellerProductQuery = { ...filters, stock: filters.stock || undefined, page, limit: PAGE_SIZE };
  const products = useResource(`seller-products:${seller.slug}:${JSON.stringify(query)}`, () => sellerApi.products(seller.slug, query));
  const stats = useResource(`seller-product-stats:${seller.slug}`, () => sellerApi.productStats(seller.slug));
  // GreenFarm's review decisions, a teammate's edits and stock sold by checkouts show within seconds.
  const { reload: reloadProducts } = products, { reload: reloadStats } = stats;
  useLiveChanges(sellerLive(seller.slug), "products", () => { reloadProducts(); reloadStats(); });
  const threshold = stats.data?.stats.lowStockBelow ?? 10;
  const hasFilters = Boolean(filters.q || filters.category || filters.stock);

  // A few products fit on a screen or two: the search is enough, and more boxes would only push them down.
  const filterable = hasFilters || filters.sort !== "newest" || (stats.data?.stats.total ?? 0) > 10;

  /** Changes one filter in the address; any change but the page goes back to page 1. */
  const setFilter = (key: string, value: string) => {
    setParams(current => {
      const next = new URLSearchParams(current);
      const isDefault = (key === "sort" && value === "newest") || (key === "listing" && value === "all");
      if (value && !isDefault) next.set(key, value); else next.delete(key);
      if (key !== "page") next.delete("page");
      return next;
    }, { replace: key !== "page" });
  };
  const afterChange = () => { products.reload(); stats.reload(); };

  /** Publishes, moves to drafts or restores one listing. */
  const setPublication = async (product: SellerProduct, publicationStatus: "draft" | "published") => {
    setBusy(true);
    try {
      const result = await sellerApi.updateProduct(seller.slug, product._id, { publicationStatus });
      toast.success(`${result.product.name}: ${listingState(result.product, trusted).label}`);
      afterChange();
    } catch (failure) {
      toast.error(errorMessage(failure, "Unable to update the listing"));
    } finally { setBusy(false); }
  };

  const archive = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      await sellerApi.archiveProduct(seller.slug, confirm._id);
      toast.success(`${confirm.name} archived`);
      setConfirm(null);
      afterChange();
    } catch (failure) {
      toast.error(errorMessage(failure, "Unable to archive the listing"));
    } finally { setBusy(false); }
  };

  /** The row's menu, by listing state. Archived listings can only be restored; removed ones only archived (Phase 10). */
  const actionsFor = (product: SellerProduct): MenuAction[] => {
    const state = listingState(product, trusted).state;
    if (state === "archived") return [{ label: "Restore as draft", icon: ArchiveRestoreIcon, onSelect: () => void setPublication(product, "draft") }];
    if (state === "removed") return [{ label: "Archive", icon: ArchiveIcon, danger: true, onSelect: () => setConfirm(product) }];
    return [
      { label: "Update stock", icon: BoxesIcon, onSelect: () => setStocking(product) },
      { label: "Change price", icon: BanknoteIcon, onSelect: () => navigate(path(`products/${product._id}?step=prices`)) },
      { label: product.discount > 0 ? "Edit discount" : "Add a discount", icon: BadgePercentIcon, onSelect: () => setPricing(product) },
      state === "draft"
        ? { label: trusted ? "Publish" : "Publish for review", icon: SendIcon, onSelect: () => void setPublication(product, "published") }
        : { label: "Move to drafts", icon: EyeOffIcon, onSelect: () => void setPublication(product, "draft") },
      { label: "Archive", icon: ArchiveIcon, danger: true, separated: true, onSelect: () => setConfirm(product) },
    ];
  };

  const columns: Column<SellerProduct>[] = [
    {
      key: "product", header: "Product", primary: true, render: product => (
        <div className={ui.productCell}>
          <Thumb src={product.image} />
          <div className={ui.cellStack}>
            <Link to={path(`products/${product._id}`)} className={ui.cellPrimary} style={{ textDecoration: "none" }}>{product.name}</Link>
            <span className={ui.cellSecondary}>{unitText(product)} · {categories.nameOf(product.category)}</span>
          </div>
        </div>
      ),
    },
    {
      key: "price", header: "Price", align: "right", render: product => (
        <div className={ui.cellStack} style={{ alignItems: "flex-end" }}>
          <span className={ui.num}><strong>{listPricePrefix(product)}{money(product.price)}</strong>{product.discount > 0 && <span className={ui.strike}>{money(product.originalPrice)}</span>}</span>
          {product.discount > 0 && <Badge tone="deal" dot={false}>{product.discount}% off</Badge>}
        </div>
      ),
    },
    { key: "stock", header: "Stock", align: "right", render: product => <span className={ui.num}>{number(product.stock)}</span> },
    { key: "state", header: "Listing", render: product => { const state = listingState(product, trusted); return <span title={product.moderationNote ? `${state.explanation} Reason: ${product.moderationNote}` : state.explanation}><Badge tone={state.tone}>{state.label}</Badge></span>; } },
    { key: "updated", header: "Updated", render: product => <span className={ui.cellSecondary}>{product.updatedAt ? relativeDate(product.updatedAt) : "–"}</span> },
    ...(canWrite ? [{
      key: "actions", header: "", align: "right" as const, render: (product: SellerProduct) => (
        <div className={ui.actions}>
          {listingState(product).state !== "archived" && (listingState(product).state === "removed"
            ? <Link to={path(`products/${product._id}`)} className={ui.iconButton} aria-label={`View ${product.name} and GreenFarm's reason`} title="View"><EyeIcon aria-hidden="true" /></Link>
            : <Link to={path(`products/${product._id}`)} className={`${ui.button} ${ui.secondary} ${ui.small}`} aria-label={`Edit ${product.name}`}><PencilIcon aria-hidden="true" /> Edit</Link>)}
          <ActionMenu label={`More actions for ${product.name}`} actions={actionsFor(product)} />
        </div>
      ),
    }] : []),
  ];

  const pagination = products.data?.pagination;
  const emptyText = filters.listing === "archived" ? "Archived listings appear here. You can restore them as drafts."
    : filters.listing === "removed" ? "Listings GreenFarm took out of the store appear here, with the reason."
    : hasFilters ? "No listings match these filters." : filters.listing === "all" ? "Add your first product to start selling on GreenFarm." : "No listings in this state.";

  return (
    <div className={styles.page}>
      <PageHeader title="Products" description={trusted ? "Your listings in the GreenFarm store. As a trusted seller, your listings go live without review, unless a change would lower GreenFarm's percentage."
        : "Your listings in the GreenFarm store. New and edited listings are reviewed by GreenFarm before they go live."}
        count={pagination ? `${number(pagination.total)} ${pagination.total === 1 ? "listing" : "listings"}` : undefined}
        actions={canWrite ? <Link to={path("products/new")} className={`${ui.button} ${ui.primary}`}><PlusIcon aria-hidden="true" /> Add product</Link> : undefined} />
      {!canWrite && seller.permissions.includes("catalog:write") && <Notice tone="info">Complete your business profile, and make sure the business isn't paused, to add and change listings.</Notice>}

      <Tabs label="Listing state" value={filters.listing} onChange={value => setFilter("listing", value)} tabs={LISTING_TABS} />
      <Toolbar end={hasFilters ? <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => setParams(filters.listing === "all" ? {} : { listing: filters.listing })}>Clear filters</button> : undefined}>
        <SearchInput label="Search listings" placeholder="Search by name or description" value={filters.q} onChange={value => setFilter("q", value)} />
        {filterable && <>
          <Select label="Category" value={filters.category} onChange={value => setFilter("category", value)}
            options={[{ value: "", label: "All categories" }, ...categories.categories.map(category => ({ value: category.slug, label: category.name }))]} />
          <Select label="Stock" value={filters.stock} onChange={value => setFilter("stock", value)} options={STOCK} />
          <Select label="Sort" value={filters.sort} onChange={value => setFilter("sort", value)} options={SORTS} />
        </>}
      </Toolbar>

      <DataTable label="Listings" columns={columns} rows={products.data?.products ?? null} rowKey={product => product._id}
        loading={products.loading || busy} error={products.error} onRetry={products.reload}
        rowTone={product => { const stock = listingState(product).state === "archived" ? "in" : productStockState(product, threshold); return stock === "out" ? "danger" : stock === "low" ? "warning" : undefined; }}
        empty={{ icon: PackageIcon, title: "No listings", text: emptyText,
          action: canWrite && !hasFilters && filters.listing === "all" ? <Link to={path("products/new")} className={`${ui.button} ${ui.primary}`}><PlusIcon aria-hidden="true" /> Add product</Link> : undefined }} />
      {pagination && <Pagination page={pagination.page} totalPages={pagination.totalPages} total={pagination.total} pageSize={PAGE_SIZE} noun="listings" onChange={next => setFilter("page", String(next))} />}

      {stocking && <StockModal product={stocking} threshold={threshold} onClose={() => setStocking(null)}
        save={variants => sellerApi.updateProduct(seller.slug, stocking._id, { variants })}
        onSaved={() => { setStocking(null); afterChange(); }} />}
      {pricing && <PricingModal product={pricing} onClose={() => setPricing(null)}
        save={variants => sellerApi.updateProduct(seller.slug, pricing._id, { variants })}
        onSaved={() => { setPricing(null); afterChange(); }} />}
      <ConfirmDialog open={!!confirm} busy={busy} onClose={() => setConfirm(null)} onConfirm={() => void archive()}
        title="Archive this listing?" confirmLabel="Archive listing"
        message={<><strong>{confirm?.name}</strong> will be removed from the store. Orders that already include it keep their details, and you can restore it from the Archived tab.</>} />
    </div>
  );
}
