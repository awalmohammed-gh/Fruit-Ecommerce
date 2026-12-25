/**
 * A customer's whole checkout (/my-orders/checkout/:id). Feature: customer orders (Phase 11).
 *
 * One checkout can hold several sellers' products; each seller got its own order, packed, delivered and paid in
 * cash separately. This page shows the checkout's number, date and totals, and one card per seller order with its
 * status, items, what its rider collects and a link to track it (/my-orders/:orderId). "Cancel the rest" cancels
 * every part that can still be cancelled (Order Placed or Confirmed); parts already packed or on the way stay.
 * Placing a checkout from several sellers opens this page. New checkouts are one seller at a time (vendor checkout),
 * so this page now shows receipts placed while the combined checkout was live.
 * Phase 12: the header shows the receipt's overall status (In progress, Completed, Partly completed or Cancelled) and
 * its progress ("1 of 2 delivered"), both worked out by the server from the seller orders.
 *
 * Phase 15: cancelling asks first in a ConfirmDialog, and the checkout data is scoped to the checkout in the address.
 * One checkout for several sellers (since 2026-12-22): placing such a checkout opens this page ("Thank you"). It says
 * how the orders come (checkout.deliveries): the parts one rider brings together are paid once, with one delivery
 * code, so their cards say so instead of "Pay this rider". Pre-ordered goods placed in the same checkout are on a
 * linked receipt, which this page links to.
 *
 * Props: none (the checkout ID comes from the address). State: whether a cancel is running or being confirmed. Hooks: useParams,
 * useResource (the checkout, polled while any part is still on its way), useVisiblePolling.
 * API calls: GET /api/orders/checkouts/:id; POST /api/orders/checkouts/:id/cancel.
 * Loading: the shared Loading screen. Error: a message with Try again (another customer's checkout is "not found").
 * Not reusable: one page. Every amount shown is the server's.
 */
import { useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { ArrowLeftIcon, CalendarClockIcon, CalendarIcon, ChevronRightIcon, CircleCheckIcon, SmartphoneIcon, Store, TruckIcon, UsersIcon } from "lucide-react";
import toast, { errorMessage } from "../components/toast/toast";
import ConfirmDialog from "../components/common/ConfirmDialog";
import Loading from "../components/card/Loading";
import { ordersApi } from "../frontApisRoute/orders";
import { useResource } from "../hooks/useResource";
import { useVisiblePolling } from "../hooks/useVisiblePolling";
import { statusColors } from "../assets/assets";
import { orderStatusLabel } from "../utils/delivery";
import { riderAtDoor } from "../utils/doorPayment";
import { sizedImage, vendorPath } from "../utils/links";
import { receiptSummary, sellerName } from "../utils/sellerGroups";
import { sellerList } from "../utils/oneCheckout";

const money = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });
const CANCELLABLE = ["Order Placed", "Confirmed"];
const units = (order: { items: { quantity: number }[] }) => order.items.reduce((sum, item) => sum + item.quantity, 0);

