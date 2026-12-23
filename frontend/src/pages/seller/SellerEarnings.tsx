/**
 * Seller earnings (/seller/:slug/earnings). Module: pages/seller. Parent: SellerLayout (SellerGate: earnings:read; also
 * open while suspended, because the money is still the seller's).
 * What the business sold, GreenFarm's percentage and what is left (SaleSplit, and per order in the table). Once GreenFarm
 * has opened payments also what is ready, asking for it (Withdrawal), every payment, and where the money goes. Nothing
 * here sends money: GreenFarm's staff do.
 *
 * State: the payment-details dialog. Hooks: useSellerWorkspace, useResource (scoped to the business).
 * API: GET /api/vendors/:slug/earnings. The server scopes everything to this business and masks the account number.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { BanknoteIcon, ClockIcon, HandCoinsIcon, WalletIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Badge from "../../components/admin/Badge";
import StatCard from "../../components/admin/StatCard";
import { ErrorState, LoadingState, Notice } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import { earningsApi, type MoneyState, type SellerEarnings as Earnings, type SellerPayment } from "../../frontApisRoute/earnings";
import { useResource } from "../../hooks/useResource";
import pages from "../admin/pages.module.css";
import { date, money, plural } from "../admin/lib/format";
import PayoutDetailsDialog from "./PayoutDetailsDialog";
import SaleSplit from "./SaleSplit";
import Withdrawal from "./Withdrawal";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./SellerLayout.module.css";

const STATE: Record<MoneyState, { tone: "warning" | "info" | "success"; label: string }> = {
  waiting: { tone: "warning", label: "On its way to GreenFarm" }, holding: { tone: "info", label: "Waiting days" }, ready: { tone: "success", label: "Ready" },
};
const signed = (value: number) => (value < 0 ? `−${money(-value)}` : `+${money(value)}`);
type Row = Earnings["orders"][number];

export default function SellerEarnings() {
  const { seller, path } = useSellerWorkspace();
  const { data, error, reload } = useResource(`seller-earnings:${seller.slug}`, () => earningsApi.earnings(seller.slug), seller.slug);
  const [editing, setEditing] = useState(false);
  if (!data) return error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState label="Loading your earnings" />;
  const { totals, balance, details, percentage } = data;
  const orderLink = (id: string, number: string) => seller.permissions.includes("orders:read") ? <Link className={pages.linkCell} to={path(`orders/${id}`)}>#{number}</Link> : <span className={ui.cellPrimary}>#{number}</span>;

  const orders: Column<Row>[] = [
    { key: "order", header: "Order", primary: true, render: (order) => <div className={ui.cellStack}>{orderLink(order._id, order.number)}<span className={ui.cellSecondary}>Paid {date(order.at, true)}</span></div> },
    { key: "sales", header: "Total sold", align: "right", render: (order) => <span className={ui.num}>{money(order.sales)}</span> },
    { key: "commission", header: "GreenFarm's cut", align: "right", render: (order) => <span className={ui.num}>{order.commission ? `−${money(order.commission)}` : money(0)}</span> },
    { key: "receive", header: "Your cut", align: "right", render: (order) => <strong className={ui.num}>{money(order.receive)}</strong> },
    ...(data.open ? [{ key: "state", header: "", render: (order: Row) => order.state && <Badge tone={STATE[order.state].tone}>{STATE[order.state].label}</Badge> }] : []),
  ];
  const payments: Column<SellerPayment>[] = [
    { key: "date", header: "Payment", primary: true, render: (payment) => <div className={ui.cellStack}><span className={ui.cellPrimary}>{date(payment.at, true)}</span><span className={ui.cellSecondary}>{payment.to}</span></div> },
    { key: "amount", header: "Amount", align: "right", render: (payment) => <strong className={ui.num}>{money(payment.amount)}</strong> },
    { key: "status", header: "Status", render: (payment) => payment.status === "paid" ? <Badge tone="success">Paid</Badge> : <Badge tone="info">Being sent</Badge> },
    { key: "reference", header: "Reference", render: (payment) => payment.reference ? <span className={ui.mono}>{payment.reference}</span> : "–" },
    { key: "orders", header: "For", render: (payment) => <details>
      <summary style={{ cursor: "pointer" }}>{plural(payment.orders.length, "order")}{payment.corrections.length > 0 && `, ${plural(payment.corrections.length, "correction")}`}</summary>
      <ul className={ui.cellStack} style={{ marginTop: 6 }}>
        {payment.orders.map((order) => <li key={order._id}>{orderLink(order._id, order.number)} {money(order.receive)}</li>)}
        {payment.corrections.map((entry, index) => <li key={index} className={ui.cellSecondary}>{entry.note}: {signed(entry.amount)}</li>)}
      </ul>
    </details> },
  ];

  return (
    <div className={styles.page}>
      <PageHeader title="Earnings" description="What you earn from orders that were delivered and paid." />
      {percentage.startsAt && !percentage.on && <Notice tone="info">From {date(percentage.startsAt)}, GreenFarm keeps a percentage of your prices on new orders. Open any of <Link className={pages.textLink} to={path("products")}>your products</Link> to see what you will receive.</Notice>}
      {balance && <section className={ui.statGrid} aria-label="Your earnings">
        <StatCard label="Ready for you" icon={HandCoinsIcon} value={balance.available < 0 ? signed(balance.available) : money(balance.available)} note={!details ? "Add below where to send it" : balance.payBy ? `GreenFarm sends this by ${date(balance.payBy)}` : "GreenFarm sends this next"} />
        <StatCard label="Coming" icon={ClockIcon} value={money(Math.round((balance.waiting.amount + balance.holding.amount) * 100) / 100)} note={`Ready ${plural(data.holdDays, "day")} after the customer paid`} />
        <StatCard label="You earned" icon={WalletIcon} value={money(totals.earned)} note="Since the beginning, before refunds" />
      </section>}
      {data.withdrawal && <Withdrawal slug={seller.slug} withdrawal={data.withdrawal} details={details} isOwner={data.canChangeDetails} onChanged={reload} />}
      <Panel title="How your sales are shared" description={`${plural(totals.orders, "paid order")} since the beginning, before refunds. ${percentage.on ? "GreenFarm keeps its percentage of your prices." : "GreenFarm keeps no percentage of new orders now."}`}>
        <SaleSplit total={totals.sales} greenfarm={totals.commission} seller={totals.earned} />
      </Panel>
      {balance?.late && details && <Notice>GreenFarm should have sent your money by {date(balance.payBy!)}, {plural(data.paymentDays, "day")} after it was ready. Contact GreenFarm and ask about it.</Notice>}
      {!data.open && <Notice tone="info">GreenFarm doesn't pay sellers through this page yet. You will get a message when it starts.</Notice>}

      {(data.open || details) && <Panel title="Where your money goes" description={data.canChangeDetails ? "Only you, the owner, can change this." : "Only the owner can change this."}
        actions={data.canChangeDetails && <button type="button" className={`${ui.button} ${details ? ui.secondary : ui.primary}`} onClick={() => setEditing(true)}>{details ? "Change" : "Add where to pay you"}</button>}>
        {details ? <dl className={pages.summaryList}>
          <div><dt>{details.method === "bank" ? "Bank" : "Mobile money"}</dt><dd>{details.provider}{details.branch && `, ${details.branch}`}</dd></div>
          <div><dt>Number</dt><dd>{details.number}</dd></div>
          <div><dt>Name</dt><dd>{details.name}</dd></div>
        </dl> : <p className={ui.hint} style={{ margin: 0 }}>GreenFarm can't pay you until you add a mobile money number or bank account.</p>}
      </Panel>}

      <Panel flush title={data.open ? "Orders not paid to you yet" : "Your orders"} description="The delivery fee and tax aren't part of your money, so they aren't counted here.">
        <DataTable label="Orders" columns={orders} rows={data.orders} rowKey={(order) => order._id} empty={{ icon: BanknoteIcon, title: "Nothing here yet", text: "An order appears here once it is delivered and paid." }} />
        {data.corrections.length > 0 && <dl className={pages.totals}>
          {data.corrections.map((entry) => <div key={entry._id}><dt>{entry.note} ({date(entry.createdAt)})</dt><dd>{signed(entry.amount)}</dd></div>)}
        </dl>}
      </Panel>
      {data.open && <Panel flush title="Payments to you" description="Each payment, with its reference.">
        <DataTable label="Payments" columns={payments} rows={data.payouts} rowKey={(payment) => payment._id} empty={{ icon: HandCoinsIcon, title: "No payments yet" }} />
      </Panel>}
      {editing && <PayoutDetailsDialog slug={seller.slug} networks={data.networks} details={details} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />}
    </div>
  );
}
