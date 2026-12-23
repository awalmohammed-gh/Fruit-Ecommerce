/**
 * InventoryHealth: whether GreenFarm's own products need restocking: a calm message when none does, otherwise the
 * lowest ones first with a Restock button (catalog:write). Module: pages/admin/dashboard.
 * Props: operator, threshold (the low-stock limit), version (asks again when it changes), products (the counts below;
 * null while loading), canRestock, onRestocked. API: productsApi.listManaged; restocking is done in StockModal.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRightIcon, LayersIcon, SproutIcon } from "lucide-react";
import { StockBadge } from "../../../components/admin/Badge";
import Panel from "../../../components/admin/Panel";
import { ErrorState } from "../../../components/admin/States";
import Thumb from "../../../components/admin/Thumb";
import { productsApi, type AdminProduct, type ProductStats } from "../../../frontApisRoute/products";
import { useResource } from "../../../hooks/useResource";
import { optionRows } from "../../../utils/sellingOptions";
import StockModal from "../components/StockModal";
import { number } from "../lib/format";
import { stockFilter } from "../lib/stock";
import ui from "../../../components/admin/ui.module.css";
import styles from "./dashboard.module.css";

const SHOWN = 4;
interface Props { operator: string; threshold: number; version: number; products: ProductStats | null; canRestock: boolean; onRestocked: () => void }

export default function InventoryHealth({ operator, threshold, version, products, canRestock, onRestocked }: Props) {
  const low = useResource(`dashboard-restock:${operator}:${threshold}:${version}`,
    () => productsApi.listManaged({ stock: "restock", sort: "stock_asc", limit: SHOWN, lowStockBelow: threshold }), operator);
  const [restocking, setRestocking] = useState<{ product: AdminProduct; optionId: string } | null>(null);
  const rows = low.data ? optionRows(low.data.products, stockFilter("restock", threshold)).slice(0, SHOWN) : null;
  return (
    <Panel icon={LayersIcon} title="Inventory health" description="Stock levels of GreenFarm's products" className={styles.health}>
      {low.error ? <ErrorState message={low.error} onRetry={low.reload} /> : !rows ? <span className={ui.skeletonCell} /> : rows.length === 0 ? (
        <div className={styles.healthy}><span aria-hidden="true"><SproutIcon /></span><h3>Stock levels look healthy!</h3><p>Every product has at least {number(threshold)} units.</p></div>
      ) : (
        <ul className={styles.lowList}>
          {rows.map(({ key, product, option }) => (
            <li key={key}>
              <Thumb src={product.image} size={38} />
              <div><strong>{product.name}</strong><span>{number(option.stock)} left · {option.label}</span></div>
              {canRestock ? <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => setRestocking({ product, optionId: option._id })}>Restock</button>
                : <StockBadge stock={option.stock} threshold={threshold} availability={option.availability} />}
            </li>
          ))}
        </ul>
      )}
      {products && <dl className={styles.healthCounts}>
        <div className={styles.stockCount} data-tone="success"><dt>In stock</dt><dd>{number(products.inStock)}</dd></div>
        <div className={styles.stockCount} data-tone="warning"><dt>Low stock</dt><dd>{number(products.lowStock)}</dd></div>
        <div className={styles.stockCount} data-tone="danger"><dt>Out of stock</dt><dd>{number(products.outOfStock)}</dd></div>
      </dl>}
      <Link to={rows?.length ? "/admin/inventory/low-stock" : "/admin/inventory"} className={styles.wideLink}>{rows?.length ? "View all low stock" : "View all inventory"} <ArrowRightIcon aria-hidden="true" /></Link>
      {restocking && <StockModal {...restocking} threshold={threshold} onClose={() => setRestocking(null)} onSaved={() => { setRestocking(null); low.reload(); onRestocked(); }} />}
    </Panel>
  );
}
