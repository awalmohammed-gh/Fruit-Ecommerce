/**
 * The customer's orders (/my-orders). Feature: customer orders.
 * Lists every order the customer placed, newest first, with status tabs and a few totals.
 * Phase 11: a checkout from several sellers placed one order per seller. Those orders sit together under the
 * checkout's number with a link to its page (/my-orders/checkout/:id), and each card says which seller it is from;
 * an independent seller's order on its own says so too. Orders placed before Phase 11 stand alone, as before.
 * Since 2026-12-22 (one checkout for several sellers) parts brought together by one rider share a trip, so the group
 * no longer says "delivered separately" for them.
 * Props: none. State: the active tab and the older pages loaded. Hooks: useResource (GET /api/orders).
 * Tabs: All, Processing (placed, confirmed, packed or with a rider assigned), Out for Delivery, Delivered and
 * Cancelled, each with its count, so every order is under one tab besides All. Total Spent leaves out cancelled orders.
 * Phase 16: orders come 20 at a time, newest first; "Show older orders" adds the next 20 under the list. Each tab is
 * asked from the server on its own, and the counts and totals come from the server too, so they cover every order
 * even before all of them are shown. A checkout split over two pages comes together once its other part loads.
 * Loading: the shared Loading screen. Error: a message with Try again. Empty: "No Orders Yet" with a link to shop; a tab
 * with no orders says so, with a way back to all orders.
 * Not reusable: one page.
 */
import { useState } from "react";
import type { Order, OrderStatus } from "../types";
import { Link } from "react-router-dom";
import Loading from "../components/card/Loading";
import {
  Calendar,
  ChevronRightIcon,
  PackageIcon,
  ShoppingBagIcon,
  ClockIcon,
  CheckCircleIcon,
  TruckIcon,
  StarIcon,
  XCircleIcon,
  SmartphoneIcon,
} from "lucide-react";
import { statusColors } from "../assets/assets";
import { ordersApi, type MyOrdersPage, type MyOrdersTab } from "../frontApisRoute/orders";
import { errorMessage } from "../components/toast/toast";
import { useResource } from "../hooks/useResource";
import { sizedImage } from "../utils/links";
import { orderStatusLabel } from "../utils/delivery";
import { riderAtDoor } from "../utils/doorPayment";
import { shortExpected } from "../utils/preorders";
import { checkoutNumber, groupOrders, isGreenFarmOrder, sellerName } from "../utils/sellerGroups";

type TabKey = "all" | "preorders" | "processing" | "out" | "delivered" | "cancelled";
/** The status tabs. Processing gathers every stage before the rider sets off, so no order is left without a tab. */
const tabs: { key: TabKey; label: string; statuses: OrderStatus[] }[] = [
  { key: "all", label: "All Orders", statuses: [] },
  { key: "preorders", label: "Pre-orders", statuses: ["Pre-ordered"] },
  { key: "processing", label: "Processing", statuses: ["Order Placed", "Confirmed", "Packed", "Assigned"] },
  { key: "out", label: "Out for Delivery", statuses: ["Out for Delivery"] },
  { key: "delivered", label: "Delivered", statuses: ["Delivered"] },
  { key: "cancelled", label: "Cancelled", statuses: ["Cancelled"] },
];