export default function CheckoutOrder() {
  const { id = "" } = useParams();
  // Scoped to the checkout, so another checkout's orders never show under this address.
  const result = useResource(`checkout:${id}`, () => ordersApi.checkout(id), id || null);
  const checkout = result.data?.checkout ?? null;
  // The other half of the same checkout: the pre-order receipt of an in-stock one, or the reverse.
  const other = checkout?.kind === "preorder" ? result.data?.now ?? null : result.data?.preorder ?? null;
  // Set by the one checkout when it opens this page for the checkout it has just placed.
  const justPlaced = (useLocation().state as { placed?: boolean } | null)?.placed === true;
  const [cancelling, setCancelling] = useState(false);
  // "Cancel" asks first in a ConfirmDialog (Phase 15, instead of the browser's confirm box).
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const active = !!checkout && checkout.orders.some((order) => order.status !== "Delivered" && order.status !== "Cancelled");
  useVisiblePolling(result.reload, 30_000, active);

  if (!checkout && !result.error) return <Loading />;
  if (!checkout) return (
    <div role="alert" className="max-w-lg mx-auto px-6 py-24 text-center">
      <h1 className="text-ui-page text-gray-800 mb-2">We couldn't load this order</h1>
      <p className="text-ui-body text-app-text-light mb-6">{result.error}</p>
      <div className="flex justify-center gap-3">
        <button type="button" onClick={result.reload} className="px-6 py-2.5 bg-app-green text-white text-ui-button font-medium rounded-xl">Try again</button>
        <Link to="/my-orders" className="px-6 py-2.5 border border-app-border text-ui-button font-medium rounded-xl">My orders</Link>
      </div>
    </div>
  );

  const open = checkout.orders.filter((order) => CANCELLABLE.includes(order.status));
  // Receipts loaded before the server sent an overall status have none; the header then just leaves it out.
  const summary = checkout.status ? receiptSummary(checkout) : null;
  const due = checkout.orders.filter((order) => order.status !== "Cancelled" && !order.isPaid).reduce((sum, order) => sum + order.total, 0);
  const whole = open.length === checkout.orders.length;
  const cancelQuestion = whole
    ? "Cancel this whole order?"
    : `Cancel the ${open.length === 1 ? "order that hasn't" : `${open.length} orders that haven't`} been packed yet?`;
  const cancelEffect = whole
    ? "Items go back on the shelf for other shoppers, and nothing is due."
    : "Orders already packed or on their way aren't affected.";
  // Parts that one rider brings together, by order ID: their cards point to the delivery's one payment.
  const together = new Map((checkout.deliveries ?? []).filter((delivery) => delivery.together).flatMap((delivery) => delivery.orders.map((orderId) => [orderId, delivery] as const)));
  const deliveries = checkout.deliveries?.length ?? checkout.orders.length;
  const cancelRest = async () => {
    setCancelling(true);
    try {
      const answer = await ordersApi.cancelCheckout(checkout._id);
      result.update((current) => ({ ...current, checkout: answer.checkout }));
      toast.success(answer.message);
    } catch (failure) {
      toast.error(errorMessage(failure, "Unable to cancel these orders"));
      result.reload();
    } finally {
      setCancelling(false);
      setConfirmingCancel(false);
    }
  };

  return (
    <div className="bg-app-cream">
      <Link to="/my-orders" className="inline-flex items-center gap-2 text-ui-button text-app-text-light hover:text-app-green mb-6"><ArrowLeftIcon className="size-4" aria-hidden="true" />Back to Orders</Link>
      {justPlaced && <div role="status" className="flex gap-3 items-start rounded-2xl border border-green-200 bg-green-50 p-4 sm:p-5 mb-6 text-green-900">
        <CircleCheckIcon className="size-6 shrink-0 text-green-700" aria-hidden="true" />
        <div className="text-ui-body leading-relaxed">
          <p className="font-semibold">Thank you! Your order has been placed.</p>
          <p>{checkout.orders.length > 1 ? `Each of your ${checkout.orders.length} sellers has received its own part and will confirm it. ` : ""}You pay on delivery. We'll let you know how it goes, and you can follow it here.</p>
        </div>
      </div>}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-ui-page text-gray-800">Order #{checkout.number}</h1>
            {summary && <span className={`px-3 py-1 text-ui-caption font-semibold rounded-full ${summary.className}`}>{summary.label}</span>}
          </div>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-ui-body text-app-text-light">
            <span className="inline-flex items-center gap-1.5"><CalendarIcon className="size-4" aria-hidden="true" />{new Date(checkout.createdAt).toLocaleDateString("en-GH", { month: "long", day: "numeric", year: "numeric" })}</span>
            <span className="inline-flex items-center gap-1.5"><Store className="size-4" aria-hidden="true" />{checkout.orders.length} {checkout.orders.length === 1 ? "seller" : "sellers"}</span>
            {summary && <span>{summary.progress}</span>}
          </p>
        </div>
        {open.length > 0 && <button type="button" onClick={() => setConfirmingCancel(true)} disabled={cancelling} className="self-start sm:self-auto px-4 py-2 text-ui-button font-semibold rounded-full border-2 border-red-200 text-red-700 hover:bg-red-50 disabled:opacity-50">
          {cancelling ? "Cancelling…" : open.length === checkout.orders.length ? "Cancel order" : "Cancel the rest"}
        </button>}
      </div>

      {checkout.orders.length > 1 && !checkout.deliveries && <p className="flex gap-2 items-start rounded-xl bg-white border border-app-border/50 p-4 mb-6 text-ui-body text-app-text-light">
        <TruckIcon className="size-5 shrink-0 text-app-green" aria-hidden="true" />
        Each seller packs and sends its own order, so this order arrives in {checkout.orders.length} deliveries. Pay each rider the amount shown for their delivery.
      </p>}
      {checkout.orders.length > 1 && checkout.deliveries && <ul className="space-y-2 mb-6" aria-label="How your order comes">
        {checkout.deliveries.map((delivery) => <li key={delivery.orders.join(":")} className="flex gap-2 items-start rounded-xl bg-white border border-app-border/50 p-4 text-ui-body text-app-text-light">
          {delivery.together ? <UsersIcon className="size-5 shrink-0 text-app-green" aria-hidden="true" /> : <TruckIcon className="size-5 shrink-0 text-app-green" aria-hidden="true" />}
          <span>{delivery.together
            ? <>One rider collects from {sellerList(delivery.sellers)} and brings everything together. Give your delivery code once{delivery.due > 0 ? <> and pay <strong className="text-gray-800">{money(delivery.due)}</strong> for all of it</> : ""}.</>
            : <>{sellerList(delivery.sellers)}'s order comes {deliveries > 1 ? "in its own delivery" : "to your door"}{delivery.due > 0 ? <>: pay <strong className="text-gray-800">{money(delivery.due)}</strong> on delivery</> : ""}.</>}</span>
        </li>)}
      </ul>}
      {other && <Link to={`/my-orders/checkout/${other._id}`} className="flex gap-2 items-center rounded-xl bg-white border border-app-border/50 p-4 mb-6 text-ui-body font-semibold text-app-green hover:text-app-orange">
        <CalendarClockIcon className="size-5 shrink-0" aria-hidden="true" />
        {other.kind === "preorder" ? `Your pre-ordered goods from this checkout are on order #${other.number}` : `Your goods in stock from this checkout are on order #${other.number}`}<ChevronRightIcon className="size-4" aria-hidden="true" />
      </Link>}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <ol className="xl:col-span-2 space-y-4" aria-label="Orders from each seller">
          {checkout.orders.map((order) => (
            <li key={order._id} className="bg-white rounded-2xl p-5 border border-app-border/50">
              <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                <div className="min-w-0">
                  <h2 className="text-ui-card font-semibold text-gray-800 wrap-anywhere">
                    {order.vendorSnapshot ? <Link to={vendorPath(order.vendorSnapshot.slug)} className="hover:text-app-orange-dark">{sellerName(order)}</Link> : sellerName(order)}
                  </h2>
                  <p className="text-ui-caption text-app-text-light mt-0.5">Order #{order.number}</p>
                </div>
                <span className={`px-3 py-1 text-ui-caption font-semibold rounded-full ${statusColors[order.status] || "bg-gray-100 text-gray-700"}`}>{orderStatusLabel(order)}</span>
              </div>
              {riderAtDoor(order) && <Link to={`/my-orders/${order._id}`} className="mb-4 flex items-center gap-2 rounded-xl bg-green-50 border border-app-green px-3 py-2 text-ui-body font-semibold text-green-900 hover:bg-green-100">
                <SmartphoneIcon className="size-4 shrink-0 text-app-green" aria-hidden="true" />Your rider is at your door. Tap here for your delivery code.
              </Link>}
              <div className="flex items-center gap-2 mb-4">
                {order.items.slice(0, 5).map((item) => <img key={`${item.product}:${item.variant ?? ""}`} src={sizedImage(item.image, 128)} alt={item.name} width={56} height={56} loading="lazy" decoding="async" className="size-14 rounded-xl object-cover border border-app-border/50" />)}
                {order.items.length > 5 && <span className="size-14 rounded-xl bg-app-cream border border-app-border/50 flex-center text-ui-caption font-semibold text-app-text-light">+{order.items.length - 5}</span>}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-app-border/50">
                <p className="text-ui-caption text-app-text-light">
                  {units(order)} {units(order) === 1 ? "unit" : "units"} · delivery {order.deliveryFee === 0 ? "free" : money(order.deliveryFee)}
                  {order.status !== "Cancelled" && <> · <strong className="text-gray-800">{order.payment?.state === "checking" ? "Payment being checked" : order.isPaid ? `Paid ${money(order.total)}` : together.has(order._id) ? `${money(order.total)}, paid with the rest of this delivery` : `Pay this rider ${money(order.total)}`}</strong></>}
                </p>
                <Link to={`/my-orders/${order._id}`} className="inline-flex items-center gap-1 text-ui-button font-semibold text-app-green hover:text-app-orange">
                  {order.status === "Cancelled" ? "View order" : "Track this delivery"}<ChevronRightIcon className="size-4" aria-hidden="true" />
                </Link>
              </div>
            </li>
          ))}
        </ol>
        <aside aria-labelledby="checkout-order-summary" className="bg-white rounded-2xl p-5 border border-app-border/50 h-fit">
          <h2 id="checkout-order-summary" className="text-ui-card font-semibold text-gray-800 mb-4">Order summary</h2>
          <dl className="space-y-2 text-ui-body">
            <div className="flex justify-between gap-3"><dt className="text-app-text-light">Subtotal</dt><dd>{money(checkout.subtotal)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-app-text-light">Delivery</dt><dd>{checkout.deliveryFee === 0 ? "Free" : money(checkout.deliveryFee)}</dd></div>
            {checkout.tax > 0 && <div className="flex justify-between gap-3"><dt className="text-app-text-light">Tax</dt><dd>{money(checkout.tax)}</dd></div>}
            <div className="flex justify-between gap-3 pt-3 border-t border-app-border/50 font-semibold"><dt>Total when placed</dt><dd className="text-app-orange-dark">{money(checkout.total)}</dd></div>
            {Math.round(due * 100) !== Math.round(checkout.total * 100) && <div className="flex justify-between gap-3"><dt className="text-app-text-light">Still to pay</dt><dd className="font-semibold">{money(due)}</dd></div>}
          </dl>
          <p className="text-ui-caption text-app-text-light mt-4">You pay on delivery. Cancelled orders aren't charged.</p>
        </aside>
      </div>
      <ConfirmDialog open={confirmingCancel} title={cancelQuestion} message={cancelEffect}
        confirmLabel={whole ? "Cancel order" : "Cancel them"} cancelLabel="Keep order" busyLabel="Cancelling…" busy={cancelling}
        onConfirm={() => { void cancelRest(); }} onClose={() => setConfirmingCancel(false)} />
    </div>
  );
}
