/**
 * CurrentStop: the stop the rider is working on, as a job sheet. Module: pages/delivery/dashboard.
 *
 * The green head says the one thing to do now and where: collect from a seller (with the seller's address, directions
 * and phone), then the customer's door. Below it the route: every seller to collect from and the customer, with what is
 * done and when; what to collect at the door; notes; and the one button that moves the stop forward, which stays in
 * reach at the bottom of a phone's screen.
 * Props: stop (utils/riderRun.ts), actions (useDeliveryActions), location (useLocationShare). Customer details come from
 * the server only while the delivery is the rider's own current work.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronRight, MessageSquareText, Navigation, Phone, TriangleAlert } from "lucide-react";
import { MomoStatus, PrimaryAction } from "../../../components/Delivery/DeliveryCard";
import type { useDeliveryActions } from "../../../components/Delivery/useDeliveryActions";
import type { useLocationShare } from "../../../components/Delivery/useLocationShare";
import { cedis, deliveryDirections } from "../../../utils/delivery";
import { customerOf, firstName, itemsIn, moneyAtDoor, reachedAt, sellerOf, stopTask, whenWords, type Stop } from "../../../utils/riderRun";
import styles from "../DeliveryDashboard.module.css";

export type Actions = ReturnType<typeof useDeliveryActions>;
interface Place { line1: string; line2?: string; city: string; region: string; digitalAddress: string; landmark?: string }
const joined = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(", ");

/** One place on the route. `state`: done, now (go here next), later, or missing (a part the rider doesn't have). */
function RouteStop({ state, name, children }: { state: "done" | "now" | "later" | "missing"; name: string; children: ReactNode }) {
  return (
    <li data-state={state} aria-current={state === "now" ? "step" : undefined}>
      <span className={styles.marker} aria-hidden="true">{state === "done" ? <Check /> : state === "missing" ? "!" : null}</span>
      <div><strong>{name}</strong><span>{children}</span></div>
    </li>
  );
}

