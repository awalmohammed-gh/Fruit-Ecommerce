/**
 * Seller inventory page (Phase 9), at /seller/:slug/inventory: stock figures for the business and its listings
 * ordered lowest stock first, with low-stock rows highlighted and a quick "Update stock" action on each row.
 * Every selling option has its own row (option, unit, SKU, price, stock, status); a stock filter keeps only the options
 * it matches. A page counts listings, so it can show more rows than listings.
 * An option on pre-order has no stock to update here: its row leads to the Pre-orders page, where its goods are recorded.
 * Archived listings are left out. The low-stock limit is the business's own setting (Settings, from step 4).
 *
 * Module: pages/seller. Parent: SellerLayout (SellerGate: catalog:read). Children: StatCard, Segmented, SearchInput,
 * Toolbar, DataTable, Thumb, StockBadge, Pagination and the admin StockModal with the seller's own save call.
 * State: stocking (the listing being restocked). Hooks: useSellerWorkspace, useSearchParams, useResource.
 * API: GET /api/vendors/:slug/products/stats, GET /api/vendors/:slug/products?stock=&sort=stock_asc,
 * PATCH /api/vendors/:slug/products/:id (one option's stock, which needs no new review).
 * States: skeleton figures, error with retry, an empty state per filter. Read-only without catalog:write.
 *
 * Security: the server scopes figures and listings to this business and checks catalog:write on every change.
 */
