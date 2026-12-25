/**
 * PaymentWindow: everything known about one payment, and the way to the order, boost or advert it came from.
 * Module: admin, revenue. Props: payment (null: closed), onClose. The link shows only to staff who may open that page.
 */
import { Link } from "react-router-dom";
import { ArrowRightIcon } from "lucide-react";
import Modal from "../../../components/admin/Modal";
import ui from "../../../components/admin/ui.module.css";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { adminCan } from "../../../frontApisRoute/auth";
import type { IncomePayment } from "../../../frontApisRoute/finance";
import { date, money } from "../lib/format";
import { SOURCE_INFO } from "../lib/incomeSources";
import { SETTLEMENT_TEXT, STATUS_TEXT } from "../lib/revenuePage";
import styles from "./revenue.module.css";

export default function PaymentWindow({ payment, onClose }: { payment: IncomePayment | null; onClose: () => void }) {
  const { admin } = useAdminAuth();
  if (!payment) return <Modal open={false} onClose={onClose} title="Transaction" />;
  const { source, order, settlement } = payment, info = SOURCE_INFO[source];
  const link = order ? adminCan(admin, "orders:read", "orders:write") && { to: `/admin/orders?q=${encodeURIComponent(order)}`, label: "Open the order" }
    : source === "brand-adverts" ? { to: "/admin/finance/brand-payments", label: "Open brand payments" }
    : adminCan(admin, "marketplace:manage") && { to: "/admin/marketplace/boosts", label: "Open Boosts" };
  return (
    <Modal open onClose={onClose} title={`Transaction #${payment.reference}`} description={payment.detail}
      footer={<><button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose}>Close</button>
        {link && <Link to={link.to} className={`${ui.button} ${ui.primary}`}>{link.label} <ArrowRightIcon aria-hidden="true" /></Link>}</>}>
      <dl className={styles.payment}>
        <div><dt>GreenFarm's income</dt><dd><strong>{money(payment.amount)}</strong></dd></div>
        <div><dt>Source</dt><dd>{info.name}</dd></div>
        <div><dt>{source === "brand-adverts" ? "Brand" : "Seller"}</dt><dd>{payment.from}</dd></div>
        <div><dt>Paid on</dt><dd>{date(payment.at, source !== "brand-adverts")}</dd></div>
        <div><dt>Paid with</dt><dd>{payment.paidBy ?? "Not recorded"}</dd></div>
        <div><dt>Status</dt><dd>{STATUS_TEXT[payment.status]}{payment.refunded > 0 && <span>{money(payment.refunded)} given back to the customer</span>}</dd></div>
        <div><dt>Settlement</dt><dd>{SETTLEMENT_TEXT[settlement].label}<span>{SETTLEMENT_TEXT[settlement].means}</span></dd></div>
      </dl>
    </Modal>
  );
}