export default function CurrentStop({ stop, actions, location }: { stop: Stop; actions: Actions; location: ReturnType<typeof useLocationShare> }) {
  const { next, parts, missing } = stop;
  const { order } = next;
  const task = stopTask(stop);
  const customer = customerOf(stop);
  const atSeller = task.kind === "collect" || task.kind === "accept";
  const busy = actions.working === next._id;
  // A long shop name is already in the heading; the button stays one line on a phone.
  const seller = sellerOf(next);
  const pickedUp = seller.length <= 20 ? `Picked up from ${seller}` : "Picked up";

  // Where to go for this step: the seller while collecting, then the customer. GreenFarm's own goods have no address here.
  const place: Place | null = atSeller
    ? task.pickup && { line1: task.pickup.address, city: task.pickup.city, region: task.pickup.region, digitalAddress: task.pickup.digitalAddress }
    : order?.address ?? null;
  const placeText = place ? joined(place.line1, place.line2, place.city, place.region) : "";
  const hint = atSeller ? task.pickup?.directions : order?.address.landmark;
  const phone = atSeller ? task.pickup?.phone : order?.recipient.phone;
  const setOff = parts.every((part) => part.status === "On The Way") ? reachedAt(next, "On The Way") : null;

  const due = moneyAtDoor(stop);
  const items = itemsIn(stop);
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  const notes = [...new Set(parts.map((part) => part.notes).filter(Boolean))];

  return (
    <article className={styles.stop} aria-labelledby="stop-task">
      <header className={styles.stopHead}>
        <p className={styles.stopMeta}>
          <span>{parts.map((part) => `#${part.order?.number ?? ""}`).join(" + ")}</span>
          <span>{setOff ? `Set off ${whenWords(setOff)}` : `Given to you ${whenWords(next.assignedAt)}`}</span>
        </p>
        <h2 id="stop-task">{task.title}</h2>
        <p className={styles.stopPlace}>{placeText || (atSeller ? seller === "GreenFarm" ? "At the GreenFarm store" : "Ask the seller for their address" : "Address not given: call the customer")}</p>
        {(place?.digitalAddress || hint) && <p className={styles.stopHint}>
          {place?.digitalAddress && <span>GPS {place.digitalAddress}</span>}
          {hint && <span>{hint}</span>}
        </p>}
        <div className={styles.headLinks}>
          {place && placeText && <a href={deliveryDirections({ line2: "", landmark: "", ...place })} target="_blank" rel="noopener noreferrer"><Navigation aria-hidden="true" />Directions</a>}
          {phone && <a href={`tel:${phone}`}><Phone aria-hidden="true" />Call {atSeller ? "seller" : firstName(customer)}</a>}
        </div>
      </header>

      <div className={styles.stopBody}>
        <ol className={styles.route} aria-label="Route for this delivery">
          {parts.map((part) => {
            const collected = reachedAt(part, "Picked Up");
            return (
              <RouteStop key={part._id} name={sellerOf(part)} state={collected ? "done" : part === next ? "now" : "later"}>
                {collected ? `Collected ${whenWords(collected)}` : part === next ? "Collect here now" : "Collect after that"}
              </RouteStop>
            );
          })}
          {missing.map((part) => <RouteStop key={part._id} name={part.seller} state="missing">Part #{part.number} isn't with you: call GreenFarm</RouteStop>)}
          <RouteStop name={customer} state={atSeller || missing.length ? "later" : "now"}>{order ? joined(order.address.line1, order.address.city) : "The customer"}</RouteStop>
        </ol>

        <dl className={styles.door}>
          <div>
            <dt>At the door</dt>
            {/* Unpaid parts are paid together, once. */}
            <dd data-paid={due === 0}>{due ? cedis(due) : "Paid"}</dd>
            <dd className={styles.doorNote}>{due ? next.order?.momoOnline || next.order?.mobileMoney ? "Cash or mobile money, taken once" : "In cash, taken once" : "Take no money"}</dd>
          </div>
          <div>
            <dt>{count} {count === 1 ? "item" : "items"}</dt>
            <dd className={styles.itemList}>{items.slice(0, 4).map((item) => `${item.quantity} × ${item.name}`).join(", ")}{items.length > 4 && ` and ${items.length - 4} more`}</dd>
          </div>
        </dl>

        {(order?.deliveryInstructions || notes.length > 0) && <div className={styles.note}>
          <MessageSquareText aria-hidden="true" />
          <div>
            {order?.deliveryInstructions && <p><strong>{firstName(customer)}:</strong> {order.deliveryInstructions}</p>}
            {notes.map((note) => <p key={note}><strong>GreenFarm:</strong> {note}</p>)}
          </div>
        </div>}

        {location.available && <div className={styles.live}>
          <div>
            <strong id="live-location">Live location</strong>
            <span>{location.sharing ? "Customers you carry orders for can see you on the map" : "Let the customer follow you on the map"}</span>
          </div>
          <button type="button" role="switch" aria-checked={location.sharing} aria-labelledby="live-location" className={styles.switch} onClick={location.toggle} />
        </div>}

        <MomoStatus delivery={next} actions={actions} />
        <div className={styles.act}>
          <PrimaryAction delivery={next} actions={actions} className={styles.primary} label={task.kind === "collect" ? pickedUp : undefined} />
        </div>
        <footer className={styles.stopFoot}>
          <button type="button" onClick={() => (next.status === "Assigned" ? actions.decline(next) : actions.fail(next))} disabled={busy}><TriangleAlert aria-hidden="true" />{next.status === "Assigned" ? "Decline" : "Report a problem"}</button>
          <Link to={`/delivery-partner/deliveries/${next._id}`}>Full details<ChevronRight aria-hidden="true" /></Link>
        </footer>
      </div>
    </article>
  );
}
