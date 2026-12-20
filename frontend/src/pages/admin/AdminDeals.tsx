/**
 * Admin page for running product deals (/admin/deals): lists discounted GreenFarm products, starts a deal from
 * a product picker and ends a deal. A deal belongs to one selling option of a product, so each discounted option is a row. Feature: promotions (platform side).
 * Reads through the management product endpoints (listManaged), which need catalogue permission on the server.
 * The deal list and the picker each show loading, error and empty states; failed saves are reported with a toast.
 */
import { useAdminPreferences } from "../../context/AdminPreferencesContext";
import { useState } from "react";
import { BadgePercentIcon, PencilIcon, PlusIcon, TagIcon, TrophyIcon, XCircleIcon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import StatCard from "../../components/admin/StatCard";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Pagination from "../../components/admin/Pagination";
import ActionMenu from "../../components/admin/ActionMenu";
import Modal, { ConfirmDialog } from "../../components/admin/Modal";
import Thumb from "../../components/admin/Thumb";
import Badge, { StockBadge } from "../../components/admin/Badge";
import { SearchInput, Toolbar } from "../../components/admin/Filters";
import { EmptyState, ErrorState } from "../../components/admin/States";
import { productsApi, type AdminProduct } from "../../frontApisRoute/products";
import { optionRows, unitText, type OptionRow } from "../../utils/sellingOptions";
import PricingModal from "./components/PricingModal";
import { useAdminStats } from "./lib/AdminStats";
import { useLowStockThreshold } from "./lib/settings";
import { useResource } from "../../hooks/useResource";
import { money, number } from "./lib/format";
import ui from "../../components/admin/ui.module.css";
import styles from "./pages.module.css";


function ProductPicker({ onPick, onClose }: { onPick: (product: AdminProduct) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const results = useResource(`deal-picker:${q}`, () => productsApi.listManaged({ q, limit: 8, sort: q ? "name" : "updated" }));
  return (
    <Modal open onClose={onClose} title="Create a deal" description="Choose the product to put on sale."
      footer={<button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose}>Cancel</button>}>
      <div className={styles.stack16}>
        <SearchInput label="Search products" placeholder="Search products" value={q} onChange={setQ} />
        {results.error ? <ErrorState message={results.error} onRetry={results.reload} />
          : !results.data ? <span className={ui.skeletonCell} />
          : results.data.products.length === 0 ? <EmptyState title="No products found" text="Try another name." />
          : (
            <ul className={`${styles.list} ${ui.panel}`}>
              {results.data.products.map((product) => (
                <li key={product._id} className={styles.listItem}>
                  <Thumb src={product.image} size={36} />
                  <div className={styles.listMain}>
                    <span className={styles.name}>{product.name}</span>
                    <span className={styles.meta}>{money(product.price)} · {unitText(product)}{product.discount > 0 ? ` · already ${product.discount}% off` : ""}</span>
                  </div>
                  <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => onPick(product)}>{product.discount > 0 ? "Edit" : "Select"}</button>
                </li>
              ))}
            </ul>
          )}
      </div>
    </Modal>
  );
}

