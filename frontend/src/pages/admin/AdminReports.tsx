/**
 * Admin reports page (/admin/reports): CSV downloads of the product catalogue, restock list, category summary,
 * customer list, orders and revenue by product.
 * Feature: platform reporting. A download shows only to people whose work it is: the list of customers to Customers, the
 * orders to Orders, the rest to Reports. The Super Admin has them all. The server checks each one again.
 * Product reports use the report endpoint, which needs the reports:read permission on the server. Category
 * names come from the management list when the admin has categories:manage, and otherwise from the public list,
 * so admins without category rights can still export. Failed exports are reported with a toast.
 */
import { useState } from "react";
import { BoxesIcon, DownloadIcon, FolderTreeIcon, LoaderCircleIcon, PackageIcon, ShoppingBagIcon, TrendingUpIcon, UsersIcon, type LucideIcon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import PageHeader from "../../components/admin/PageHeader";
import Badge from "../../components/admin/Badge";
import { productsApi } from "../../frontApisRoute/products";
import { customersApi } from "../../frontApisRoute/customers";
import { categoriesApi, labelFromSlug } from "../../frontApisRoute/categories";
import { useAdminStats } from "./lib/AdminStats";
import { useLowStockThreshold } from "./lib/settings";
import { adminOrdersApi } from "../../frontApisRoute/orders";
import { optionRows } from "../../utils/sellingOptions";
import { optionStatus, stockFilter } from "./lib/stock";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { adminCan } from "../../frontApisRoute/auth";
import { downloadCsv } from "./lib/csv";
import { number } from "./lib/format";
import ui from "../../components/admin/ui.module.css";
import styles from "./pages.module.css";

interface Report { id: string; /** Any of these permissions, besides reports:read for the page. */ needs?: string[]; title: string; description: string; icon: LucideIcon; rows?: number; run: () => Promise<number> }

export default function AdminReports() {
  const threshold = useLowStockThreshold();
  const { products, customers } = useAdminStats();
  const { admin } = useAdminAuth();
  const [running, setRunning] = useState<string | null>(null);

  const categoryName = async () => {
    const { categories } = await (adminCan(admin, "categories:manage") ? categoriesApi.manage() : categoriesApi.list());
    const names = new Map(categories.map((category) => [category.slug, category.name]));
    return (slug: string) => names.get(slug) ?? labelFromSlug(slug);
  };

  const reports: Report[] = [
    {
      id: "catalogue", title: "Product catalogue", icon: PackageIcon, rows: products?.total,
      description: "Every product with category, pricing, discount, stock and rating, one row per selling option.",
      run: async () => {
        const [rows, nameOf] = await Promise.all([productsApi.report(), categoryName()]);
        downloadCsv("greenfarm-products", ["Name", "Category", "Unit", "SKU", "Price (GHS)", "Original price (GHS)", "Discount %", "Stock", "Organic", "Rating", "Reviews", "Created", "Updated"],
          optionRows(rows).map(({ product: p, option }) => [p.name, nameOf(p.category), option.label, option.sku ?? "", option.price, option.originalPrice ?? option.price, option.discount ?? 0, option.stock, p.isOrganic ? "Yes" : "No", p.rating, p.reviewCount, p.createdAt, p.updatedAt]));
        return rows.length;
      },
    },
    {
      id: "restock", title: "Restock list", icon: BoxesIcon, rows: products ? products.lowStock + products.outOfStock : undefined,
      description: `Selling options with fewer than ${number(threshold)} left, with the value of the stock left.`,
      run: async () => {
        const rows = await productsApi.report({ stock: "restock", sort: "stock_asc", lowStockBelow: threshold });
        downloadCsv("greenfarm-restock", ["Product", "Unit", "Stock", "Status", "Price (GHS)", "Stock value (GHS)"],
          optionRows(rows, stockFilter("restock", threshold)).map(({ product, option }) => [product.name, option.label, option.stock, optionStatus(option, threshold), option.price, Math.round(option.price * option.stock * 100) / 100]));
        return rows.length;
      },
    },
    {
      id: "categories", title: "Category summary", icon: FolderTreeIcon, needs: ["categories:manage"],
      description: "Each category with its product count, including slugs that have no category record.",
      run: async () => {
        const { categories, unlisted } = await categoriesApi.manage();
        downloadCsv("greenfarm-categories", ["Category", "Slug", "Products", "Has record"],
          [...categories.map((c) => [c.name, c.slug, c.productCount, "Yes"]), ...unlisted.map((c) => [labelFromSlug(c.slug), c.slug, c.productCount, "No"])]);
        return categories.length + unlisted.length;
      },
    },
    {
      id: "customers", title: "Customer list", icon: UsersIcon, needs: ["customers:read", "customers:write"], rows: customers?.total,
      description: "Customer names, contact details, account status and join dates.",
      run: async () => {
        const rows = await customersApi.all();
        downloadCsv("greenfarm-customers", ["Name", "Email", "Phone", "Status", "Joined"], rows.map((c) => [c.fullName, c.email, c.phone, c.isActive ? "Active" : "Inactive", c.createdAt]));
        return rows.length;
      },
    },
    {
      id: "orders", title: "Orders", icon: ShoppingBagIcon, needs: ["orders:read", "orders:write"],
      description: "Every order with customer, totals, payment and fulfilment status.",
      run: async () => {
        const rows = await adminOrdersApi.all();
        downloadCsv("greenfarm-orders", ["Order", "Customer", "Email", "Phone", "Date", "Subtotal (GHS)", "Delivery (GHS)", "Tax (GHS)", "Total (GHS)", "Payment", "Status", "Delivery partner", "City", "Region"],
          rows.map((o) => [o.number, o.customer.name, o.customer.email, o.customer.phone, o.createdAt, o.subtotal, o.deliveryFee, o.tax, o.total, o.isPaid ? "Paid" : "Unpaid", o.status, o.deliveryPartner?.fullName ?? "", o.shippingAddress.city, o.shippingAddress.region]));
        return rows.length;
      },
    },
    {
      id: "product-revenue", title: "Revenue by product", icon: TrendingUpIcon,
      description: "Units sold and revenue for each product, excluding cancelled orders.",
      run: async () => {
        const { products: rows } = await adminOrdersApi.productRevenue();
        downloadCsv("greenfarm-revenue-by-product", ["Product", "Unit", "Units sold", "Revenue (GHS)", "Stock remaining"], rows.map((r) => [r.name, r.unit, r.units, r.revenue, r.stock ?? ""]));
        return rows.length;
      },
    },
  ];

  const run = async (report: Report) => {
    setRunning(report.id);
    try {
      const count = await report.run();
      toast.success(`${report.title}: ${number(count)} rows exported`);
    } catch (error) {
      toast.error(errorMessage(error, "Export failed"));
    } finally {
      setRunning(null);
    }
  };

  return (
    <>
      <PageHeader title="Reports" description="Download store data as CSV files for spreadsheets and accounting." />
      <div className={styles.cardGrid}>
        {reports.filter((report) => !report.needs || adminCan(admin, ...report.needs)).map((report) => (
          <article key={report.id} className={styles.reportCard}>
            <span className={styles.reportIcon}><report.icon aria-hidden="true" /></span>
            <h3>{report.title}</h3>
            <p>{report.description}</p>
            <div className={styles.reportMeta}>
              <Badge tone="success" dot={false}>Live data</Badge>
              {report.rows !== undefined && <span className={ui.hint}>{number(report.rows)} rows</span>}
              <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} style={{ marginLeft: "auto" }} onClick={() => run(report)} disabled={running !== null}>
                {running === report.id ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <DownloadIcon aria-hidden="true" />} Export CSV
              </button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
