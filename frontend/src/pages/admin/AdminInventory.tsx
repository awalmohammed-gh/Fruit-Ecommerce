/**
 * AdminInventory (/admin/inventory, "Stock Management"): how much of every size GreenFarm has, and where to change it.
 * Module: pages/admin. At the top, what the shelves hold and are worth, and how many sizes are well stocked, low or sold
 * out. Below, each product with its sizes: a bar that marks the low-stock limit, the value, and the number to change.
 * The list, filters, live updates and export come from catalogue/useStockList.ts, which Low Stock uses too.
 * Counts are of selling options, like the rows; pages count products. View-only staff see no boxes to change.
 */
import { Link } from "react-router-dom";
import { ArrowDownUpIcon, BoxesIcon, FolderTreeIcon, RotateCcwIcon } from "lucide-react";
import Panel from "../../components/admin/Panel";
import Pagination from "../../components/admin/Pagination";
import Thumb from "../../components/admin/Thumb";
import { SearchInput, Tabs } from "../../components/admin/Filters";
import type { ProductStats, StockFilter } from "../../frontApisRoute/products";
import { soldFromStock } from "../../utils/sellingOptions";
import CatalogueHeader from "./catalogue/CatalogueHeader";
import ListStates from "./catalogue/ListStates";
import StockButtons from "./catalogue/StockButtons";
import StockEditor from "./catalogue/StockEditor";
import StockMeter from "./catalogue/StockMeter";
import { useStockList } from "./catalogue/useStockList";
import { groupRows } from "./lib/catalogue";
import { money, number, plural } from "./lib/format";
import { Pick } from "./orders/OrderFilters";
import shared from "./catalogue/catalogue.module.css";
import styles from "./catalogue/stock.module.css";

const SORTS = [{ value: "", label: "Lowest stock first" }, { value: "updated", label: "Changed last" }, { value: "name", label: "Name A to Z" }];

/** The shelves in one look: units, their value, and a bar of all sizes by how well they are stocked. */
function Shelves({ stats, limit }: { stats: ProductStats | null; limit: number }) {
  const well = stats ? stats.optionsTotal - stats.optionsLow - stats.optionsOut : 0;
  const parts = [
    { state: "in", label: "Well stocked", text: `${number(limit)} or more left`, count: well },
    { state: "low", label: "Running low", text: `Fewer than ${number(limit)} left`, count: stats?.optionsLow ?? 0 },
    { state: "out", label: "Sold out", text: "Nobody can order them", count: stats?.optionsOut ?? 0 },
  ];
  return (
    <section className={styles.shelves} aria-label="What is in stock">
      <dl className={styles.totals}>
        <div><dt>On the shelves</dt><dd>{stats ? plural(stats.stockUnits, "unit") : "–"}</dd></div>
        <div><dt>Worth, at today's prices</dt><dd>{stats ? money(stats.inventoryValue) : "–"}</dd></div>
      </dl>
      <div className={styles.split}>
        <div className={styles.bar} aria-hidden="true">{parts.filter(({ count }) => count > 0).map(({ state, count }) => <i key={state} data-state={state} style={{ flexGrow: count }} />)}</div>
        <ul>{parts.map(({ state, label, text, count }) => <li key={state} data-state={state}><strong>{stats ? number(count) : "–"}</strong><span>{label}<small>{text}</small></span></li>)}</ul>
      </div>
    </section>
  );
}

export default function AdminInventory() {
  const list = useStockList("");
  const { stats, limit, stock, q, category, sort, set, pagination, products, categories, canWrite } = list;
  const tabs: { value: StockFilter | ""; label: string; count?: number }[] = [
    { value: "", label: "Everything" },
    ...(stats ? [{ value: "in" as const, label: "In stock", count: stats.optionsTotal - stats.optionsOut }, { value: "low" as const, label: "Running low", count: stats.optionsLow }, { value: "out" as const, label: "Sold out", count: stats.optionsOut }] : []),
  ];
  return (
    <>
      <CatalogueHeader icon={BoxesIcon} title="Stock Management" text="Count what is on the shelves. Every size of a product has its own stock.">
        <StockButtons limit={limit} exporting={list.exporting} none={!pagination?.total} onExport={list.exportCsv} />
      </CatalogueHeader>
      <Shelves stats={stats} limit={limit} />
      <Panel flush>
        <Tabs label="Stock" value={stock} tabs={tabs} onChange={(value) => set("stock", value)} />
        <div className={shared.filters}>
          <SearchInput label="Search products" placeholder="Search products" value={q} onChange={(value) => set("q", value)} />
          <Pick icon={FolderTreeIcon} name="Category" plain value={category} options={[{ value: "", label: "All categories" }, ...categories.options]} onChange={(value) => set("category", value)} />
          <Pick icon={ArrowDownUpIcon} name="Sort" plain value={sort} options={SORTS} onChange={(value) => set("sort", value)} />
          {!!(q || category) && <button type="button" className={shared.clear} onClick={() => list.clear("q", "category")}><RotateCcwIcon aria-hidden="true" /> Clear filters</button>}
        </div>
        <ListStates rows={list.rows} error={products.error} onRetry={products.reload} empty={{ icon: BoxesIcon, title: "No products here", text: "Try another word, category or stock filter." }}>
          <ul className={shared.rows} aria-label="Stock of every product" aria-busy={products.loading}>
            {groupRows(list.rows ?? []).map(({ product, rows }) => (
              <li key={product._id} className={styles.group}>
                <Thumb src={product.image} size={56} />
                <div className={shared.productName}>
                  {canWrite ? <Link to={`/admin/products/${product._id}/edit`}>{product.name}</Link> : <b>{product.name}</b>}
                  <span>{categories.nameOf(product.category)}</span>
                </div>
                <ul className={styles.sizes} aria-label={`Sizes of ${product.name}`}>
                  {rows.map(({ key, option }) => (
                    <li key={key}>
                      <div className={styles.size}><b>{option.label}</b><small>{money(option.price)}{option.sku && ` · ${option.sku}`}</small></div>
                      <StockMeter option={option} limit={limit} />
                      <div className={styles.worth}><small>Worth</small>{money(option.price * option.stock)}</div>
                      {!soldFromStock(option) ? (option.availability === "pre-order" ? <Link to="/admin/preorders?view=own" className={styles.elsewhere}>Open pre-orders</Link> : <span />)
                        : canWrite ? <StockEditor key={option.stock} product={product} option={option} amounts={[10]} onSaved={list.saved} onStale={products.reload} /> : <span />}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </ListStates>
        {pagination && <Pagination page={pagination.page} totalPages={pagination.totalPages} total={pagination.total} pageSize={list.pageSize} noun="products" onChange={(next) => set("page", String(next))} />}
      </Panel>
    </>
  );
}
