/**
 * "Payments to you": each payment GreenFarm sent or is sending, with its reference and the orders in it.
 * Module: pages/seller/earnings. Parent: SellerEarnings. Props: payouts (GET /earnings, the newest first), orderPath (an
 * order's address, or null when the member may not open orders). Display only.
 */
import { Link } from "react-router-dom";
import { HandCoinsIcon } from "lucide-react";
import Badge from "../../../components/admin/Badge";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import Panel from "../../../components/admin/Panel";
import ui from "../../../components/admin/ui.module.css";
import type { SellerPayment } from "../../../frontApisRoute/earnings";
import { date, money, plural } from "../../admin/lib/format";
import pages from "../../admin/pages.module.css";

const signed = (value: number) => (value < 0 ? `−${money(-value)}` : `+${money(value)}`);

export default function Payments({ payouts, orderPath }: { payouts: SellerPayment[]; orderPath: ((id: string) => string) | null }) {
  const columns: Column<SellerPayment>[] = [
    { key: "date", header: "Payment", primary: true, render: (payment) => <div className={ui.cellStack}><span className={ui.cellPrimary}>{date(payment.at, true)}</span><span className={ui.cellSecondary}>{payment.to}</span></div> },
    { key: "amount", header: "Amount", align: "right", render: (payment) => <strong className={ui.num}>{money(payment.amount)}</strong> },
    { key: "status", header: "Status", render: (payment) => payment.status === "paid" ? <Badge tone="success">Paid</Badge> : <Badge tone="info">Being sent</Badge> },
    { key: "reference", header: "Reference", render: (payment) => payment.reference ? <span className={ui.mono}>{payment.reference}</span> : "–" },
    { key: "orders", header: "For", render: (payment) => <details>
      <summary style={{ cursor: "pointer" }}>{plural(payment.orders.length, "order")}{payment.corrections.length > 0 && `, ${plural(payment.corrections.length, "correction")}`}</summary>
      <ul className={ui.cellStack} style={{ marginTop: 6 }}>
        {payment.orders.map((order) => <li key={order._id}>{orderPath ? <Link className={pages.linkCell} to={orderPath(order._id)}>#{order.number}</Link> : <span className={ui.cellPrimary}>#{order.number}</span>} {money(order.receive)}</li>)}
        {payment.corrections.map((entry, index) => <li key={index} className={ui.cellSecondary}>{entry.note}: {signed(entry.amount)}</li>)}
      </ul>
    </details> },
  ];
  return (
    <Panel flush title="Payments to you" description="Each payment, with its reference.">
      <DataTable label="Payments" columns={columns} rows={payouts} rowKey={(payment) => payment._id} empty={{ icon: HandCoinsIcon, title: "No payments yet" }} />
    </Panel>
  );
}
