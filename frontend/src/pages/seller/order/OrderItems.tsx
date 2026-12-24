/**
 * "Order items": what to pack, with the price and what is left of each item in the shop now, and the products total.
 * Module: pages/seller/order. Parent: SellerOrderDetail. Props: order, productPath (a product's address in the
 * workspace, or null when this member can't open products), ownRates (say GreenFarm's percentage on every item, because
 * they differ). On a waiting pre-order each item says whether its goods are here.
 */
import { Link } from "react-router-dom";
import { PackageIcon } from "lucide-react";
import Badge, { StockBadge } from "../../../components/admin/Badge";
import Panel from "../../../components/admin/Panel";
import Thumb from "../../../components/admin/Thumb";
import type { SellerOrderDetail } from "../../../frontApisRoute/vendors";
import { percentText } from "../../../utils/commission";
import { money, number } from "../../admin/lib/format";
import { soldFromStock } from "../../../utils/sellingOptions";
import styles from "./order.module.css";

interface OrderItemsProps { order: SellerOrderDetail; productPath: ((id: string) => string) | null; ownRates: boolean }

export default function OrderItems({ order, productPath, ownRates }: OrderItemsProps) {
  const ready = order.status === "Pre-ordered" ? order.preorder?.ready : undefined;
  return (
    <Panel icon={PackageIcon} className={styles.card} title={`Order items (${number(order.items.length)})`}>
      <ul className={styles.items}>
        {order.items.map((item) => (
          <li key={`${item.product}-${item.variant ?? ""}`}>
            <Thumb src={item.image} size={72} />
            <div className={styles.itemText}>
              {productPath ? <Link to={productPath(item.product)}>{item.name}</Link> : <strong>{item.name}</strong>}
              <p>
                <span className={styles.unit}>{item.unit}</span>
                {ready && <Badge tone={ready.includes(item.variant ?? "") ? "success" : "warning"}>{ready.includes(item.variant ?? "") ? "Here, set aside" : "Still to come"}</Badge>}
                {!ready && item.stock && <StockBadge stock={item.stock.left} threshold={item.stock.lowBelow} availability={item.stock.availability} />}
                {!ready && item.stock === null && <Badge tone="neutral">No longer on sale</Badge>}
              </p>
              {(ownRates || (item.stock && soldFromStock(item.stock) && item.stock.left > 0)) && <small>
                {[!ready && item.stock && soldFromStock(item.stock) && item.stock.left > 0 && `${number(item.stock.left)} left in your shop`, ownRates && `GreenFarm keeps ${percentText(item.commissionRate ?? 0)}`].filter(Boolean).join(" · ")}
              </small>}
            </div>
            <span className={styles.quantity}>Qty: <strong>{number(item.quantity)}</strong></span>
            <span className={styles.itemPrice}><strong>{money(item.price * item.quantity)}</strong><small>{money(item.price)} each</small></span>
          </li>
        ))}
      </ul>
      <dl className={styles.total}><div><dt>Order total</dt><dd>{money(order.subtotal)}</dd></div></dl>
      <p className={styles.small}>Your products only. The customer pays delivery and tax to GreenFarm.</p>
    </Panel>
  );
}
