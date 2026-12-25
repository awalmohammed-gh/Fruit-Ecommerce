/**
 * ProductPicker: the products on sale in the shop, to add to a campaign with a tap. Module: pages/admin/promotions; used by
 * ProductsStep.tsx. It asks the shop's own list (productsApi.list: on sale and in stock only), so only products that may
 * join appear, the biggest discounts first. State: the search words, the category and the page.
 * Props: picks (already chosen), full (no room for more) and onToggle(product).
 */
import { useState } from "react";
import { CheckIcon, PlusIcon, SearchXIcon } from "lucide-react";
import { SearchInput, Select } from "../../../components/admin/Filters";
import Pagination from "../../../components/admin/Pagination";
import { EmptyState, ErrorState } from "../../../components/admin/States";
import { productsApi } from "../../../frontApisRoute/products";
import type { CampaignPick } from "../../../frontApisRoute/promotions";
import { useResource } from "../../../hooks/useResource";
import { useStoreCategories } from "../../../hooks/useStoreCategories";
import { sizedImage } from "../../../utils/links";
import { money } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import { pickOf } from "./campaignForm";
import styles from "./editor.module.css";

const PAGE_SIZE = 8;

export default function ProductPicker({ picks, full, onToggle }: { picks: CampaignPick[]; full: boolean; onToggle: (pick: CampaignPick) => void }) {
  const [query, setQuery] = useState({ q: "", category: "", page: 1 });
  const { categories } = useStoreCategories();
  const { data, loading, error, reload } = useResource(`campaign-picker:${JSON.stringify(query)}`, () => productsApi.list({ ...query, onSale: true, stock: "in", sort: "discount", limit: PAGE_SIZE, view: "card" }));
  const chosen = new Set(picks.map((pick) => pick._id));
  return (
    <section className={styles.picker} aria-label="Products on sale">
      <div className={styles.pickerTop}>
        <SearchInput value={query.q} onChange={(q) => setQuery({ ...query, q, page: 1 })} placeholder="Search products on sale…" label="Search products on sale" />
        <Select label="Category" value={query.category} onChange={(category) => setQuery({ ...query, category, page: 1 })} options={[{ value: "", label: "All categories" }, ...categories.map(({ slug, name }) => ({ value: slug, label: name }))]} />
      </div>
      {error && !data ? <ErrorState message={error} onRetry={reload} />
        : !data ? <ul className={styles.tiles} aria-label="Loading products">{Array.from({ length: PAGE_SIZE }, (_, index) => <li key={index} className={styles.tileLoading} />)}</ul>
        : !data.products.length ? <EmptyState icon={SearchXIcon} title="No product on sale here" text="Only products with a discount of their own, in stock, can join a campaign." />
        : (
          <ul className={`${styles.tiles} ${loading ? ui.refetching : ""}`}>
            {data.products.map((product) => {
              const added = chosen.has(product._id);
              return (
                <li key={product._id}>
                  <button type="button" aria-pressed={added} disabled={!added && full} onClick={() => onToggle(pickOf(product))} aria-label={`${added ? "Remove" : "Add"} ${product.name}`}>
                    <span className={styles.tilePhoto}><img src={sizedImage(product.image, 320)} alt="" loading="lazy" decoding="async" /><em>-{product.discount}%</em></span>
                    <b>{product.name}</b>
                    <small>{product.seller?.name ?? "GreenFarm"}</small>
                    <span className={styles.tilePrice}>{money(product.price)} <s>{money(product.originalPrice)}</s></span>
                    <span className={styles.tileMark} aria-hidden="true">{added ? <CheckIcon /> : <PlusIcon />}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      {data && data.pagination.totalPages > 1 && <Pagination page={data.pagination.page} totalPages={data.pagination.totalPages} total={data.pagination.total} pageSize={PAGE_SIZE} noun="products on sale" onChange={(page) => setQuery({ ...query, page })} />}
    </section>
  );
}
