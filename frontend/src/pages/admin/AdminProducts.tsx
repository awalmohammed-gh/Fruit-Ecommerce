/**
 * AdminProducts (/admin/products): GreenFarm's own products (sellers' are on Vendors Products). Module: pages/admin.
 * The market tags at the top are the common questions (what needs restocking, what is sold out, on a deal or organic),
 * with counts that match the list they open. Each product shows every selling option with its price and stock.
 * Search, filters, sort and page live in the address. State: the window that is open, and whether an export runs.
 * API: productsApi.listManaged, allManaged (export), update and remove. The server needs catalogue permission to look and
 * catalog:write to change; view-only staff don't see the buttons it would refuse.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDownUpIcon, DownloadIcon, FolderTreeIcon, LoaderCircleIcon, PackageIcon, PlusIcon, RotateCcwIcon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import Panel from "../../components/admin/Panel";
import Pagination from "../../components/admin/Pagination";
import { ConfirmDialog } from "../../components/admin/Modal";
import { SearchInput } from "../../components/admin/Filters";
import { useAdminPreferences } from "../../context/AdminPreferencesContext";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { adminCan } from "../../frontApisRoute/auth";
import { productsApi, type AdminProduct, type ProductQuery, type ProductStats, type StockFilter } from "../../frontApisRoute/products";
import { useResource } from "../../hooks/useResource";
import { adminLive, PRODUCT_DUTIES, useLiveChanges } from "../../hooks/useLiveChanges";
import { activeOptions, optionRows, soldFromStock } from "../../utils/sellingOptions";
import CatalogueHeader from "./catalogue/CatalogueHeader";
import ListStates from "./catalogue/ListStates";
import ProductRow from "./catalogue/ProductRow";
import { useListParams, useRealPage } from "./catalogue/useListParams";
import PricingModal from "./components/PricingModal";
import StockModal from "./components/StockModal";
import { useAdminStats } from "./lib/AdminStats";
import { downloadCsv } from "./lib/csv";
import { number, plural } from "./lib/format";
import { useLowStockThreshold } from "./lib/settings";
import { optionStatus } from "./lib/stock";
import { useCategories } from "./lib/useCategories";
import { Pick } from "./orders/OrderFilters";
import ui from "../../components/admin/ui.module.css";
import styles from "./catalogue/catalogue.module.css";

const SORTS = [
  { value: "", label: "Newest first" }, { value: "updated", label: "Changed last" }, { value: "name", label: "Name A to Z" },
  { value: "price_asc", label: "Cheapest first" }, { value: "price_desc", label: "Dearest first" },
  { value: "stock_asc", label: "Lowest stock first" }, { value: "rating", label: "Best rated" },
];

/** The market tags: each is one filter of the address, or none. Only one is on at a time, so its count is what it opens. */
const TAG_KEYS = ["stock", "deal", "organic"];
const TAGS: { label: string; key?: "stock" | "deal" | "organic"; value?: string; tone?: string; count: (stats: ProductStats) => number }[] = [
  { label: "Everything", count: (stats) => stats.total },
  { label: "To restock", key: "stock", value: "restock", tone: "low", count: (stats) => stats.needsRestock },
  { label: "Sold out", key: "stock", value: "out", tone: "out", count: (stats) => stats.outOfStock },
  { label: "On a deal", key: "deal", value: "true", tone: "deal", count: (stats) => stats.onSale },
  { label: "Organic", key: "organic", value: "true", count: (stats) => stats.organic },
];

type Open = { kind: "stock" | "deal" | "delete" | "out"; product: AdminProduct } | null;