import { Link, useSearchParams } from "react-router-dom";
import { useState } from "react";
import { BanknoteIcon, BoxesIcon, CalendarClockIcon, PackageCheckIcon, PackageXIcon, TriangleAlertIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import StatCard from "../../components/admin/StatCard";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Thumb from "../../components/admin/Thumb";
import { StockBadge } from "../../components/admin/Badge";
import Pagination from "../../components/admin/Pagination";
import { SearchInput, Segmented, Toolbar } from "../../components/admin/Filters";
import { ErrorState } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import { useResource } from "../../hooks/useResource";
import { sellerLive, useLiveChanges } from "../../hooks/useLiveChanges";
import { sellerApi, type SellerProduct, type SellerProductQuery } from "../../frontApisRoute/vendors";
import { useSellingUnits } from "../../hooks/useSellingUnits";
import { optionRows, soldFromStock, type OptionRow } from "../../utils/sellingOptions";
import { optionStatus, stockFilter } from "../admin/lib/stock";
import StockModal from "../admin/components/StockModal";
import { money, number } from "../admin/lib/format";
import { sellerReady } from "./lib/navigation";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./SellerLayout.module.css";

const PAGE_SIZE = 25;
type StockView = "all" | "restock" | "low" | "out";
const VIEWS: { value: StockView; label: string }[] = [
  { value: "all", label: "All" },
  { value: "restock", label: "Needs restocking" },
  { value: "low", label: "Low" },
  { value: "out", label: "Out of stock" },
];

export default function SellerInventory() {
  const { seller, path } = useSellerWorkspace();
  const canWrite = seller.permissions.includes("catalog:write") && sellerReady(seller);
  const [params, setParams] = useSearchParams();
  const { nameOf } = useSellingUnits();
  const [stocking, setStocking] = useState<OptionRow<SellerProduct> | null>(null);
  const view = (VIEWS.some(option => option.value === params.get("stock")) ? params.get("stock") : "all") as StockView;
  const q = params.get("q") ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const query: SellerProductQuery = { stock: view === "all" ? undefined : view, q, sort: "stock_asc", page, limit: PAGE_SIZE };
  const stats = useResource(`seller-product-stats:${seller.slug}`, () => sellerApi.productStats(seller.slug));
  const products = useResource(`seller-inventory:${seller.slug}:${JSON.stringify(query)}`, () => sellerApi.products(seller.slug, query));
  // Stock sold by checkouts and changes made by a teammate show within seconds.
  const { reload: reloadProducts } = products, { reload: reloadStats } = stats;
  useLiveChanges(sellerLive(seller.slug), "products", () => { reloadProducts(); reloadStats(); });
  const figures = stats.data?.stats;
  const threshold = figures?.lowStockBelow ?? 10;
  const loadingValue = <span className={ui.skeletonCell} style={{ width: 70, height: 26 }} aria-label="Loading" />;

  const setFilter = (key: string, value: string) => setParams(current => {
    const next = new URLSearchParams(current);
    if (value && !(key === "stock" && value === "all")) next.set(key, value); else next.delete(key);
    if (key !== "page") next.delete("page");
    return next;
  }, { replace: key !== "page" });

  const columns: Column<OptionRow<SellerProduct>>[] = [
    {
      key: "product", header: "Product", primary: true, render: ({ product, option }) => (
        <div className={ui.productCell}>
          <Thumb src={product.image} />
          <div className={ui.cellStack}>
            <Link to={path(`products/${product._id}`)} className={ui.cellPrimary} style={{ textDecoration: "none" }}>{product.name}</Link>
            <span className={ui.cellSecondary}>{option.label}</span>
          </div>
        </div>
      ),
    },
    { key: "unit", header: "Sold by the", render: ({ option }) => nameOf(option.sellingUnit) },
    { key: "sku", header: "SKU", optional: true, render: ({ option }) => option.sku ? <span className={ui.mono}>{option.sku}</span> : <span className={ui.cellSecondary}>–</span> },
    { key: "price", header: "Price", align: "right", render: ({ option }) => <span className={ui.num}>{money(option.price)}</span> },
    { key: "stock", header: "In stock", align: "right", render: ({ option }) => <strong className={ui.num}>{number(option.stock)}</strong> },
    { key: "status", header: "Status", render: ({ option }) => <StockBadge stock={option.stock} threshold={threshold} availability={option.availability} /> },
    ...(canWrite ? [{
      key: "actions", header: "", align: "right" as const, render: (row: OptionRow<SellerProduct>) => !soldFromStock(row.option) ? (
        row.option.availability === "pre-order" && seller.permissions.includes("orders:read")
          ? <Link to={path("preorders")} className={`${ui.button} ${ui.secondary} ${ui.small}`}><CalendarClockIcon aria-hidden="true" /> Pre-orders</Link> : null
      ) : (
        <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => setStocking(row)} aria-label={`Update stock of ${row.product.name}, ${row.option.label}`}>
          <BoxesIcon aria-hidden="true" /> Update stock
        </button>
      ),
    }] : []),
  ];
  const pagination = products.data?.pagination;

  return (
    <div className={styles.page}>
      <PageHeader title="Stock" description={`Stock for your listings, lowest first. Each selling option has its own stock. Low stock means fewer than ${number(threshold)}.`} />
      {stats.error && !figures ? <ErrorState message={stats.error} onRetry={stats.reload} /> : (
        <section className={ui.statGrid} aria-label="Stock figures">
          <StatCard label="In stock" icon={PackageCheckIcon} value={figures ? number(figures.inStock) : loadingValue}
            note={figures ? `${number(figures.stockUnits)} units in total` : undefined} />
          <StatCard label="Low stock" icon={TriangleAlertIcon} tone={figures && figures.lowStock > 0 ? "warning" : "default"}
            value={figures ? number(figures.lowStock) : loadingValue} note="Restock soon" />
          <StatCard label="Out of stock" icon={PackageXIcon} tone={figures && figures.outOfStock > 0 ? "danger" : "default"}
            value={figures ? number(figures.outOfStock) : loadingValue} note="Can't be ordered" />
          <StatCard label="Stock value" icon={BanknoteIcon} value={figures ? money(figures.inventoryValue) : loadingValue} note="At your selling prices" />
        </section>
      )}

      <Toolbar>
        <Segmented label="Stock level" value={view} onChange={value => setFilter("stock", value)} options={VIEWS} />
        <SearchInput label="Search listings" placeholder="Search by name" value={q} onChange={value => setFilter("q", value)} />
      </Toolbar>
      <DataTable label="Stock" columns={columns} rows={products.data ? optionRows(products.data.products, stockFilter(view, threshold)) : null} rowKey={row => row.key}
        loading={products.loading} error={products.error} onRetry={products.reload}
        rowTone={({ option }) => { const state = optionStatus(option, threshold); return state === "out" ? "danger" : state === "low" ? "warning" : undefined; }}
        empty={{ icon: BoxesIcon, title: view === "all" && !q ? "No listings yet" : "Nothing here",
          text: view === "all" && !q ? "Listings you add will appear here with their stock." : "No listings match this stock level." }} />
      {pagination && <Pagination page={pagination.page} totalPages={pagination.totalPages} total={pagination.total} pageSize={PAGE_SIZE} noun="listings" onChange={next => setFilter("page", String(next))} />}

      {stocking && <StockModal product={stocking.product} optionId={stocking.option._id} threshold={threshold} onClose={() => setStocking(null)}
        save={variants => sellerApi.updateProduct(seller.slug, stocking.product._id, { variants })}
        onSaved={() => { setStocking(null); products.reload(); stats.reload(); }} />}
    </div>
  );
}
