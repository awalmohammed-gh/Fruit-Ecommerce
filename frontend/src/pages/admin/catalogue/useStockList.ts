/**
 * useStockList: what Stock Management and Low Stock share: the list from the server, its search, filter, sort and page in
 * the address, live updates, saving a changed product into the list, and the CSV download. Module: pages/admin/catalogue.
 * @param fallback the stock filter used when the address has none: "" (everything) or "restock" (low and sold out).
 * API: productsApi.listManaged and allManaged, which need catalogue permission on the server.
 */
import { useState } from "react";
import toast, { errorMessage } from "../../../components/toast/toast";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { useAdminPreferences } from "../../../context/AdminPreferencesContext";
import { adminCan } from "../../../frontApisRoute/auth";
import { productsApi, type AdminProduct, type StockFilter } from "../../../frontApisRoute/products";
import { useResource } from "../../../hooks/useResource";
import { adminLive, PRODUCT_DUTIES, useLiveChanges } from "../../../hooks/useLiveChanges";
import { optionRows } from "../../../utils/sellingOptions";
import { useAdminStats } from "../lib/AdminStats";
import { downloadCsv } from "../lib/csv";
import { plural } from "../lib/format";
import { useLowStockThreshold } from "../lib/settings";
import { optionStatus, stockFilter } from "../lib/stock";
import { useCategories } from "../lib/useCategories";
import { useListParams, useRealPage } from "./useListParams";

export function useStockList(fallback: "" | "restock") {
  const { preferences: { pageSize } } = useAdminPreferences();
  const { admin } = useAdminAuth();
  const limit = useLowStockThreshold();
  const stats = useAdminStats();
  const categories = useCategories();
  const { get, set, only, clear, page } = useListParams();
  const [exporting, setExporting] = useState(false);
  const stock = (get("stock") || fallback) as StockFilter | "", q = get("q"), category = get("category"), sort = get("sort");
  const query = { q, category, stock, sort: sort || "stock_asc", lowStockBelow: limit };
  const products = useResource(`stock:${JSON.stringify(query)}:${page}:${pageSize}`, () => productsApi.listManaged({ ...query, page, limit: pageSize }));
  const pagination = products.data?.pagination;
  useRealPage(pagination, only);
  // Stock changed by someone else (or by a checkout) shows within seconds. A stock box being typed in waits until it is
  // left, and each box shows the new stock once it changes (its key includes it).
  useLiveChanges(adminCan(admin, ...PRODUCT_DUTIES) ? adminLive(admin?._id) : null, "products", products.reload);
  // A product is listed when any of its options matches; only the options that do are shown.
  const keep = stockFilter(stock, limit);

  const saved = (updated: AdminProduct) => {
    products.update((data) => ({ ...data, products: data.products.map((product) => (product._id === updated._id ? updated : product)) }));
    stats.refresh("products");
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const lines = optionRows(await productsApi.allManaged(query), keep);
      downloadCsv(fallback ? "greenfarm-low-stock" : "greenfarm-inventory", ["Product", "Category", "Selling option", "SKU", "Stock", "Status", "Price (GHS)", "Stock value (GHS)", "Last updated"],
        lines.map(({ product, option }) => [product.name, categories.nameOf(product.category), option.label, option.sku ?? "", option.stock, optionStatus(option, limit), option.price, Math.round(option.price * option.stock * 100) / 100, product.updatedAt]));
      toast.success(`Exported ${plural(lines.length, "selling option")}`);
    } catch (error) {
      toast.error(errorMessage(error, "Export failed"));
    } finally {
      setExporting(false);
    }
  };

  return {
    canWrite: adminCan(admin, "catalog:write"), limit, stats: stats.products, categories, q, category, stock, sort, set, clear, products, pagination, pageSize,
    rows: products.data ? optionRows(products.data.products, keep) : null, saved, exporting, exportCsv,
  };
}
