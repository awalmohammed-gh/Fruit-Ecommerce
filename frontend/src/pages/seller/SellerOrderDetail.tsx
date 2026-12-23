/**
 * Seller order page (Phase 9), at /seller/:slug/orders/:orderId: one order's items, product total, progress from
 * placed to delivered, status timeline, and who and where it is for (the customer's first name and delivery area
 * only), how the sale is shared between the seller and GreenFarm (SaleSplit), with the fulfilment actions the
 * member's role allows.
 *
 * Module: pages/seller. Parent: SellerLayout (SellerGate: orders:read; also open while suspended, read-only).
 * Children: PageHeader, Panel, DataTable, Thumb, OrderStatusBadge, Badge, Notice, SellerOrderActions.
 * Hooks: useSellerWorkspace, useParams, useResource. API: GET /api/vendors/:slug/history/:orderId.
 * States: loading, not found (another business's order or a bad ID), error with retry.
 *
 * Security and privacy: GreenFarm riders deliver, so the server sends no phone, email, street address, delivery code
 * or rider details. It decides canUpdate (no rider yet) and checks every action again.
 */
import { Link, useParams } from "react-router-dom";
import { ArrowLeftIcon, ShoppingBagIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Thumb from "../../components/admin/Thumb";
import Badge, { OrderStatusBadge } from "../../components/admin/Badge";
import { EmptyState, ErrorState, LoadingState, Notice } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import { useResource } from "../../hooks/useResource";
import { sellerLive, useLiveChanges } from "../../hooks/useLiveChanges";
import { sellerApi, type SellerOrderItem } from "../../frontApisRoute/vendors";
import { expectedText } from "../../utils/preorders";
import { percentText } from "../../utils/commission";
import pages from "../admin/pages.module.css";
import { date, money, number } from "../admin/lib/format";
import SaleSplit from "./SaleSplit";
import SellerOrderActions from "./SellerOrderActions";
import { progressSteps, sellerStatusLabel } from "./lib/orders";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./SellerLayout.module.css";

/** ready: for an order waiting on pre-order, the options whose goods are here. */
const itemColumns = (ready?: string[], showsRate = false): Column<SellerOrderItem>[] => [
  { key: "item", header: "Item", primary: true, render: item => <div className={ui.productCell}><Thumb src={item.image} /><div className={ui.cellStack}><span className={ui.cellPrimary}>{item.name}</span><span className={ui.cellSecondary}>{item.unit}{ready && (ready.includes(item.variant ?? "") ? " · here, set aside" : " · still to come")}{showsRate && ` · GreenFarm keeps ${percentText(item.commissionRate ?? 0)}`}</span></div></div> },
  { key: "quantity", header: "Quantity", align: "right", render: item => <span className={ui.num}>{number(item.quantity)}</span> },
  { key: "price", header: "Price", align: "right", render: item => <span className={ui.num}>{money(item.price)}</span> },
  { key: "total", header: "Total", align: "right", render: item => <strong className={ui.num}>{money(item.price * item.quantity)}</strong> },
];

/** " (8%)" when every item has the same percentage; nothing when they differ: then each item says its own. */
const oneRate = (items: SellerOrderItem[]) => {
  const rates = new Set(items.map(item => item.commissionRate ?? 0));
  return rates.size === 1 ? ` (${percentText([...rates][0]!)})` : "";
};

export default function SellerOrderDetail() {
  const { seller, path } = useSellerWorkspace();
  const { orderId = "" } = useParams();
  // Scoped to this business and order: the actions below always act on the order that is shown.
  const result = useResource(`seller-order:${seller.slug}:${orderId}`, () => sellerApi.order(seller.slug, orderId), `${seller.slug}:${orderId}`);
  // A change made by GreenFarm, a rider or a teammate shows within seconds.
  useLiveChanges(sellerLive(seller.slug), "orders", result.reload);
  const order = result.data?.order;
  const back = <Link to={path("orders")} className={`${ui.button} ${ui.secondary}`}><ArrowLeftIcon aria-hidden="true" /> All orders</Link>;

  if (!order) {
    if (result.errorStatus === 404 || result.errorStatus === 400)
      return <EmptyState icon={ShoppingBagIcon} title="Order not found" text="It may belong to another business, or the address is wrong." action={back} />;
    if (result.error) return <ErrorState message={result.error} onRetry={result.reload} />;
    return <LoadingState label="Loading order" />;
  }
  const canUpdate = seller.status === "approved" && seller.permissions.includes("orders:write") && order.canUpdate;
  const waiting = order.status === "Pre-ordered" && !!order.preorder;
  const moved = waiting && (order.preorder!.agreedFrom !== order.preorder!.expectedFrom || (order.preorder!.agreedTo ?? null) !== (order.preorder!.expectedTo ?? null));
  // The server sends the split only to members who may see earnings. A cancelled order earned nothing.
  const showsSplit = !!order.earnings && order.status !== "Cancelled";
  const steps = progressSteps(order.status, order.fulfilment, order.timeline.map(entry => entry.status));

  return (
    <div className={styles.page}>
      <PageHeader title={`Order #${order.number}`} description={`Placed ${date(order.createdAt, true)}`} actions={back} />
      {order.status === "Order Placed" && canUpdate && <Notice tone="info">Confirm this order once you can fulfil it, then mark it packed when it's ready for the rider.</Notice>}
      {order.riderAssigned && order.status !== "Delivered" && <Notice tone="info">A GreenFarm rider has this order now, so it can't be changed here. Contact GreenFarm if something is wrong.</Notice>}
      {waiting && <Notice tone="info">This is a pre-order, expected {expectedText(order.preorder!)}.{moved && ` The customer first agreed to ${expectedText({ expectedFrom: order.preorder!.agreedFrom, expectedTo: order.preorder!.agreedTo })}.`} It is confirmed for you once you record its goods on the <Link to={path("preorders")} className={pages.textLink}>Pre-orders page</Link>.</Notice>}
      {order.status === "Cancelled" && <Notice tone="warning">This order was cancelled{order.cancelReason ? ` (${order.cancelReason.replace(/\.$/, "")}).` : "."}{!order.preorder || order.preorder.readyAt ? " Its items went back into stock." : ""}</Notice>}

      <Panel title="Progress" description={order.fulfilment === "pickup" ? "The customer's own rider collects this order." : "A GreenFarm rider collects and delivers this order."}
        actions={<OrderStatusBadge status={order.status} label={sellerStatusLabel(order.status)} />}>
        <ol className={styles.progress} aria-label="Order progress">
          {steps.map(step => (
            <li key={step.label} className={styles[step.state]} aria-current={step.state === "current" ? "step" : undefined}>
              <span className={styles.progressDot} aria-hidden="true" />{step.label}
            </li>
          ))}
        </ol>
        {canUpdate && <div style={{ marginTop: 16 }}><SellerOrderActions slug={seller.slug} order={order} onChanged={result.reload} /></div>}
      </Panel>

      <div className={pages.mainGrid}>
        <Panel flush title="Items" description="Only the items from your business in this order.">
          <DataTable label="Order items" columns={itemColumns(waiting ? order.preorder!.ready : undefined, showsSplit && !oneRate(order.items))} rows={order.items} rowKey={item => `${item.product}-${item.variant ?? ""}`}
            empty={{ title: "No items" }} />
          <dl className={pages.summaryList} style={{ padding: "12px 20px" }}>
            <div><dt>Products total</dt><dd><strong>{money(order.subtotal)}</strong></dd></div>
            <div><dt>Payment</dt><dd>{order.isPaid ? <Badge tone="success">Paid</Badge> : <Badge tone="neutral">Pays on delivery</Badge>}</dd></div>
          </dl>
        </Panel>
        <div className={pages.stack16}>
          {showsSplit && <Panel title="How this sale is shared" description={order.isPaid ? "Delivery and tax are not part of it." : "Yours once the customer has paid. Delivery and tax are not part of it."}>
            <SaleSplit total={order.subtotal} greenfarm={order.earnings!.commission} rate={oneRate(order.items)} refunded={-order.earnings!.refunds} seller={order.earnings!.receive} />
          </Panel>}
          <Panel title="Customer" description="GreenFarm handles delivery, so only what you need is shown.">
            <dl className={pages.summaryList}>
              <div><dt>Name</dt><dd>{order.customer.firstName || "Customer"}</dd></div>
              <div><dt>{order.fulfilment === "pickup" ? "Collection" : "Delivery area"}</dt>
                <dd>{order.fulfilment === "pickup" ? "Customer's own rider" : order.deliveryArea ?? "Not given"}</dd></div>
            </dl>
          </Panel>
          <Panel title="Timeline">
            <ol className={pages.timeline}>
              {[...order.timeline].reverse().map((entry, index) => (
                <li key={`${entry.at}-${index}`}><span className={ui.cellPrimary}>{entry.status}</span><span className={ui.cellSecondary}>{date(entry.at, true)}</span></li>
              ))}
            </ol>
          </Panel>
        </div>
      </div>
    </div>
  );
}
