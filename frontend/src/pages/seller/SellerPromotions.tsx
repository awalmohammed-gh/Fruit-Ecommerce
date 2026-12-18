/**
 * Seller promotions page (Phase 9), at /seller/:slug/promotions: the business's listings on sale, with the
 * discount, the saving and the stock of each, and actions to start, change or end a discount. A discount is an
 * original ("was") price above the selling price; the server works out the percentage. There are no coupons or
 * platform-funded promotions: the seller discounts their own products only.
 *
 * Module: pages/seller. Parent: SellerLayout (SellerGate: catalog:write). Children: PageHeader, StatCard, Panel,
 * Toolbar, SearchInput, DataTable, Pagination, ActionMenu, Thumb, Badge, StockBadge, Modal and ConfirmDialog, the
 * admin PricingModal (with the seller's own save call) and ProductPicker below.
 * State: q, page, picking (picker open), pricing (the listing being priced), ending (the discount to end), busy.
 * Hooks: useSellerWorkspace, useResource.
 * API: GET /api/vendors/:slug/products?onSale=true&sort=discount (and &stock=out for a count), GET /api/vendors/:slug/products/stats,
 * PATCH /api/vendors/:slug/products/:id ({ price, originalPrice } or { originalPrice: null }). Price changes do not
 * send a listing back for review.
 * States: loading rows, error with retry, empty (with a "New discount" action), a notice when the business cannot
 * sell yet (actions are then hidden). Not reusable outside the seller workspace.
 *
 * Security: the server scopes every listing to this business and checks catalog:write on each change; another
 * seller's listing is a 404. Hiding the actions here is only a convenience.
 */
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
import { EmptyState, ErrorState, Notice } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import { useResource } from "../../hooks/useResource";
import { sellerApi, type SellerProduct } from "../../frontApisRoute/vendors";
import PricingModal from "../admin/components/PricingModal";
import { money, number } from "../admin/lib/format";
import adminPages from "../admin/pages.module.css";
import { sellerReady } from "./lib/navigation";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./SellerLayout.module.css";

const PAGE_SIZE = 20;

/**
 * Searches this business's live and draft listings to choose one to discount.
 * Props: slug (the business), onPick (the chosen listing), onClose. State: q. API: GET /api/vendors/:slug/products.
 * States: loading, error with retry, no results.
 */
