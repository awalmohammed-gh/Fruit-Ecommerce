/**
 * AdminLowStock (/admin/inventory/low-stock): the restocking list: a ticket for every size that is sold out or running
 * low, emptiest first, with how many are missing and buttons to add a delivery. Module: pages/admin.
 * A ticket leaves the list once its size has enough again. The list, live updates and export come from
 * catalogue/useStockList.ts, shared with Stock Management. View-only staff see the tickets without the boxes.
 */
import { Link } from "react-router-dom";
import { FolderTreeIcon, PackageCheckIcon, RotateCcwIcon, SearchXIcon, TriangleAlertIcon } from "lucide-react";
import Pagination from "../../components/admin/Pagination";
import Thumb from "../../components/admin/Thumb";
import { SearchInput } from "../../components/admin/Filters";
import CatalogueHeader from "./catalogue/CatalogueHeader";
import ListStates from "./catalogue/ListStates";
import StockButtons from "./catalogue/StockButtons";
import StockEditor from "./catalogue/StockEditor";
import { useStockList } from "./catalogue/useStockList";
import { toLimit } from "./lib/catalogue";
import { money, number, plural } from "./lib/format";
import { stockState } from "./lib/stock";
import { Pick } from "./orders/OrderFilters";
import shared from "./catalogue/catalogue.module.css";
import styles from "./catalogue/stock.module.css";

export default function AdminLowStock() {
  const list = useStockList("restock");
  const { stats, limit, stock, q, category, set, pagination, products, categories, canWrite } = list;
  const rows = list.rows && [...list.rows].sort((a, b) => a.option.stock - b.option.stock);
  const views = [
    { value: "restock", label: "All to restock", count: stats && stats.optionsLow + stats.optionsOut },
    { value: "out", label: "Sold out", count: stats?.optionsOut },
    { value: "low", label: "Running low", count: stats?.optionsLow },
  ];
  return (
    <>
      <CatalogueHeader icon={TriangleAlertIcon} title="Low Stock" count={stats ? `${plural(stats.needsRestock, "product")} to restock` : undefined}
        text={`Every size with fewer than ${number(limit)} left, the emptiest first. Add what came in and it leaves this list.`}>
        <StockButtons limit={limit} exporting={list.exporting} none={!pagination?.total} onExport={list.exportCsv} />
      </CatalogueHeader>

      <div className={styles.board}>
        <div className={styles.views} role="group" aria-label="Show">
          {views.map(({ value, label, count }) => <button key={value} type="button" data-view={value} aria-pressed={stock === value} onClick={() => set("stock", value === "restock" ? "" : value)}>{label} <strong>{typeof count === "number" ? number(count) : "–"}</strong></button>)}
        </div>
        <SearchInput label="Search products" placeholder="Search products" value={q} onChange={(value) => set("q", value)} />
        <Pick icon={FolderTreeIcon} name="Category" plain value={category} options={[{ value: "", label: "All categories" }, ...categories.options]} onChange={(value) => set("category", value)} />
        {!!(q || category) && <button type="button" className={shared.clear} onClick={() => list.clear("q", "category")}><RotateCcwIcon aria-hidden="true" /> Clear filters</button>}
      </div>

      <ListStates rows={rows} error={products.error} onRetry={products.reload} shape="card" empty={q || category
        ? { icon: SearchXIcon, title: "Nothing to restock here", text: "Try another word or category, or clear the filters." }
        : { icon: PackageCheckIcon, title: "The shelves are full", text: `Every size has at least ${number(limit)} left.` }}>
        <ul className={styles.tickets} aria-label="Sizes to restock" aria-busy={products.loading}>
          {rows?.map(({ key, product, option }) => {
            const out = stockState(option.stock, limit) === "out";
            return (
              <li key={key} className={styles.ticket} data-state={out ? "out" : "low"}>
                <div className={styles.ticketTop}>
                  <Thumb src={product.image} size={56} />
                  <div className={shared.productName}>
                    {canWrite ? <Link to={`/admin/products/${product._id}/edit`}>{product.name}</Link> : <b>{product.name}</b>}
                    <span>{option.label} · {money(option.price)}</span>
                    <small>{categories.nameOf(product.category)}</small>
                  </div>
                </div>
                <p className={styles.left}><strong>{number(option.stock)}</strong> <span>{out ? "Sold out" : "left"}<small>{number(toLimit(option.stock, limit))} more to reach {number(limit)}</small></span></p>
                {canWrite && <StockEditor key={option.stock} product={product} option={option} amounts={[10, 50]} onSaved={list.saved} onStale={products.reload} />}
              </li>
            );
          })}
        </ul>
      </ListStates>
      {pagination && pagination.totalPages > 1 && <div className={styles.pager}><Pagination page={pagination.page} totalPages={pagination.totalPages} total={pagination.total} pageSize={list.pageSize} noun="products" onChange={(next) => set("page", String(next))} /></div>}
    </>
  );
}