export default function AdminDeals() {
  const { preferences } = useAdminPreferences();
  const pageSize = preferences.pageSize;
  const threshold = useLowStockThreshold();
  const stats = useAdminStats();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [picking, setPicking] = useState(false);
  const [pricing, setPricing] = useState<{ product: AdminProduct; optionId?: string } | null>(null);
  const [ending, setEnding] = useState<OptionRow<AdminProduct> | null>(null);
  const [busy, setBusy] = useState(false);
  const query = { q, onSale: true, sort: "discount", page, limit: pageSize };
  const deals = useResource(`deals:${JSON.stringify(query)}`, () => productsApi.listManaged(query));
  const counts = stats.products;
  const soldOut = useResource("deals-out", () => productsApi.listManaged({ onSale: true, stock: "out", limit: 1 }));

  const refresh = () => { deals.reload(); stats.refresh("products"); soldOut.reload(); };

  const endDeal = async () => {
    if (!ending) return;
    setBusy(true);
    try {
      await productsApi.update(ending.product._id, { variants: [{ _id: ending.option._id, originalPrice: null }] });
      toast.success(`Deal on ${ending.product.name}${ending.several ? ` (${ending.option.label})` : ""} ended`);
      setEnding(null);
      refresh();
    } catch (error) {
      toast.error(errorMessage(error, "Unable to end the deal"));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<OptionRow<AdminProduct>>[] = [
    {
      key: "product", header: "Product", primary: true, render: ({ product, option }) => (
        <div className={ui.productCell}>
          <Thumb src={product.image} />
          <div className={ui.cellStack}><span className={ui.cellPrimary}>{product.name}</span><span className={ui.cellSecondary}>{option.label}</span></div>
        </div>
      ),
    },
    { key: "was", header: "Original price", align: "right", render: ({ option }) => <span className={`${ui.num} ${ui.cellSecondary}`} style={{ textDecoration: "line-through" }}>{money(option.originalPrice ?? option.price)}</span> },
    { key: "now", header: "Sale price", align: "right", render: ({ option }) => <strong className={ui.num}>{money(option.price)}</strong> },
    { key: "discount", header: "Discount", render: ({ option }) => <Badge tone="deal" dot={false}>{option.discount}% off</Badge> },
    { key: "saving", header: "Customer saves", align: "right", render: ({ option }) => <span className={ui.num}>{money((option.originalPrice ?? option.price) - option.price)}</span> },
    { key: "stock", header: "Stock", render: ({ option }) => <StockBadge stock={option.stock} threshold={threshold} availability={option.availability} /> },
    {
      key: "actions", header: "", align: "right", render: (row) => (
        <ActionMenu label={`Actions for ${row.product.name}, ${row.option.label}`} actions={[
          { label: "Edit deal", icon: PencilIcon, onSelect: () => setPricing({ product: row.product, optionId: row.option._id }) },
          { label: "End deal", icon: XCircleIcon, danger: true, separated: true, onSelect: () => setEnding(row) },
        ]} />
      ),
    },
  ];

  const pagination = deals.data?.pagination;

  return (
    <>
      <PageHeader
        title="Deals & discounts"
        description="Products on sale. Discounts are calculated from the original and sale price."
        actions={<button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setPicking(true)}><PlusIcon aria-hidden="true" /> New deal</button>}
      />

      <section className={ui.statGrid} aria-label="Deal figures">
        <StatCard label="Active deals" icon={TagIcon} value={counts ? number(counts.onSale) : "–"} note={counts ? `of ${number(counts.total)} products` : undefined} />
        <StatCard label="Average discount" icon={BadgePercentIcon} value={counts ? (counts.averageDiscount ? `${Math.round(counts.averageDiscount)}%` : "–") : "–"} note="Across active deals" />
        <StatCard label="Biggest discount" icon={TrophyIcon} value={counts ? (counts.biggestDiscount ? `${counts.biggestDiscount}%` : "–") : "–"} note="Single product" />
        <StatCard label="Deals out of stock" icon={XCircleIcon} tone="warning" to="/admin/products?stock=out" value={soldOut.data ? number(soldOut.data.pagination.total) : "–"} note="Customers can't buy these" />
      </section>

      <Panel flush>
        <Toolbar>
          <SearchInput label="Search deals" placeholder="Search products on sale" value={q} onChange={(value) => { setQ(value); setPage(1); }} />
        </Toolbar>
        <DataTable
          label="Active deals"
          columns={columns}
          rows={deals.data ? optionRows(deals.data.products, (option) => (option.discount ?? 0) > 0) : null}
          rowKey={(row) => row.key}
          loading={deals.loading}
          error={deals.error}
          onRetry={deals.reload}
          rowTone={({ option }) => (option.stock <= 0 ? "danger" : undefined)}
          empty={q
            ? { icon: TagIcon, title: "No deals match", text: "Try another product name." }
            : { icon: TagIcon, title: "No active deals", text: "Put a product on sale to show a discount badge in the store.", action: <button type="button" className={`${ui.button} ${ui.primary} ${ui.small}`} onClick={() => setPicking(true)}><PlusIcon aria-hidden="true" /> New deal</button> }}
        />
        {pagination && <Pagination page={pagination.page} totalPages={pagination.totalPages} total={pagination.total} pageSize={pageSize} noun="deals" onChange={setPage} />}
      </Panel>

      {picking && <ProductPicker onClose={() => setPicking(false)} onPick={(product) => { setPicking(false); setPricing({ product }); }} />}
      {pricing && <PricingModal {...pricing} onClose={() => setPricing(null)} onSaved={() => { setPricing(null); refresh(); }} />}
      <ConfirmDialog open={!!ending} busy={busy} onClose={() => setEnding(null)} onConfirm={endDeal} title="End this deal?" confirmLabel="End deal"
        message={<><strong>{ending?.product.name}{ending?.several ? ` (${ending.option.label})` : ""}</strong> will stay at {ending ? money(ending.option.price) : ""} with no discount. To restore the old price, edit the product.</>} />
    </>
  );
}
