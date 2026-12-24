/**
 * NewStops: deliveries GreenFarm has given the rider that wait for a yes or no. Module: pages/delivery/dashboard.
 * Each says from where to where, how much there is to carry and what to collect, with Accept and Decline right there.
 * Accepting or declining one answers for every seller's part of that customer's order, as the server does.
 * Props: stops (utils/riderRun.ts planRun), actions (useDeliveryActions).
 */
import { Link } from "react-router-dom";
import { Package, LoaderCircle } from "lucide-react";
import { cedis } from "../../../utils/delivery";
import { TO_ACCEPT_FILTER } from "../../../utils/navBadges";
import { sellerList } from "../../../utils/oneCheckout";
import { customerOf, itemsIn, moneyAtDoor, sellerOf, whenWords, type Stop } from "../../../utils/riderRun";
import type { Actions } from "./CurrentStop";
import styles from "../DeliveryDashboard.module.css";

const SHOWN = 5;

function NewStop({ stop, actions }: { stop: Stop; actions: Actions }) {
  const { next, parts } = stop;
  const busy = actions.working === next._id;
  const address = next.order?.address;
  const customer = customerOf(stop);
  const count = itemsIn(stop).reduce((sum, item) => sum + item.quantity, 0);
  const due = moneyAtDoor(stop);
  return (
    <li className={styles.newStop}>
      <div className={styles.newWhere}>
        <Link to={`/delivery-partner/deliveries/${next._id}`}>{parts.length === 1 ? "Order" : "Orders"} {parts.map((part) => `#${part.order?.number ?? "—"}`).join(" + ")}</Link>
        <p>{customer}</p>
        <p>{address ? [address.line1, address.city].filter(Boolean).join(", ") : "Open it for the details"}</p>
        <p className={styles.quiet}>From {sellerList(parts.map(sellerOf))}, given to you {whenWords(next.assignedAt)}</p>
      </div>
      <p className={styles.newLoad}><strong>{due ? cedis(due) : "Paid"}</strong><span>{count} {count === 1 ? "item" : "items"}</span></p>
      <div className={styles.answer}>
        <button type="button" data-main onClick={() => actions.next(next)} disabled={busy} aria-label={`Accept the delivery to ${customer}`}>
          {busy && <LoaderCircle className="animate-spin" aria-hidden="true" />}Accept
        </button>
        <button type="button" onClick={() => actions.decline(next)} disabled={busy} aria-label={`Decline the delivery to ${customer}`}>Decline</button>
      </div>
    </li>
  );
}

export default function NewStops({ stops, actions }: { stops: Stop[]; actions: Actions }) {
  return (
    <section className={styles.panel} aria-labelledby="new-heading">
      <div className={styles.panelHead}>
        <Package size={23} /><h2 id="new-heading">New Delivery Requests</h2>
        <span className={styles.count}>{stops.reduce((sum, stop) => sum + stop.parts.length, 0)}</span>
        <Link className={styles.allRequests} to={`/delivery-partner/deliveries?${TO_ACCEPT_FILTER}`}>View all requests →</Link>
      </div>
      {!stops.length && <p className={styles.quiet}>No requests waiting for your response.</p>}
      <ul className={styles.newList}>
        {stops.slice(0, SHOWN).map((stop) => <NewStop key={stop.id} stop={stop} actions={actions} />)}
      </ul>
    </section>
  );
}
