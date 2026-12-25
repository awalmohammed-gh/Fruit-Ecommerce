/**
 * One of the customer's orders (/my-orders/:id): status timeline, delivery code, live map, rider choice, items and
 * totals, with Cancel while it can still be cancelled. Polls while the order is on its way.
 * Phase 11: an order from an independent seller (or one of several in a checkout) says which seller it is from and
 * links to the whole checkout (/my-orders/checkout/:id) when other sellers' orders came with it. Only GreenFarm's own
 * orders offer "send your own rider" (RiderChoice).
 * Vendor checkout: this page is also the order confirmation. Opened straight after placing (router state
 * { placed: true }), it starts with a thank-you naming the seller, the amount to pay and what happens next.
 * Payment reads "Paid", "Checking" (mobile money GreenFarm hasn't confirmed), "Pay on arrival" or, for a cancelled order,
 * "No payment due", with a link to the receipt (/my-orders/:id/receipt) once there is one. Dates use Ghana's format.
 * Pre-orders: while the goods haven't come, PreorderStatus shows when they are expected and every change of date, and the
 * customer can cancel. Once they have, it is an ordinary order.
 * Props: none. Hooks: useParams, useLocation, useResource (the order, and its checkout when it has one), useVisiblePolling.
 * API calls: GET /api/orders/:id, GET /api/orders/checkouts/:id, POST /api/orders/:id/cancel and the rider choice calls.
 * Paying (MomoPay, backend/services/paystack.ts): nothing is paid on this page. The customer pays the rider at the door,
 * in cash or by mobile money: the rider sends a request to the customer's phone and the customer approves it with their
 * PIN. While a rider is on the way with an unpaid order the page refreshes every 5 seconds, so a request shows soon after
 * the rider sends it. MomoPay then sits at the very top of the page (under the order number), the Payment box says
 * "Approve on your phone" with a "See the request" button that brings it into view, and if the page was already open it
 * scrolls there by itself, once, with a short message.
 * Phase 15: Cancel asks first in a ConfirmDialog, and the order data is scoped to the order in the address, so going
 * back or forward to another order never shows (or cancels) the previous one.
 * Not reusable: one page.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { paymentText, showPayCard } from "../utils/doorPayment";
import type { Order } from "../types";
import toast, { errorMessage } from "../components/toast/toast";
import { ordersApi } from "../frontApisRoute/orders";
import { useResource } from "../hooks/useResource";
import { useVisiblePolling } from "../hooks/useVisiblePolling";
import Loading from "../components/card/Loading";
import {
  ArrowLeftIcon,
  MapPinIcon,
  PhoneIcon,
  PackageIcon,
  CreditCardIcon,
  CalendarIcon,
  UserIcon,
  StarIcon,
  CircleCheckIcon,
  SmartphoneIcon,
  ReceiptTextIcon,
} from "lucide-react";
import { OrderOTP } from "../components/OrderTracking/OrderOTP";
import { MomoPay } from "../components/OrderTracking/MomoPay";
import TripNote from "../components/OrderTracking/TripNote";
import LiveMap from "../components/OrderTracking/LiveMap";
import { OrderTimeLine } from "../components/OrderTracking/OrderTimeLine";
import { PreorderStatus } from "../components/OrderTracking/PreorderStatus";
import { expectedText } from "../utils/preorders";
import { RiderChoice } from "../components/OrderTracking/RiderChoice";
import { TRANSPORT_LABEL, orderStatusLabel } from "../utils/delivery";
import { sizedImage, vendorPath } from "../utils/links";
import { checkoutNumber, isGreenFarmOrder, sellerName } from "../utils/sellerGroups";
import ConfirmDialog from "../components/common/ConfirmDialog";

const OrderTracking = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  // Set by checkout when it opens this page for the order it has just placed.
  const justPlaced = (useLocation().state as { placed?: boolean } | null)?.placed === true;
  // Scoped to the order: going back or forward to another order never shows (or cancels) this one.
  const result = useResource(`order:${id}`, () => ordersApi.get(id ?? ""), id ?? null);
  const order: Order | null = result.data?.order ?? null;
  // Phase 11: the checkout this order belongs to, to link back to it when it holds other sellers' orders too.
  const parentId = order?.parentOrderId ?? null;
  const parent = useResource(parentId ? `checkout:${parentId}` : null, () => ordersApi.checkout(parentId ?? ""), parentId);
  const siblings = parent.data?.checkout.orders.length ?? 0;
  const [cancelling, setCancelling] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const active = !!order && order.status !== "Delivered" && order.status !== "Cancelled";
  const checking = order?.payment?.state === "checking";
  const { reload, update } = result;
  // Status, rider and live location change while the order is on its way.
  const atTheDoor = !!order?.momo?.online && order.status === "Out for Delivery";
  useVisiblePolling(reload, atTheDoor ? 5_000 : active ? 15_000 : 60_000, active || checking);
  // A mobile money request from the rider is waiting for the customer's approval: that card goes first.
  const requestWaiting = !!order?.momo?.online && order.momo.pending;
  // A request arrived while the page was open (it refreshes by itself): bring the card into view once and say why.
  const wasWaiting = useRef<boolean | null>(null);
  useEffect(() => {
    if (!order) return;
    const before = wasWaiting.current;
    wasWaiting.current = requestWaiting;
    if (before !== false || !requestWaiting) return;
    toast.info("Your rider sent a mobile money request to your phone. Approve it with your PIN, or tell the rider you'll pay cash.", { duration: 8000 });
    // After the card has moved to the top.
    requestAnimationFrame(showPayCard);
  }, [order, requestWaiting]);

  if (!order && !result.error) {
    return <Loading />;
  }

  if (!order) {
    return (
      <div role="alert" className="max-w-lg mx-auto px-6 py-24 text-center">
        <h1 className="text-ui-page text-gray-800 mb-2">We couldn't load this order</h1>
        <p className="text-ui-body text-app-text-light mb-6">{result.error}</p>
        <button type="button" onClick={() => navigate("/my-orders")} className="px-6 py-2.5 bg-app-green text-white text-ui-button font-medium rounded-xl">Back to my orders</button>
      </div>
    );
  }

  const waiting = order.status === "Pre-ordered";
  const canCancel = waiting || order.status === "Order Placed" || order.status === "Confirmed";
  const cancelOrder = async () => {
    setCancelling(true);
    try {
      await ordersApi.cancel(order._id);
      toast.success("Order cancelled");
      reload();
    } catch (error) {
      toast.error(errorMessage(error, "Unable to cancel this order"));
    } finally {
      setCancelling(false);
      setConfirmingCancel(false);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "Delivered":
        return "bg-green-100 text-green-700 border-green-200";
      case "Cancelled":
        return "bg-red-100 text-red-700 border-red-200";
      case "Out for Delivery":
        return "bg-blue-100 text-blue-700 border-blue-200 animate-pulse";
      default:
        return "bg-orange-100 text-orange-700 border-orange-200";
    }
  };

  return (
    <div className="bg-app-cream">
      <div className="w-full">
        {/* Back Button */}
        <button
          onClick={() => navigate("/my-orders")}
          className="flex items-center gap-2 text-ui-button text-app-text-light hover:text-app-green transition-all duration-300 group mb-6"
        >
          <ArrowLeftIcon className="size-4 group-hover:-translate-x-1 transition-transform duration-300" />
          Back to Orders
        </button>

        {justPlaced && <div role="status" className="flex gap-3 items-start rounded-2xl border border-green-200 bg-green-50 p-4 sm:p-5 mb-6 text-green-900">
          <CircleCheckIcon className="size-6 shrink-0 text-green-700" aria-hidden="true" />
          <div className="text-ui-body leading-relaxed">
            <p className="font-semibold">Thank you! Your {order.preorder ? "pre-order" : "order"} from {sellerName(order)} has been placed.</p>
            <p>Order #{order.number}. {order.preorder && `Expected ${expectedText(order.preorder)}. Nothing to pay now. `}Pay {order.total.toLocaleString("en-GH", { style: "currency", currency: "GHS" })} when it arrives. We'll let you know as soon as {order.preorder ? "your goods arrive" : `${sellerName(order)} confirms it`}, and you can follow it here.</p>
          </div>
        </div>}

        {/* Order Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-ui-page text-gray-800">
              Order #{order.number}
            </h1>
            <div className="flex items-center gap-3 mt-1.5">
              <div className="flex items-center gap-1.5 text-ui-body text-app-text-light">
                <CalendarIcon className="size-4" />
                <span>
                  {new Date(order.createdAt).toLocaleDateString("en-GH", {
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  })}
                </span>
              </div>
              <span className="w-1 h-1 bg-app-border rounded-full"></span>
              <div className="flex items-center gap-1.5 text-ui-body text-app-text-light">
                <PackageIcon className="size-4" />
                <span>{order.items.length} {order.items.length === 1 ? "item" : "items"}</span>
              </div>
            </div>
            {(!isGreenFarmOrder(order) || siblings > 1) && <p className="mt-1.5 text-ui-body text-app-text-light">
              From {order.vendorSnapshot ? <Link to={vendorPath(order.vendorSnapshot.slug)} className="font-semibold text-gray-800 hover:text-app-orange-dark">{sellerName(order)}</Link> : <strong className="text-gray-800">{sellerName(order)}</strong>}
              {siblings > 1 && parentId && <> · part of <Link to={`/my-orders/checkout/${parentId}`} className="font-semibold text-app-green hover:text-app-orange underline-offset-4 hover:underline">order #{checkoutNumber(parentId)}</Link> with {siblings - 1} other {siblings === 2 ? "seller" : "sellers"}</>}
            </p>}
          </div>
          <div className="flex items-center gap-3">
            <span
              className={`px-4 py-2 text-ui-body font-semibold rounded-full border-2 ${getStatusColor(order.status)}`}
            >
              {orderStatusLabel(order)}
            </span>
            {canCancel && (
              <button type="button" onClick={() => setConfirmingCancel(true)} disabled={cancelling} className="px-4 py-2 text-ui-button font-semibold rounded-full border-2 border-red-200 text-red-700 hover:bg-red-50 disabled:opacity-50">
                {cancelling ? "Cancelling…" : "Cancel order"}
              </button>
            )}
          </div>
        </div>

        {/* A mobile money request is waiting for the customer: it comes first, across the whole page. */}
        {requestWaiting && <div className="mb-6"><MomoPay order={order} onChanged={reload} /></div>}

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          {/* Left Column - Timeline & Map */}
          <div className="xl:col-span-2 space-y-6">
            {/* The rider is on the way: where they are comes first. Before that, the map waits further down. */}
            {order.liveLocation && <LiveMap order={order} />}

            {waiting && order.preorder && <PreorderStatus order={order} preorder={order.preorder} />}

            {/* Delivery by GreenFarm, or the customer's own rider collecting it (with GreenFarm's "no rider free yet" message) */}
            <RiderChoice key={`${order.fulfilment}:${order.pickup?.riderName ?? ""}`} order={order} onChange={(next) => update(() => ({ order: next }))} />

            {/* Other sellers' parts of the same checkout coming with this one: one rider, one code, one payment */}
            {order.tripSummary && <TripNote order={order} trip={order.tripSummary} />}

            {/* How paying at the door works (it moves to the top while a request waits), then the code */}
            {!requestWaiting && <MomoPay order={order} onChanged={reload} />}
            <OrderOTP order={order} />

            {/* Live Tracking Map: only while a GreenFarm rider brings the order */}
            {order.fulfilment !== "pickup" && !waiting && !order.liveLocation && <LiveMap order={order} />}

            {/* Progress Timeline */}
            <OrderTimeLine order={order} />

            {/* Delivery Partner */}
            {order?.deliveryPartner &&
              order.status !== "Delivered" &&
              order.status !== "Cancelled" && (
                <div className="bg-white rounded-2xl p-5 shadow-sm border border-app-border/50 hover:shadow-md transition-all duration-300">
                  <h3 className="text-ui-card text-gray-700 mb-3 flex items-center gap-2">
                    <UserIcon className="size-4 text-app-green" />
                    Delivery Partner
                  </h3>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <div className="size-12 rounded-full bg-app-green flex items-center justify-center shadow-md">
                        <span className="text-white font-bold text-ui-body">
                          {order.deliveryPartner.fullName.charAt(0).toUpperCase()}
                        </span>
                      </div>
                      <div>
                        <p className="text-ui-body font-semibold text-gray-800">
                          {order.deliveryPartner.fullName}
                        </p>
                        <p className="text-ui-caption text-app-text-light capitalize flex items-center gap-1">
                          <span className="inline-block w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse"></span>
                          {TRANSPORT_LABEL[order.deliveryPartner.transportType]} • Delivery Partner
                        </p>
                      </div>
                    </div>
                    <a
                      href={`tel:${order.deliveryPartner.phone}`}
                      aria-label={`Call ${order.deliveryPartner.fullName}`}
                      className="shrink-0 p-3 bg-app-green/10 rounded-xl hover:bg-app-green/20 transition-all duration-300 hover:scale-110 active:scale-95"
                    >
                      <PhoneIcon className="size-5 text-app-green" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              )}
          </div>

          {/* Right Column - Order Details */}
          <div className="space-y-5">
            {/* Delivery Address */}
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-app-border/50">
              <h3 className="text-ui-card text-gray-700 mb-3 flex items-center gap-2">
                <MapPinIcon className="size-4 text-app-orange" />
                Delivery Address
              </h3>
              {order.fulfilment === "pickup" && (
                <p className="text-ui-caption text-app-text-light mb-2">Your own rider collects this order, so it isn't delivered here.</p>
              )}
              <div className="bg-app-cream/50 rounded-xl p-3">
                <p className="text-ui-body font-medium text-gray-800">
                  {order.shippingAddress.label} · {order.shippingAddress.fullName}
                </p>
                <p className="text-ui-body text-app-text-light leading-relaxed mt-1">
                  {[order.shippingAddress.addressLine1, order.shippingAddress.addressLine2].filter(Boolean).join(", ")}
                  <br />
                  {order.shippingAddress.city}, {order.shippingAddress.region}
                  {order.shippingAddress.digitalAddress && <><br />{order.shippingAddress.digitalAddress}</>}
                  <br />
                  {order.shippingAddress.phone}
                  {order.deliveryInstructions && <><br /><strong>Delivery instructions:</strong> {order.deliveryInstructions}</>}
                </p>
              </div>
            </div>

            {/* Payment Method */}
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-app-border/50">
              <h3 className="text-ui-card text-gray-700 mb-3 flex items-center gap-2">
                <CreditCardIcon className="size-4 text-app-green" />
                Payment
              </h3>
              <div className="flex items-center justify-between">
                <span className="text-ui-body text-app-text-light">
                  {order.payment ? paymentText(order) : "Pay on delivery"}
                  {order.payment?.reference && <span className="block text-ui-caption">Transaction ID {order.payment.reference}</span>}
                </span>
                <span
                  className={`text-ui-caption font-semibold px-2 py-1 rounded-full ${
                    order.isPaid && !checking
                      ? "bg-green-100 text-green-700"
                      : order.status === "Cancelled"
                      ? "bg-gray-100 text-gray-600"
                      : "bg-orange-100 text-orange-700"
                  }`}
                >
                  {checking ? "Checking" : order.isPaid ? "Paid" : order.status === "Cancelled" ? "No payment due" : requestWaiting ? "Approve on your phone" : "Pay on arrival"}
                </span>
              </div>
              {requestWaiting && <button type="button" onClick={showPayCard} className="mt-3 w-full min-h-11 flex items-center justify-center gap-2 rounded-xl bg-app-green text-white text-ui-button font-semibold hover:bg-app-green-light">
                <SmartphoneIcon className="size-4" aria-hidden="true" />See the request
              </button>}
              {checking && <p className="mt-2 text-ui-caption text-app-text-light">GreenFarm is checking this payment. Your receipt appears here when it is confirmed.</p>}
              {order.receipt && <Link to={`/my-orders/${order._id}/receipt`} className="mt-3 min-h-11 flex items-center justify-center gap-2 rounded-xl border border-app-green text-app-green text-ui-button font-semibold hover:bg-green-50">
                <ReceiptTextIcon className="size-4" aria-hidden="true" />View receipt
              </Link>}
            </div>

            {/* Order Items */}
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-app-border/50">
              <h3 className="text-ui-card text-gray-700 mb-3 flex items-center gap-2">
                <PackageIcon className="size-4 text-app-orange" />
                Items ({order.items.length})
              </h3>
              <div className="space-y-3 max-h-60 overflow-y-auto custom-scrollbar pr-1">
                {order.items.map((item, index) => (
                  <div
                    key={index}
                    className="flex items-center gap-3 p-2 hover:bg-app-cream/50 rounded-xl transition-colors duration-200"
                  >
                    <img
                      src={sizedImage(item.image, 96)}
                      alt={item.name}
                      width={48}
                      height={48}
                      loading="lazy"
                      decoding="async"
                      className="size-12 shrink-0 rounded-xl object-cover border border-app-border/50 shadow-sm"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-ui-body font-medium text-gray-800 line-clamp-2 break-words">
                        {item.name}
                      </p>
                      {/* Once delivered, each item links to its review form on the product page. */}
                      {order.status === "Delivered" && (
                        <Link to={`/products/${encodeURIComponent(item.product)}?review=1#product-reviews`}
                          className="inline-flex items-center gap-1 mt-0.5 whitespace-nowrap text-ui-caption font-semibold text-app-green hover:text-app-orange underline underline-offset-2">
                          <StarIcon className="size-3.5" aria-hidden="true" />Write a review
                        </Link>
                      )}
                      <p className="text-ui-caption text-app-text-light">
                        {item.unit} · Qty: {item.quantity} ×{" "}
                        {item.price.toLocaleString("en-GH", {
                          style: "currency",
                          currency: "GHS",
                        })}
                      </p>
                    </div>
                    <span className="shrink-0 whitespace-nowrap text-ui-body font-semibold text-app-orange-dark">
                      {(item.price * item.quantity).toLocaleString("en-GH", {
                        style: "currency",
                        currency: "GHS",
                      })}
                    </span>
                  </div>
                ))}
              </div>

              {/* Price Breakdown */}
              <div className="mt-4 pt-3 border-t border-app-border/50 space-y-1.5 text-ui-body">
                <div className="flex justify-between">
                  <span className="text-app-text-light">Subtotal</span>
                  <span className="font-medium text-gray-700">
                    {order.subtotal.toLocaleString("en-GH", {
                      style: "currency",
                      currency: "GHS",
                    })}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-app-text-light">Delivery Fee</span>
                  <span className="font-medium text-gray-700">
                    {order.deliveryFee === 0 ? (
                      <span className="text-green-600">Free</span>
                    ) : (
                      order.deliveryFee.toLocaleString("en-GH", {
                        style: "currency",
                        currency: "GHS",
                      })
                    )}
                  </span>
                </div>
                {order.tax > 0 && <div className="flex justify-between">
                  <span className="text-app-text-light">Tax</span>
                  <span className="font-medium text-gray-700">
                    {order.tax.toLocaleString("en-GH", {
                      style: "currency",
                      currency: "GHS",
                    })}
                  </span>
                </div>}
                
                <div className="flex items-center justify-between pt-2 border-t-2 border-app-border/50">
                  <span className="font-semibold text-gray-800">Total</span>
                  <span className="text-ui-card font-semibold text-app-orange-dark">
                    {order.total.toLocaleString("en-GH", {
                      style: "currency",
                      currency: "GHS",
                    })}
                  </span>
                </div>
                {!!order.refunded && <div className="flex justify-between">
                  <span className="text-app-text-light">Given back to you</span>
                  <span className="font-medium text-gray-700">{order.refunded.toLocaleString("en-GH", { style: "currency", currency: "GHS" })}</span>
                </div>}
              </div>
            </div>
          </div>
        </div>
      </div>
      <ConfirmDialog open={confirmingCancel} title={`Cancel ${waiting ? "pre-order" : "order"} #${order.number}?`}
        message={waiting ? "Your place goes to another shopper, and nothing is due." : "Items go back on the shelf for other shoppers, and nothing is due."}
        confirmLabel={waiting ? "Cancel pre-order" : "Cancel order"} cancelLabel="Keep it" busyLabel="Cancelling…" busy={cancelling}
        onConfirm={() => { void cancelOrder(); }} onClose={() => setConfirmingCancel(false)} />
    </div>
  );
};

export default OrderTracking;
