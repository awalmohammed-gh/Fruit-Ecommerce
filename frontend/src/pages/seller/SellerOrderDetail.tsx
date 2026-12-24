/**
 * Seller order page, at /seller/:slug/orders/:orderId: one order from placed to paid out. At the top the facts (payment,
 * delivery, items, area) and the progress with what to do next; then the items, the delivery and the timeline, beside
 * the money, the customer and the payout. "Print order" prints a packing sheet.
 *
 * Module: pages/seller. Parent: SellerLayout (SellerGate: orders:read; also open while suspended, read-only).
 * Children: the cards in pages/seller/order/, SellerOrderActions.
 * Hooks: useSellerWorkspace, useParams, useResource. API: GET /api/vendors/:slug/history/:orderId.
 * States: loading, not found (another business's order or a bad ID), error with retry.
 *
 * Security and privacy: GreenFarm riders deliver, so the server sends no customer phone, email, street address or
 * delivery code, and of the rider the first name, with a phone number only while the rider has the order. It decides
 * canUpdate (no rider yet) and checks every action again.
 */
import { Link, useParams } from "react-router-dom";
import { ArrowLeftIcon, BanknoteIcon, CheckIcon, MapPinIcon, PackageIcon, PrinterIcon, ShoppingBagIcon, TruckIcon, type LucideIcon } from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import { useResource } from "../../hooks/useResource";
import { sellerLive, useLiveChanges } from "../../hooks/useLiveChanges";
import { sellerApi } from "../../frontApisRoute/vendors";
import { date, plural } from "../admin/lib/format";
import CustomerCard from "./order/CustomerCard";
import DeliveryCard from "./order/DeliveryCard";
import { EarningsCard, PayoutCard } from "./order/MoneyCards";
import OrderItems from "./order/OrderItems";
import OrderProgress from "./order/OrderProgress";
import PackingSlip from "./order/PackingSlip";
import TimelineCard from "./order/TimelineCard";
import SellerOrderActions from "./SellerOrderActions";
import { sameRate } from "./lib/orderPage";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./order/order.module.css";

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
  const selling = seller.status === "approved";
  const canUpdate = selling && seller.permissions.includes("orders:write") && order.canUpdate;
  // The server sends the money only to members who may see it. A cancelled order earned nothing.
  const showsMoney = !!order.earnings && order.status !== "Cancelled";
  const facts: { icon: LucideIcon; label: string; value: string; done?: boolean }[] = [
    { icon: order.isPaid ? CheckIcon : BanknoteIcon, label: "Payment", value: order.isPaid ? "Paid" : order.status === "Cancelled" ? "Nothing was paid" : "Pays on delivery", done: order.isPaid },
    { icon: TruckIcon, label: "Delivery", value: order.fulfilment === "pickup" ? "Customer's own rider" : "GreenFarm Delivery" },
    { icon: PackageIcon, label: "Items", value: plural(order.items.length, "product") },
    ...(order.fulfilment === "pickup" ? [] : [{ icon: MapPinIcon, label: "Delivery area", value: order.deliveryArea ?? "Not given" }]),
  ];

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <span className={styles.headerIcon} aria-hidden="true"><ShoppingBagIcon /></span>
        <div><h1>Order #{order.number}</h1><p>Placed on {date(order.createdAt, true)}</p></div>
        <div className={styles.headerActions}>
          <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => window.print()}><PrinterIcon aria-hidden="true" /> Print order</button>
          {back}
        </div>
      </header>
      <dl className={styles.facts}>
        {facts.map(({ icon: Icon, label, value, done }) => <div key={label} data-done={done || undefined}><Icon aria-hidden="true" /><dt>{label}:</dt><dd>{value}</dd></div>)}
      </dl>
      <OrderProgress order={order} preorders={path("preorders")} actions={canUpdate ? <SellerOrderActions slug={seller.slug} order={order} onChanged={result.reload} /> : null} />
      <div className={styles.columns}>
        <div>
          <OrderItems order={order} ownRates={showsMoney && sameRate(order.items) === null} productPath={selling && seller.permissions.includes("catalog:read") ? (id) => path(`products/${id}`) : null} />
          {order.status !== "Cancelled" && <DeliveryCard order={order} />}
          <TimelineCard key={order._id} order={order} />
        </div>
        <div>
          {showsMoney && <EarningsCard order={order} />}
          <CustomerCard order={order} />
          {showsMoney && order.payout && <PayoutCard order={order} earningsPath={path("earnings")} />}
        </div>
      </div>
      <PackingSlip order={order} shop={seller.name} />
    </div>
  );
}
