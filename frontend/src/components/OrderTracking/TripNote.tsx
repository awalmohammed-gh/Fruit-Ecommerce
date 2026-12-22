/**
 * TripNote: on the customer's order page, the other sellers' parts of the same checkout that come with this order
 * (backend/services/trips.ts, since 2026-12-22). One rider collects every part and brings them together; the customer
 * gives one delivery code and pays once for all of them. Module: components/OrderTracking. Props: order (this part),
 * trip (order.tripSummary from the server). Shows nothing when the other parts were all cancelled.
 * Every amount is the server's.
 */
import { Link } from "react-router-dom";
import { ChevronRightIcon, UsersIcon } from "lucide-react";
import type { Order, TripSummary } from "../../types";
import { sellerList } from "../../utils/oneCheckout";

const money = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

export default function TripNote({ order, trip }: { order: Order; trip: TripSummary }) {
  const live = trip.parts.filter((part) => part.status !== "Cancelled");
  const others = live.filter((part) => part._id !== order._id);
  if (!others.length) return null;
  return (
    <section aria-labelledby="trip-note-title" className="bg-white rounded-2xl p-5 border border-app-border/50">
      <h3 id="trip-note-title" className="mb-2 flex items-center gap-2 text-ui-card text-gray-800 font-semibold">
        <UsersIcon className="size-4 text-app-green" aria-hidden="true" />
        Comes together with {sellerList(others.map((part) => part.seller))}
      </h3>
      <p className="text-ui-body text-app-text-light mb-3">
        One rider collects every part of this order from {sellerList(live.map((part) => part.seller))} and brings them to you together.
        Give your delivery code once{trip.due > 0 ? <> and pay <strong className="text-gray-800">{money(trip.due)}</strong> for all of it</> : ""}.
      </p>
      <ul className="divide-y divide-app-border/50">
        {live.map((part) => (
          <li key={part._id} className="flex items-center justify-between gap-3 py-2 text-ui-body">
            <span className="min-w-0 wrap-anywhere">{part.seller} · order #{part.number}{part._id === order._id && " (this one)"}</span>
            {part._id === order._id ? <span className="font-semibold">{money(part.total)}</span>
              : <Link to={`/my-orders/${part._id}`} className="inline-flex items-center gap-1 font-semibold text-app-green hover:text-app-orange">{money(part.total)}<ChevronRightIcon className="size-4" aria-hidden="true" /></Link>}
          </li>
        ))}
      </ul>
    </section>
  );
}
