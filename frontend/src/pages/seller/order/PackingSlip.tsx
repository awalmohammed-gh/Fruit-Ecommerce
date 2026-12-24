/**
 * What "Print order" prints: a sheet to pack from and put in the parcel, with a box to tick for every item. It is hidden
 * on the screen, and when printing it is the only thing on the paper (order.module.css). Module: pages/seller/order.
 * Parent: SellerOrderDetail. Props: order, shop. The seller's earnings are left out on purpose: the customer may read it.
 */
import type { SellerOrderDetail } from "../../../frontApisRoute/vendors";
import { useSellerSupport } from "../../../hooks/useSellerSupport";
import { date, money, number } from "../../admin/lib/format";
import styles from "./order.module.css";

export default function PackingSlip({ order, shop }: { order: SellerOrderDetail; shop: string }) {
  const { phone, email } = useSellerSupport();
  const facts = [["Placed", date(order.createdAt, true)], ["Customer", order.customer.firstName || "Customer"],
    order.fulfilment === "pickup" ? ["Collected by", "Customer's own rider"] : ["Delivery area", order.deliveryArea ?? "Not given"], ["Payment", order.isPaid ? "Paid" : "Pays on delivery"]];
  return (
    <section className={styles.slip} aria-hidden="true">
      <header><div><b>{shop}</b><span>Sold on GreenFarm</span></div><div><b>Order #{order.number}</b><span>{order.status}</span></div></header>
      <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <table>
        <thead><tr><th>Packed</th><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead>
        <tbody>{order.items.map((item) => <tr key={`${item.product}-${item.variant ?? ""}`}><td><i /></td><td><b>{item.name}</b><span>{item.unit}</span></td><td>{number(item.quantity)}</td><td>{money(item.price)}</td><td>{money(item.price * item.quantity)}</td></tr>)}</tbody>
        <tfoot><tr><td colSpan={4}>Products total</td><td>{money(order.subtotal)}</td></tr></tfoot>
      </table>
      <p>Delivery and tax are on the customer's own receipt. Questions? GreenFarm: {phone}, {email}</p>
    </section>
  );
}
