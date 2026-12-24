/**
 * "Customer": who the order is for and the area it goes to. Module: pages/seller/order. Parent: SellerOrderDetail.
 * Props: order. Privacy: GreenFarm's riders deliver, so the server sends only the first name and the area, never a phone
 * number or an address. To reach the customer, the seller calls or writes to GreenFarm (useSellerSupport).
 */
import { MailIcon, PhoneIcon, UserRoundIcon } from "lucide-react";
import Panel from "../../../components/admin/Panel";
import ui from "../../../components/admin/ui.module.css";
import type { SellerOrderDetail } from "../../../frontApisRoute/vendors";
import { useSellerSupport } from "../../../hooks/useSellerSupport";
import styles from "./order.module.css";

export default function CustomerCard({ order }: { order: SellerOrderDetail }) {
  const { phone, phoneHref, email } = useSellerSupport();
  return (
    <Panel icon={UserRoundIcon} className={styles.card} title="Customer">
      <dl className={styles.facts2}>
        <div><dt>Name</dt><dd>{order.customer.firstName || "Customer"}</dd></div>
        <div><dt>{order.fulfilment === "pickup" ? "Collection" : "Delivery area"}</dt><dd>{order.fulfilment === "pickup" ? "Customer's own rider" : order.deliveryArea ?? "Not given"}</dd></div>
      </dl>
      <p className={styles.small}>GreenFarm speaks to the customer for you. Something to ask or tell them?</p>
      <div className={styles.contact}>
        <a href={phoneHref} className={`${ui.button} ${ui.secondary}`} aria-label={`Call GreenFarm, ${phone}`}><PhoneIcon aria-hidden="true" /> Call GreenFarm</a>
        <a href={`mailto:${email}?subject=${encodeURIComponent(`Order #${order.number}`)}`} className={`${ui.button} ${ui.secondary}`} aria-label={`Email GreenFarm about order ${order.number}`}><MailIcon aria-hidden="true" /> Email</a>
      </div>
    </Panel>
  );
}