const MyOrders = () => {
  const [activeTab, setActiveTab] = useState<TabKey>("all");
  const status: MyOrdersTab | undefined = activeTab === "all" ? undefined : activeTab;
  const result = useResource(`my-orders:${activeTab}`, () => ordersApi.mine({ status }));
  // Older pages belong to the first page they continue: a reload or another tab starts again from the newest.
  const [older, setOlder] = useState<{ first: MyOrdersPage; orders: Order[]; next: string | null } | null>(null);
  const [olderState, setOlderState] = useState<{ loading: boolean; error: string }>({ loading: false, error: "" });
  const first = result.data;
  const extra = older && first && older.first === first ? older : null;
  const filteredOrders: Order[] = [...(first?.orders ?? []), ...(extra?.orders ?? [])];
  const next = extra ? extra.next : first?.next ?? null;
  const loading = !result.data && !result.error;

  const summary = first?.summary;
  const totalOrders = summary?.orders ?? 0;
  const countOf = (key: TabKey) => (key === "all" ? totalOrders : tabs.find((tab) => tab.key === key)!.statuses.reduce((sum, name) => sum + (summary?.byStatus[name] ?? 0), 0));
  const activeLabel = tabs.find((tab) => tab.key === activeTab)!.label;
  // What the customer paid or will pay: cancelled orders are left out (added up by the server).
  const spent = summary?.spent ?? 0;

  /** Adds the next 20 older orders of this tab under the list. */
  const showOlder = async () => {
    if (!first || !next || olderState.loading) return;
    setOlderState({ loading: true, error: "" });
    try {
      const page = await ordersApi.mine({ status, before: next });
      setOlder({ first, orders: [...(extra?.orders ?? []), ...page.orders], next: page.next });
      setOlderState({ loading: false, error: "" });
    } catch (error) {
      setOlderState({ loading: false, error: errorMessage(error, "We couldn't load older orders. Please try again.") });
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "Pre-ordered":
      case "Order Placed":
        return <ClockIcon className="size-3" />;
      case "Cancelled":
        return <XCircleIcon className="size-3" />;
      case "Out for Delivery":
        return <TruckIcon className="size-3" />;
      case "Delivered":
        return <CheckCircleIcon className="size-3" />;
      default:
        return <PackageIcon className="size-3" />;
    }
  };

  const units = (order: Order) => order.items.reduce((sum, item) => sum + item.quantity, 0);
  // One seller order. showSeller: in a checkout from several sellers, or sold by an independent seller.
  const orderCard = (order: Order, showSeller: boolean) => (
    <Link
      key={order._id}
      to={`/my-orders/${order._id}`}
      className="block bg-white rounded-2xl p-5 hover:shadow-lg transition-all duration-300 border border-app-border/50 hover:border-app-green/30 group"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-4">
        <div>
          {/* On phones the seller goes on its own line under the number and date. */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="text-ui-card font-semibold text-gray-800 whitespace-nowrap">
              Order #{order.number}
            </p>
            {showSeller && <span className="order-last w-full sm:order-none sm:w-auto text-ui-caption text-app-text-light">From <strong className="font-semibold text-gray-700">{sellerName(order)}</strong></span>}
            <span className="hidden sm:inline-block w-1.5 h-1.5 bg-app-border rounded-full"></span>
            <div className="flex items-center gap-1.5 text-ui-caption text-app-text-light">
              <Calendar className="size-3" />
              <span>
                {new Date(order.createdAt).toLocaleDateString(
                  "en-GH",
                  {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  },
                )}
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3 mt-2 sm:mt-0">
          <span
            className={`px-3 py-1 text-ui-caption font-semibold rounded-full flex items-center gap-1.5 ${
              statusColors[order.status] ||
              "bg-gray-100 text-gray-700"
            }`}
          >
            {getStatusIcon(order.status)}
            {orderStatusLabel(order)}
          </span>
          <ChevronRightIcon className="size-4 text-app-text-light group-hover:text-app-green group-hover:translate-x-1 transition-all duration-300" />
        </div>
      </div>

      {/* The rider is at the door: the order page has the delivery code (and any mobile money request) at the top. */}
      {riderAtDoor(order) && <p className="mb-4 flex items-center gap-2 rounded-xl bg-green-50 border border-app-green px-3 py-2 text-ui-body font-semibold text-green-900">
        <SmartphoneIcon className="size-4 shrink-0 text-app-green" aria-hidden="true" />Your rider is at your door. Open the order for your delivery code.
      </p>}

      {/* Product Images */}
      <div className="flex items-center gap-2 mb-3">
        {order.items.slice(0, 4).map((item, index) => (
          <div key={index} className="relative">
            <img
              className="size-12 sm:size-16 rounded-xl object-cover border border-app-border/50 shadow-sm"
              src={sizedImage(item.image, 128)}
              alt={item.name}
              width={64}
              height={64}
              loading="lazy"
              decoding="async"
            />
          </div>
        ))}
        {order.items.length > 4 && (
          <div className="size-12 sm:size-16 rounded-xl bg-app-cream border border-app-border/50 flex items-center justify-center text-ui-caption font-semibold text-app-text-light">
            +{order.items.length - 4}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex flex-wrap items-center justify-between pt-3 border-t border-app-border/50">
        <span className="text-ui-caption text-app-text-light">
          {order.items.length}{" "}
          {order.items.length === 1 ? "item" : "items"}
          <span className="hidden sm:inline mx-2">•</span>
          <span className="block sm:inline mt-1 sm:mt-0">
            {units(order)} {units(order) === 1 ? "unit" : "units"}
          </span>
          {order.status === "Pre-ordered" && order.preorder && (
            <span className="block mt-1 font-semibold text-amber-800">
              {(order.preorder.changes?.length ?? 0) > 0 ? "New date: expected" : "Expected"} {shortExpected(order.preorder)}
            </span>
          )}
        </span>
        {/* The order page has a "Write a review" link for each item once it's delivered. */}
        {order.status === "Delivered" && (
          <span className="inline-flex items-center gap-1 text-ui-caption font-semibold text-app-green group-hover:text-app-orange">
            <StarIcon className="size-3.5" aria-hidden="true" />Rate your items
          </span>
        )}
        <div className="flex items-center gap-4">
          <span className="text-ui-caption text-app-text-light">Total</span>
          <span className="text-ui-card font-semibold text-app-orange-dark">
            {order.total.toLocaleString("en-GH", {
              style: "currency",
              currency: "GHS",
            })}
          </span>
        </div>
      </div>
    </Link>
  );

  if (loading) {
    return <Loading />;
  }

  if (result.error) {
    return (
      <div role="alert" className="max-w-lg mx-auto px-6 py-24 text-center">
        <h1 className="text-ui-page text-gray-800 mb-2">We couldn't load your orders</h1>
        <p className="text-ui-body text-app-text-light mb-6">{result.error}</p>
        <button type="button" onClick={result.reload} className="px-6 py-2.5 bg-app-green text-white text-ui-button font-medium rounded-xl">Try again</button>
      </div>
    );
  }

  return (
    <div className="bg-app-cream">
      <div className="w-full">
        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-ui-page text-gray-800">
              My Orders
            </h1>
            <p className="text-ui-body text-app-text-light mt-1">
              Track and manage all your orders in one place
            </p>
          </div>
          <div className="hidden sm:block">
            <span className="text-ui-body bg-white px-4 py-2 rounded-xl shadow-sm border border-app-border/50">
              Total:{" "}
              <span className="font-semibold text-app-green">{totalOrders}</span>{" "}
              {totalOrders === 1 ? "order" : "orders"}
            </span>
          </div>
        </div>

        {/* Tabs, each with its number of orders (readable whether or not the tab is selected). */}
        <div className="flex gap-2 mb-8 overflow-x-auto pb-3 custom-scrollbar" role="group" aria-label="Show orders">
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                type="button"
                onClick={() => { setActiveTab(tab.key); setOlderState({ loading: false, error: "" }); }}
                key={tab.key}
                aria-pressed={active}
                className={`flex items-center gap-2 px-5 py-2.5 text-ui-button font-medium rounded-xl whitespace-nowrap transition-all duration-300 ${
                  active
                    ? "bg-app-green text-white shadow-md"
                    : "bg-white text-app-text-light hover:bg-gray-100 border border-app-border/50"
                }`}
              >
                {tab.label}
                <span className={`text-ui-caption px-2 py-0.5 rounded-full ${active ? "bg-white/20 text-white" : "bg-app-cream text-gray-700"}`}>
                  {countOf(tab.key)}
                </span>
              </button>
            );
          })}
        </div>

        {/* Orders List */}
        {/* While another tab loads, the previous list stays in place, dimmed. */}
        <div className={`space-y-4 transition-opacity ${result.loading ? "opacity-60" : ""}`} aria-busy={result.loading}>
          {filteredOrders.length > 0 ? (
            groupOrders(filteredOrders).map((group) => group.checkoutId && group.orders.length > 1 ? (
              <section key={group.checkoutId} aria-label={`Order ${checkoutNumber(group.checkoutId)}`} className="rounded-2xl border border-app-green/15 bg-white/60 p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 px-2 pt-1">
                  <p className="text-ui-body text-gray-800"><span className="font-semibold">Order #{checkoutNumber(group.checkoutId)}</span> <span className="text-app-text-light">· {group.orders.length} sellers{group.orders.some((order) => order.trip) ? "" : ", delivered separately"}</span></p>
                  <Link to={`/my-orders/checkout/${group.checkoutId}`} className="inline-flex items-center gap-1 text-ui-button font-semibold text-app-green hover:text-app-orange">View the whole order<ChevronRightIcon className="size-4" aria-hidden="true" /></Link>
                </div>
                {/* In the order they were placed, as on the checkout page. */}
                {[...group.orders].sort((a, b) => a._id.localeCompare(b._id)).map((order) => orderCard(order, true))}
              </section>
            ) : group.orders.map((order) => orderCard(order, !isGreenFarmOrder(order))))
          ) : totalOrders > 0 ? (
            <div className="text-center py-14 bg-white rounded-2xl border border-app-border/50">
              <p className="text-ui-section text-gray-800 mb-2">No {activeTab === "preorders" ? "pre-orders waiting" : `${activeLabel.toLowerCase()} orders`}</p>
              <p className="text-ui-body text-app-text-light mb-5">Orders appear here when they reach this stage.</p>
              <button type="button" onClick={() => setActiveTab("all")} className="px-5 py-2.5 rounded-xl border border-app-green/40 text-ui-button font-semibold text-app-green hover:bg-green-50">View all orders</button>
            </div>
          ) : (
            <div className="text-center py-20 bg-white rounded-2xl border border-app-border/50">
              <div className="max-w-sm mx-auto">
                <div className="w-24 h-24 bg-app-cream rounded-full flex items-center justify-center mx-auto mb-4">
                  <PackageIcon className="size-10 text-app-text-light" />
                </div>
                <h2 className="text-ui-section text-gray-800 mb-2">
                  No Orders Yet
                </h2>
                <p className="text-ui-body text-app-text-light mb-6">
                  Start shopping now to see your orders here
                </p>
                <Link
                  to={"/products"}
                  className="inline-flex items-center gap-2 px-6 py-2.5 bg-app-green text-white font-medium rounded-xl hover:bg-green-800 transition-all duration-300 shadow-md hover:shadow-lg"
                >
                  Start Shopping
                  <ShoppingBagIcon className="size-4" />
                </Link>
              </div>
            </div>
          )}
        </div>

        {next && (
          <div className="mt-6 flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={showOlder}
              disabled={olderState.loading}
              className="px-6 py-2.5 rounded-xl border border-app-green/40 bg-white text-ui-button font-semibold text-app-green hover:bg-green-50 disabled:opacity-60"
            >
              {olderState.loading ? "Loading older orders…" : "Show older orders"}
            </button>
            {olderState.error && <p role="alert" className="text-ui-caption text-red-600">{olderState.error}</p>}
          </div>
        )}

        {/* Order Summary Stats */}
        {totalOrders > 0 && (
          <div className="mt-8 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl p-4 text-center border border-app-border/50">
              <p className="text-ui-stat font-bold text-app-green">
                {totalOrders}
              </p>
              <p className="text-ui-caption text-app-text-light">Total Orders</p>
            </div>
            <div className="bg-white rounded-xl p-4 text-center border border-app-border/50">
              <p className="text-ui-stat font-bold text-app-orange-dark">
                {summary?.byStatus["Out for Delivery"] ?? 0}
              </p>
              <p className="text-ui-caption text-app-text-light">In Transit</p>
            </div>
            <div className="bg-white rounded-xl p-4 text-center border border-app-border/50">
              <p className="text-ui-stat font-bold text-green-600">
                {summary?.byStatus.Delivered ?? 0}
              </p>
              <p className="text-ui-caption text-app-text-light">Delivered</p>
            </div>
            <div className="bg-white rounded-xl p-4 text-center border border-app-border/50">
              <p className="text-ui-stat font-bold text-gray-800">
                {spent.toLocaleString("en-GH", { style: "currency", currency: "GHS" })}
              </p>
              <p className="text-ui-caption text-app-text-light">Total Spent</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default MyOrders;