function ProductPicker({ slug, onPick, onClose }: { slug: string; onPick: (product: SellerProduct) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const results = useResource(`seller-promo-picker:${slug}:${q}`, () => sellerApi.products(slug, { q, limit: 8, sort: q ? "name" : "updated" }));
  return (
    <Modal open onClose={onClose} title="New discount" description="Choose one of your products to put on sale."
      footer={<button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose}>Cancel</button>}>
      <div className={adminPages.stack16}>
        <SearchInput label="Search your products" placeholder="Search your products" value={q} onChange={setQ} />
        {results.error ? <ErrorState message={results.error} onRetry={results.reload} />
          : !results.data ? <span className={ui.skeletonCell} />
          : results.data.products.length === 0 ? <EmptyState title="No products found" text="Try another name." />
          : (
            <ul className={`${adminPages.list} ${ui.panel}`}>
              {results.data.products.map(product => (
                <li key={product._id} className={adminPages.listItem}>
                  <Thumb src={product.image} size={36} />
                  <div className={adminPages.listMain}>
                    <span className={adminPages.name}>{product.name}</span>
                    <span className={adminPages.meta}>{money(product.price)} · {product.unit}{product.discount > 0 ? ` · already ${product.discount}% off` : ""}</span>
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

export default function SellerPromotions() {
  const { seller } = useSellerWorkspace();
  const canWrite = sellerReady(seller);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [picking, setPicking] = useState(false);
  const [pricing, setPricing] = useState<SellerProduct | null>(null);
  const [ending, setEnding] = useState<SellerProduct | null>(null);
  const [busy, setBusy] = useState(false);
  const query = { q, onSale: true, sort: "discount", page, limit: PAGE_SIZE };
  const deals = useResource(`seller-promotions:${seller.slug}:${JSON.stringify(query)}`, () => sellerApi.products(seller.slug, query));
  const stats = useResource(`seller-product-stats:${seller.slug}`, () => sellerApi.productStats(seller.slug));
  const soldOut = useResource(`seller-promotions-out:${seller.slug}`, () => sellerApi.products(seller.slug, { onSale: true, stock: "out", limit: 1 }));
  const counts = stats.data?.stats;
  const rows = deals.data?.products ?? [];
  // Figures for the page in view; the server orders by discount, so the first row has the biggest.
  const biggest = rows[0]?.discount ?? 0;

  const refresh = () => { deals.reload(); stats.reload(); soldOut.reload(); };

  const endDiscount = async () => {
    if (!ending) return;
    setBusy(true);
    try {
      await sellerApi.updateProduct(seller.slug, ending._id, { originalPrice: null });
      toast.success(`Discount on ${ending.name} ended`);
      setEnding(null);
      refresh();
    } catch (error) {
      toast.error(errorMessage(error, "Unable to end the discount"));
    } finally {
      setBusy(false);
    }
  };

  const newButton = (small = false) => (
    <button type="button" className={`${ui.button} ${ui.primary} ${small ? ui.small : ""}`} onClick={() => setPicking(true)}>
      <PlusIcon aria-hidden="true" /> New discount
    </button>
  );

  const columns: Column<SellerProduct>[] = [
    {
      key: "product", header: "Product", primary: true, render: product => (
        <div className={ui.productCell}>
          <Thumb src={product.image} />
          <div className={ui.cellStack}><span className={ui.cellPrimary}>{product.name}</span><span className={ui.cellSecondary}>{product.unit}</span></div>
        </div>
      ),
    },
    { key: "was", header: "Original price", align: "right", render: product => <span className={`${ui.num} ${ui.cellSecondary}`} style={{ textDecoration: "line-through" }}>{money(product.originalPrice)}</span> },
    { key: "now", header: "Sale price", align: "right", render: product => <strong className={ui.num}>{money(product.price)}</strong> },
    { key: "discount", header: "Discount", render: product => <Badge tone="deal" dot={false}>{product.discount}% off</Badge> },
    { key: "saving", header: "Customer saves", align: "right", render: product => <span className={ui.num}>{money(product.originalPrice - product.price)}</span> },
    { key: "stock", header: "Stock", render: product => <StockBadge stock={product.stock} threshold={counts?.lowStockBelow ?? 10} /> },
    ...(canWrite ? [{
      key: "actions", header: "", align: "right" as const, render: (product: SellerProduct) => (
        <ActionMenu label={`Actions for ${product.name}`} actions={[
          { label: "Change discount", icon: PencilIcon, onSelect: () => setPricing(product) },
          { label: "End discount", icon: XCircleIcon, danger: true, separated: true, onSelect: () => setEnding(product) },
        ]} />
      ),
    }] : []),
  ];

  const pagination = deals.data?.pagination;

  return (
    <div className={styles.page}>
      <PageHeader
        title="Promotions"
        description="Discounts on your own products. Shoppers see the original price crossed out and a discount badge."
        actions={canWrite ? newButton() : undefined}
      />
      {!canWrite && <Notice tone="info">Complete your business profile, and make sure the business isn't paused, to start or change discounts.</Notice>}

      <section className={ui.statGrid} aria-label="Discount figures">
        <StatCard label="Products on sale" icon={TagIcon} value={counts ? number(counts.onSale) : "–"} note={counts ? `of ${number(counts.total)} products` : undefined} />
        <StatCard label="Biggest discount" icon={TrophyIcon} value={deals.data ? (biggest ? `${biggest}%` : "–") : "–"} note="Single product" />
        <StatCard label="On sale, out of stock" icon={BadgePercentIcon} tone="warning"
          value={soldOut.data ? number(soldOut.data.pagination.total) : "–"} note="Shoppers can't buy these" />
      </section>

      <Panel flush>
        <Toolbar>
          <SearchInput label="Search discounts" placeholder="Search products on sale" value={q} onChange={value => { setQ(value); setPage(1); }} />
        </Toolbar>
        <DataTable
          label="Products on sale"
          columns={columns}
          rows={deals.data?.products ?? null}
          rowKey={product => product._id}
          loading={deals.loading}
          error={deals.error}
          onRetry={deals.reload}
          rowTone={product => (product.stock <= 0 ? "danger" : undefined)}
          empty={q
            ? { icon: TagIcon, title: "No discounts match", text: "Try another product name." }
            : { icon: TagIcon, title: "No products on sale", text: "Put a product on sale to show a discount badge in the store.", action: canWrite ? newButton(true) : undefined }}
        />
        {pagination && <Pagination page={pagination.page} totalPages={pagination.totalPages} total={pagination.total} pageSize={PAGE_SIZE} noun="discounts" onChange={setPage} />}
      </Panel>

      {picking && <ProductPicker slug={seller.slug} onClose={() => setPicking(false)} onPick={product => { setPicking(false); setPricing(product); }} />}
      {pricing && <PricingModal product={pricing} onClose={() => setPricing(null)}
        save={prices => sellerApi.updateProduct(seller.slug, pricing._id, prices)}
        onSaved={() => { setPricing(null); refresh(); }} />}
      <ConfirmDialog open={!!ending} busy={busy} onClose={() => setEnding(null)} onConfirm={() => void endDiscount()} title="End this discount?" confirmLabel="End discount"
        message={<><strong>{ending?.name}</strong> will stay at {ending ? money(ending.price) : ""} with no discount. To change the price, edit the product.</>} />
    </div>
  );
}
