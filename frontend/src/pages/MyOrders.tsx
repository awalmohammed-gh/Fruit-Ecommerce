/**
 * The customer's orders (/my-orders). Feature: customer orders.
 * Lists every order the customer placed, newest first, with status tabs and a few totals.
 * Phase 11: a checkout from several sellers placed one order per seller. Those orders sit together under the
 * checkout's number with a link to its page (/my-orders/checkout/:id), and each card says which seller it is from;
 * an independent seller's order on its own says so too. Orders placed before Phase 11 stand alone, as before.
 * Props: none. State: the active tab. Hooks: useResource (GET /api/orders).
 * Tabs: All, Processing (placed, confirmed, packed or with a rider assigned), Out for Delivery, Delivered and
 * Cancelled, each with its count, so every order is under one tab besides All. Total Spent leaves out cancelled orders.
 * Loading: the shared Loading screen. Error: a message with Try again. Empty: "No Orders Yet" with a link to shop; a tab
 * with no orders says so, with a way back to all orders.
 * Not reusable: one page.
 */
import { useState } from "react";
import type { Order } from "../types";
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
} from "lucide-react";
import { statusColors } from "../assets/assets";
import { ordersApi } from "../frontApisRoute/orders";
import { useResource } from "../hooks/useResource";
import { sizedImage } from "../utils/links";
import { orderStatusLabel } from "../utils/delivery";
import { checkoutNumber, groupOrders, isGreenFarmOrder, sellerName } from "../utils/sellerGroups";

type TabKey = "all" | "processing" | "out" | "delivered" | "cancelled";
/** The status tabs. Processing gathers every stage before the rider sets off, so no order is left without a tab. */
const tabs: { key: TabKey; label: string; statuses: string[] }[] = [
  { key: "all", label: "All Orders", statuses: [] },
  { key: "processing", label: "Processing", statuses: ["Order Placed", "Confirmed", "Packed", "Assigned"] },
  { key: "out", label: "Out for Delivery", statuses: ["Out for Delivery"] },
  { key: "delivered", label: "Delivered", statuses: ["Delivered"] },
  { key: "cancelled", label: "Cancelled", statuses: ["Cancelled"] },
];

const MyOrders = () => {
  const [activeTab, setActiveTab] = useState<TabKey>("all");
  const result = useResource("my-orders", () => ordersApi.mine());
  const orders: Order[] = result.data?.orders ?? [];
  const loading = !result.data && !result.error;

  const inTab = (key: TabKey) => (key === "all" ? orders : orders.filter((order) => tabs.find((tab) => tab.key === key)!.statuses.includes(order.status)));
  const filteredOrders = inTab(activeTab);
  const activeLabel = tabs.find((tab) => tab.key === activeTab)!.label;
  // What the customer paid or will pay: cancelled orders are left out.
  const spent = orders.filter((order) => order.status !== "Cancelled").reduce((sum, order) => sum + order.total, 0);

  const getStatusIcon = (status: string) => {
    switch (status) {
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
        </span>
        {/* The order page has a "Write a review" link for each item once it's delivered. */}
        {order.status === "Delivered" && (
          <span className="inline-flex items-center gap-1 text-ui-caption font-semibold text-app-green group-hover:text-app-orange">
            <StarIcon className="size-3.5" aria-hidden="true" />Rate your items
          </span>
        )}
        <div className="flex items-center gap-4">
          <span className="text-ui-caption text-app-text-light">Total</span>
          <span className="text-ui-card font-semibold text-app-orange">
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
              <span className="font-semibold text-app-green">{orders.length}</span>{" "}
              {orders.length === 1 ? "order" : "orders"}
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
                onClick={() => setActiveTab(tab.key)}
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
                  {inTab(tab.key).length}
                </span>
              </button>
            );
          })}
        </div>

        {/* Orders List */}
        <div className="space-y-4">
          {filteredOrders.length > 0 ? (
            groupOrders(filteredOrders).map((group) => group.checkoutId && group.orders.length > 1 ? (
              <section key={group.checkoutId} aria-label={`Order ${checkoutNumber(group.checkoutId)}`} className="rounded-2xl border border-app-green/15 bg-white/60 p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 px-2 pt-1">
                  <p className="text-ui-body text-gray-800"><span className="font-semibold">Order #{checkoutNumber(group.checkoutId)}</span> <span className="text-app-text-light">· {group.orders.length} sellers, delivered separately</span></p>
                  <Link to={`/my-orders/checkout/${group.checkoutId}`} className="inline-flex items-center gap-1 text-ui-button font-semibold text-app-green hover:text-app-orange">View the whole order<ChevronRightIcon className="size-4" aria-hidden="true" /></Link>
                </div>
                {/* In the order they were placed, as on the checkout page. */}
                {[...group.orders].sort((a, b) => a._id.localeCompare(b._id)).map((order) => orderCard(order, true))}
              </section>
            ) : group.orders.map((order) => orderCard(order, !isGreenFarmOrder(order))))
          ) : orders.length > 0 ? (
            <div className="text-center py-14 bg-white rounded-2xl border border-app-border/50">
              <p className="text-ui-section text-gray-800 mb-2">No {activeLabel.toLowerCase()} orders</p>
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

        {/* Order Summary Stats */}
        {orders.length > 0 && (
          <div className="mt-8 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl p-4 text-center border border-app-border/50">
              <p className="text-ui-stat font-bold text-app-green">
                {orders.length}
              </p>
              <p className="text-ui-caption text-app-text-light">Total Orders</p>
            </div>
            <div className="bg-white rounded-xl p-4 text-center border border-app-border/50">
              <p className="text-ui-stat font-bold text-orange-500">
                {orders.filter((o) => o.status === "Out for Delivery").length}
              </p>
              <p className="text-ui-caption text-app-text-light">In Transit</p>
            </div>
            <div className="bg-white rounded-xl p-4 text-center border border-app-border/50">
              <p className="text-ui-stat font-bold text-green-600">
                {orders.filter((o) => o.status === "Delivered").length}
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
