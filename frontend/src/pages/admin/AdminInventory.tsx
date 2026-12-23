/**
 * Admin stock management for the GreenFarm catalogue (/admin/inventory, and /admin/inventory/low-stock with
 * lowStockOnly). Feature: inventory (platform side).
 * Props: lowStockOnly, which limits the list to products below the admin's low-stock threshold.
 * Search, stock filter, sort and page live in the URL. Lists and CSV exports use the management endpoints
 * (listManaged, allManaged), which need catalogue permission on the server. Every selling option has its own row
 * (option, SKU, price, stock, status), and a stock filter keeps only the options it matches; a page counts
 * products, so it can show more rows than products. Each row edits its stock in place, refused when an order changed it;
 * failed saves are reported with a toast. The table shows loading, error and empty states.
 */
import { useAdminPreferences } from "../../context/AdminPreferencesContext";
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangleIcon, BoxesIcon, CheckIcon, DownloadIcon, LoaderCircleIcon, PackageCheckIcon, PackageXIcon, SettingsIcon, WalletIcon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import StatCard from "../../components/admin/StatCard";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Pagination from "../../components/admin/Pagination";
import Thumb from "../../components/admin/Thumb";
import { StockBadge } from "../../components/admin/Badge";
import { SearchInput, Select, Tabs, Toolbar } from "../../components/admin/Filters";
import { ApiError } from "../../frontApisRoute/client";
import { productsApi, type AdminProduct, type StockFilter } from "../../frontApisRoute/products";
import { useAdminStats } from "./lib/AdminStats";
import { useCategories } from "./lib/useCategories";
import { useLowStockThreshold } from "./lib/settings";
import { useResource } from "../../hooks/useResource";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { adminCan } from "../../frontApisRoute/auth";
import { adminLive, PRODUCT_DUTIES, useLiveChanges } from "../../hooks/useLiveChanges";
import { optionRows, soldFromStock, type OptionRow } from "../../utils/sellingOptions";
import { optionStatus, stockFilter } from "./lib/stock";
import { downloadCsv } from "./lib/csv";
import { date, money, number, relativeDate } from "./lib/format";
import ui from "../../components/admin/ui.module.css";
import styles from "./pages.module.css";


/** One option's stock, edited in place. onStale: the stock had changed on the server, so the list must be read again. */
function InlineStock({ row: { product, option }, onSaved, onStale }: { row: OptionRow<AdminProduct>; onSaved: (product: AdminProduct) => void; onStale: () => void }) {
  const [value, setValue] = useState(String(option.stock));
  const [saving, setSaving] = useState(false);
  const stock = Number(value);
  const valid = value.trim() !== "" && Number.isInteger(stock) && stock >= 0;
  const changed = valid && stock !== option.stock;

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!changed || saving) return;
    setSaving(true);
    try {
      const result = await productsApi.update(product._id, { variants: [{ _id: option._id, stock, expectedStock: option.stock }] });
      toast.success(`${result.product.name}, ${option.label}: ${number(stock)} in stock`);
      onSaved(result.product);
    } catch (error) {
      toast.error(errorMessage(error, "Unable to update stock"));
      if (error instanceof ApiError && error.currentStock !== undefined) onStale();
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className={styles.inlineStock} onSubmit={save}>
      <input className={`${ui.input} ${ui.num}`} type="number" min={0} step={1} inputMode="numeric" value={value}
        onChange={(event) => setValue(event.target.value)} aria-label={`Stock for ${product.name}, ${option.label}`} aria-invalid={!valid} />
      <button type="submit" className={`${ui.button} ${changed ? ui.primary : ui.secondary} ${ui.small}`} disabled={!changed || saving}>
        {saving ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <CheckIcon aria-hidden="true" />} Save
      </button>
    </form>
  );
}

