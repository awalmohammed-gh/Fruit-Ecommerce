/**
 * EarningsRow: one day or month with what it earned; opened, it loads its orders and shows the delivery fee and the
 * rider's part of each. Module: pages/delivery/earnings; used by DeliveryEarnings. Props: bar, owner (the rider's ID).
 * API: deliveryApi.history (the newest 20); the rest are on the Delivery History page, for the same days.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { deliveryApi } from "../../../frontApisRoute/delivery";
import { useResource } from "../../../hooks/useResource";
import { cedis, shortDate, time } from "../../../utils/delivery";
import { orderCount, type EarningBar } from "../../../utils/riderEarnings";
import styles from "../DeliveryEarnings.module.css";

export default function EarningsRow({ bar, owner }: { bar: EarningBar; owner: string }) {
  const { from, to } = bar;
  const [open, setOpen] = useState(false);
  // The number of orders is in the key, so an order delivered meanwhile loads the list again.
  const { data, error, reload } = useResource(open ? `rider-earned:${owner}:${from}:${to}:${bar.delivered}` : null, () => deliveryApi.history({ status: "Delivered", from, to }), owner);
  const oneDay = from === to;
  return (
    <details className={styles.row} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <span><strong>{bar.name}</strong><span>{orderCount(bar.delivered)}</span></span>
        <b>{cedis(bar.earned)}</b>
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className={styles.orders}>
        {error && !data ? <p role="alert">Couldn't load these orders. {error} <button type="button" onClick={reload}>Try again</button></p>
          : !data ? <p role="status">Loading the orders…</p>
          : <ul>
            {data.deliveries.map(({ _id, completedAt, order }) => <li key={_id}>
              <span><strong>#{order?.number ?? "N/A"}</strong>{completedAt && <span>{oneDay ? time(completedAt) : shortDate(completedAt)}</span>}</span>
              <span>{order?.deliveryFee ? `Delivery fee ${cedis(order.deliveryFee)}` : "Free delivery"}</span>
              <b>{cedis(order?.earned ?? 0)}</b>
            </li>)}
          </ul>}
        <Link to={`/delivery-partner/history?period=dates&from=${from}&to=${to}&status=Delivered`}>
          {data && data.pagination.total > data.deliveries.length ? `See all ${data.pagination.total} in Delivery History` : "Open in Delivery History"}
        </Link>
      </div>
    </details>
  );
}