export default function AdminProducts() {
  const { preferences } = useAdminPreferences();
  const { admin } = useAdminAuth();
  const canWrite = adminCan(admin, "catalog:write");
  const threshold = useLowStockThreshold();
  const stats = useAdminStats();
  const categories = useCategories();
  const { get, set, only, clear, page } = useListParams();
  const [open, setOpen] = useState<Open>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);

  const filters = { q: get("q"), category: get("category"), stock: get("stock") as StockFilter | "", organic: get("organic") as "true" | "false" | "", onSale: get("deal") === "true", sort: get("sort") };
  const query: ProductQuery = { ...filters, page, limit: preferences.pageSize, lowStockBelow: threshold };
  const products = useResource(`products:${JSON.stringify(query)}`, () => productsApi.listManaged(query));
  const pagination = products.data?.pagination, rows = products.data?.products ?? null;
  useRealPage(pagination, only);
  // Stock, prices and listings changed by someone else (or by a checkout) show within seconds.
  useLiveChanges(adminCan(admin, ...PRODUCT_DUTIES) ? adminLive(admin?._id) : null, "products", products.reload);
  const narrowed = !!(filters.q || filters.category || filters.stock || filters.organic || filters.onSale);
  const clearFilters = () => clear("q", "category", ...TAG_KEYS);

  const changed = () => { setOpen(null); products.reload(); stats.refresh("products"); };

  const confirm = async () => {
    if (!open) return;
    const { kind, product } = open;
    setBusy(true);
    try {
      if (kind === "delete") await productsApi.remove(product._id);
      // Only what is sold from stock: an option on pre-order keeps its bookings and the goods set aside for them.
      else await productsApi.update(product._id, { variants: activeOptions(product).filter(soldFromStock).map((option) => ({ _id: option._id, stock: 0 })) });
      toast.success(kind === "delete" ? `${product.name} deleted` : `${product.name} is now sold out`);
      changed();
    } catch (error) {
      toast.error(errorMessage(error, "Something went wrong"));
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const all = await productsApi.allManaged({ ...filters, lowStockBelow: threshold }), lines = optionRows(all);
      downloadCsv("greenfarm-products", ["Name", "Category", "Unit", "SKU", "Price (GHS)", "Original price (GHS)", "Discount %", "Stock", "Stock status", "Organic", "Rating", "Updated"],
        lines.map(({ product, option }) => [product.name, categories.nameOf(product.category), option.label, option.sku ?? "", option.price, option.originalPrice ?? option.price, option.discount ?? 0, option.stock,
          optionStatus(option, threshold), product.isOrganic ? "Yes" : "No", product.rating, product.updatedAt]));
      toast.success(`Exported ${plural(all.length, "product")}, one line for each of ${plural(lines.length, "selling option")}`);
    } catch (error) {
      toast.error(errorMessage(error, "Export failed"));
    } finally {
      setExporting(false);
    }
  };

  const addProduct = canWrite && <Link to="/admin/products/new" className={`${ui.button} ${ui.primary}`}><PlusIcon aria-hidden="true" /> Add product</Link>;
  return (
    <>
      <CatalogueHeader icon={PackageIcon} title="Products" count={stats.products ? plural(stats.products.total, "product") : undefined} text="GreenFarm's own goods, with every size, price and what is left. Vendors' goods have their own page.">
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={exportCsv} disabled={exporting || !pagination?.total}>
          {exporting ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <DownloadIcon aria-hidden="true" />} Export
        </button>
        {addProduct}
      </CatalogueHeader>

      <div className={styles.tags} role="group" aria-label="Quick filters">
        {TAGS.map(({ label, key, value, tone, count }) => {
          const on = key ? (key === "deal" ? filters.onSale : filters[key] === value) : !filters.stock && !filters.organic && !filters.onSale;
          return (
            <button key={label} type="button" className={styles.tag} data-tone={tone} aria-pressed={on} onClick={() => only(TAG_KEYS, on ? undefined : key, value)}>
              <span>{label}</span><strong>{stats.products ? number(count(stats.products)) : "–"}</strong>
            </button>
          );
        })}
      </div>

      <Panel flush>
        <div className={styles.filters}>
          <SearchInput label="Search products" placeholder="Search by name or description" value={filters.q} onChange={(value) => set("q", value)} />
          <Pick icon={FolderTreeIcon} name="Category" plain value={filters.category} options={[{ value: "", label: "All categories" }, ...categories.options]} onChange={(value) => set("category", value)} />
          <Pick icon={ArrowDownUpIcon} name="Sort" plain value={filters.sort} options={SORTS} onChange={(value) => set("sort", value)} />
          {narrowed && <button type="button" className={styles.clear} onClick={clearFilters}><RotateCcwIcon aria-hidden="true" /> Clear filters</button>}
        </div>
        <ListStates rows={rows} error={products.error} onRetry={products.reload} empty={narrowed
          ? { icon: PackageIcon, title: "No products match", text: "Try another word, or clear the filters." }
          : { icon: PackageIcon, title: "No products yet", text: "Add GreenFarm's first product to start selling.", action: addProduct || undefined }}>
          <ul className={styles.rows} aria-label="Products" aria-busy={products.loading} data-compact={preferences.tableDensity === "compact" || undefined}>
            {rows?.map((product) => (
              <ProductRow key={product._id} product={product} category={categories.nameOf(product.category)} threshold={threshold} canWrite={canWrite}
                onStock={() => setOpen({ kind: "stock", product })} onDeal={() => setOpen({ kind: "deal", product })} onSoldOut={() => setOpen({ kind: "out", product })} onDelete={() => setOpen({ kind: "delete", product })} />
            ))}
          </ul>
        </ListStates>
        {pagination && <Pagination page={pagination.page} totalPages={pagination.totalPages} total={pagination.total} pageSize={preferences.pageSize} noun="products" onChange={(next) => set("page", String(next))} />}
      </Panel>

      {open?.kind === "stock" && <StockModal product={open.product} threshold={threshold} onClose={() => setOpen(null)} onSaved={changed} />}
      {open?.kind === "deal" && <PricingModal product={open.product} onClose={() => setOpen(null)} onSaved={changed} />}
      <ConfirmDialog open={open?.kind === "delete" || open?.kind === "out"} busy={busy} onClose={() => setOpen(null)} onConfirm={confirm}
        title={open?.kind === "delete" ? "Delete product?" : "Mark as sold out?"} confirmLabel={open?.kind === "delete" ? "Delete product" : "Set stock to 0"} tone={open?.kind === "delete" ? "danger" : "primary"}
        message={open?.kind === "delete"
          ? <><strong>{open.product.name}</strong> and its reviews are removed for good. To stop selling it for now, mark it as sold out instead.</>
          : <><strong>{open?.product.name}</strong> stays in the shop, but nobody can order it until you add stock. Sizes on pre-order don't change.</>} />
    </>
  );
}