export default function AdminInventory({ lowStockOnly = false }: { lowStockOnly?: boolean }) {
  const { preferences } = useAdminPreferences();
  const pageSize = preferences.pageSize;
  const threshold = useLowStockThreshold();
  const stats = useAdminStats();
  const categories = useCategories();
  const [params, setParams] = useSearchParams();
  const [exporting, setExporting] = useState(false);
  const fallbackStock: StockFilter | "" = lowStockOnly ? "restock" : "";
  const stock = (params.get("stock") ?? fallbackStock) as StockFilter | "";
  const q = params.get("q") ?? "";
  const sort = params.get("sort") ?? "stock_asc";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const query = { q, stock, sort, page, limit: pageSize, lowStockBelow: threshold };
  const products = useResource(`inventory:${JSON.stringify(query)}`, () => productsApi.listManaged(query));
  // Stock changed by someone else (or by a checkout) shows within seconds. A stock box being typed in waits until it is
  // left, and each box shows the new stock once it changes (InlineStock's key includes it).
  const { admin } = useAdminAuth();
  useLiveChanges(adminCan(admin, ...PRODUCT_DUTIES) ? adminLive(admin?._id) : null, "products", products.reload);
  const counts = stats.products;

  const setFilter = (key: string, value: string) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value); else next.delete(key);
      if (key !== "page") next.delete("page");
      return next;
    }, { replace: key !== "page" });
  };

  const saved = (updated: AdminProduct) => {
    products.update((data) => ({ ...data, products: data.products.map((product) => (product._id === updated._id ? updated : product)) }));
    stats.refresh("products");
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const rows = await productsApi.allManaged({ q, stock, sort, lowStockBelow: threshold });
      downloadCsv(lowStockOnly ? "greenfarm-low-stock" : "greenfarm-inventory", ["Product", "Category", "Selling option", "SKU", "Stock", "Status", "Price (GHS)", "Stock value (GHS)", "Last updated"],
        optionRows(rows, stockFilter(stock, threshold)).map(({ product, option }) => [product.name, categories.nameOf(product.category), option.label, option.sku ?? "", option.stock, optionStatus(option, threshold), option.price, Math.round(option.price * option.stock * 100) / 100, product.updatedAt]));
      toast.success(`Exported ${number(rows.length)} products`);
    } catch (error) {
      toast.error(errorMessage(error, "Export failed"));
    } finally {
      setExporting(false);
    }
  };

  const tabs: { value: StockFilter | ""; label: string; count?: number }[] = lowStockOnly
    ? [
      { value: "restock", label: "Needs restock", count: counts ? counts.lowStock + counts.outOfStock : undefined },
      { value: "low", label: "Low stock", count: counts?.lowStock },
      { value: "out", label: "Out of stock", count: counts?.outOfStock },
    ]
    : [
      { value: "", label: "All products", count: counts?.total },
      { value: "in", label: "In stock", count: counts?.inStock },
      { value: "low", label: "Low stock", count: counts?.lowStock },
      { value: "out", label: "Out of stock", count: counts?.outOfStock },
    ];

  const columns: Column<OptionRow<AdminProduct>>[] = [
    {
      key: "product", header: "Product", primary: true, render: ({ product, option }) => (
        <div className={ui.productCell}>
          <Thumb src={product.image} />
          <div className={ui.cellStack}>
            <Link to={`/admin/products/${product._id}/edit`} className={ui.cellPrimary} style={{ textDecoration: "none" }}>{product.name}</Link>
            <span className={ui.cellSecondary}>{option.label} · {categories.nameOf(product.category)}</span>
            {option.sku && <span className={`${ui.cellSecondary} ${ui.mono}`}>{option.sku}</span>}
          </div>
        </div>
      ),
    },
    { key: "price", header: "Price", align: "right", render: ({ option }) => <span className={ui.num}>{money(option.price)}</span> },
    { key: "current", header: "Current stock", align: "right", render: ({ option }) => <strong className={ui.num}>{number(option.stock)}</strong> },
    { key: "status", header: "Stock status", render: ({ option }) => <StockBadge stock={option.stock} threshold={threshold} availability={option.availability} /> },
    { key: "value", header: "Stock value", align: "right", render: ({ option }) => <span className={ui.num}>{money(option.price * option.stock)}</span> },
    { key: "updated", header: "Last updated", render: ({ product }) => <span className={ui.cellSecondary} title={date(product.updatedAt, true)}>{relativeDate(product.updatedAt)}</span> },
    { key: "action", header: "Update stock", align: "right", render: (row) => !soldFromStock(row.option) ? (row.option.availability === "pre-order" ? <Link to="/admin/preorders?view=own" className={styles.textLink}>Pre-orders</Link> : <span className={ui.cellSecondary}>Not for sale</span>) : <InlineStock key={`${row.key}:${row.option.stock}`} row={row} onSaved={saved} onStale={products.reload} /> },
  ];

  const pagination = products.data?.pagination;

  return (
    <>
      <PageHeader
        title={lowStockOnly ? "Low stock" : "Stock management"}
        description={lowStockOnly ? `Selling options with fewer than ${number(threshold)} left, lowest stock first.` : "Track stock levels and restock. Every selling option has its own stock."}
        actions={
          <>
            <Link to="/admin/settings?section=preferences" className={`${ui.button} ${ui.ghost}`}><SettingsIcon aria-hidden="true" /> Low-stock limit: {number(threshold)}</Link>
            <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={exportCsv} disabled={exporting || !pagination?.total}>
              {exporting ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <DownloadIcon aria-hidden="true" />} Export
            </button>
          </>
        }
      />

      {!lowStockOnly && (
        <section className={ui.statGrid} aria-label="Inventory figures">
          <StatCard label="Units in stock" icon={BoxesIcon} value={counts ? number(counts.stockUnits) : "–"} note={counts ? `Across ${number(counts.total)} products` : undefined} />
          <StatCard label="Stock value" icon={WalletIcon} value={counts ? money(counts.inventoryValue) : "–"} note="At current selling prices" />
          <StatCard label="Low stock" icon={AlertTriangleIcon} tone="warning" to="/admin/inventory/low-stock" value={counts ? number(counts.lowStock) : "–"} note={`Fewer than ${number(threshold)} units`} />
          <StatCard label="Out of stock" icon={PackageXIcon} tone="danger" to="/admin/inventory?stock=out" value={counts ? number(counts.outOfStock) : "–"} note="Can't be ordered" />
        </section>
      )}

      <Panel flush>
        <Tabs label="Stock status" value={stock} onChange={(value) => setFilter("stock", value === fallbackStock ? "" : value)} tabs={tabs} />
        <Toolbar>
          <SearchInput label="Search products" placeholder="Search products" value={q} onChange={(value) => setFilter("q", value)} />
          <Select label="Sort" value={sort} onChange={(value) => setFilter("sort", value === "stock_asc" ? "" : value)} options={[
            { value: "stock_asc", label: "Lowest stock first" }, { value: "updated", label: "Recently updated" }, { value: "name", label: "Name A–Z" },
          ]} />
        </Toolbar>
        <DataTable
          label={lowStockOnly ? "Low stock products" : "Stock levels"}
          columns={columns}
          rows={products.data ? optionRows(products.data.products, stockFilter(stock, threshold)) : null}
          rowKey={(row) => row.key}
          loading={products.loading}
          error={products.error}
          onRetry={products.reload}
          rowTone={({ option }) => { const state = optionStatus(option, threshold); return state === "out" ? "danger" : state === "low" ? "warning" : undefined; }}
          empty={lowStockOnly && !q
            ? { icon: PackageCheckIcon, title: "Nothing needs restocking", text: `Every product has at least ${number(threshold)} units in stock.` }
            : { icon: BoxesIcon, title: "No products found", text: "Try another search or stock filter." }}
        />
        {pagination && <Pagination page={pagination.page} totalPages={pagination.totalPages} total={pagination.total} pageSize={pageSize} noun="products" onChange={(next) => setFilter("page", String(next))} />}
      </Panel>
    </>
  );
}
