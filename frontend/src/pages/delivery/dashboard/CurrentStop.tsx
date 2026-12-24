/**
 * CurrentStop: the stop the rider is working on, as a job sheet. Module: pages/delivery/dashboard.
 *
 * The green head says the one thing to do now. Below it: the delivery's five steps; the route, with every seller to
 * collect from and the customer; their addresses; the route on a map (RouteMap); the items and what to collect at the
 * door; notes; and the one button that moves the stop forward, with Get directions beside it, so on a phone both stay in reach at
 * the bottom of the screen. The phone call, reporting a problem and the full details come last.
 * Props: stop (utils/riderRun.ts), actions (useDeliveryActions). Customer details come from the server only while the
 * delivery is the rider's own current work.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { MapPin, Package, Store, Check, ChevronRight, MessageSquareText, Phone, TriangleAlert } from "lucide-react";
import { MomoStatus, PrimaryAction } from "../../../components/Delivery/DeliveryCard";
import type { useDeliveryActions } from "../../../components/Delivery/useDeliveryActions";
import DeliverySteps from "../../../components/Delivery/DeliverySteps";
import DirectionsButton from "../../../components/Delivery/DirectionsButton";
import { useStoreContact } from "../../../hooks/useSiteContent";
import { cedis } from "../../../utils/delivery";
import { customerOf, firstName, itemsIn, moneyAtDoor, reachedAt, routePlaces, sellerOf, stopTask, whenWords, type Stop } from "../../../utils/riderRun";
import RouteMap from "./RouteMap";
import styles from "../DeliveryDashboard.module.css";

export type Actions = ReturnType<typeof useDeliveryActions>;

/** One place on the route. `state`: done, now (go here next), later, or missing (a part the rider doesn't have). */
function RouteStop({ state, name, children }: { state: "done" | "now" | "later" | "missing"; name: string; children: ReactNode }) {
  return (
    <li data-state={state} aria-current={state === "now" ? "step" : undefined}>
      <span className={styles.marker} aria-hidden="true">{state === "done" ? <Check /> : state === "missing" ? "!" : null}</span>
      <div><strong>{name}</strong><span>{children}</span></div>
    </li>
  );
}

export default function CurrentStop({ stop, actions }: { stop: Stop; actions: Actions }) {
  const storeAddress = useStoreContact().address;
  const { next, parts, missing } = stop;
  const { order } = next;
  const task = stopTask(stop);
  const customer = customerOf(stop);
  const atSeller = task.kind === "collect" || task.kind === "accept";
  const busy = actions.working === next._id;
  // A long shop name is already in the heading; the button stays one line on a phone.
  const seller = sellerOf(next);
  const pickedUp = seller.length <= 20 ? `Picked up from ${seller}` : "Picked up";

  const places = routePlaces(stop, storeAddress);
  // Where to go for this step: the seller while collecting, then the customer.
  const goTo = places.find((place) => place.id === (atSeller ? next._id : stop.id) && place.kind === (atSeller ? "Pickup" : "Drop-off"));
  const phone = atSeller ? task.pickup?.phone : order?.recipient.phone;
  const setOff = parts.every((part) => part.status === "On The Way") ? reachedAt(next, "On The Way") : null;

  const due = moneyAtDoor(stop);
  const items = itemsIn(stop);
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  const notes = [...new Set(parts.map((part) => part.notes).filter(Boolean))];

  return (
    <article className={styles.stop} aria-labelledby="stop-task">
      <header className={styles.stopHead}>
        <Package size={28} /><div><h2 id="stop-task">Active Delivery</h2><p>{task.title}</p></div>
        <span className={styles.orderRef}>{parts.map(part => `#${part.order?.number ?? "—"}`).join(" + ")}</span>
      </header>

      <div className={styles.stopBody}>
        <DeliverySteps status={next.status} />
        <div className={styles.itinerary}>
        <ol className={styles.route} aria-label="Route for this delivery">
          {parts.map((part) => {
            const collected = reachedAt(part, "Picked Up");
            return (
              <RouteStop key={part._id} name={`Pickup · ${sellerOf(part)}`} state={collected ? "done" : part === next ? "now" : "later"}>
                {collected ? `Collected ${whenWords(collected)}` : part === next ? "Collect here now" : "Collect after that"}
              </RouteStop>
            );
          })}
          {missing.map((part) => <RouteStop key={part._id} name={part.seller} state="missing">Part #{part.number} isn't with you: call GreenFarm</RouteStop>)}
          <RouteStop name={`Drop-off · ${customer}`} state={atSeller || missing.length ? "later" : "now"}>{setOff ? `Set off ${whenWords(setOff)}` : atSeller || missing.length ? "Deliver here after that" : "Deliver here now"}</RouteStop>
        </ol>
          <section className={styles.places} aria-label="Pickup and drop-off addresses">
            {places.map((place) => <div key={place.kind + place.id} data-now={place === goTo}>
              {place.kind === "Pickup" ? <Store aria-hidden="true" /> : <MapPin aria-hidden="true" />}
              <p>
                <strong>{place.kind} address{places.length > 2 && place.kind === "Pickup" && ` · ${place.name}`}</strong>
                <span>{place.address || "Not given: call GreenFarm"}</span>
                {place.gps && <small>GPS {place.gps}</small>}
                {place.hint && <small>{place.hint}</small>}
              </p>
            </div>)}
          </section>
          <RouteMap places={places} goTo={goTo} customer={customer} />
        </div>

        <dl className={styles.door}>
          <div>
            <dt>Payment · Amount to collect</dt>
            {/* Unpaid parts are paid together, once. */}
            <dd data-paid={due === 0}>{due ? cedis(due) : "Paid"}</dd>
            <dd className={styles.doorNote}>{due ? next.order?.momoOnline || next.order?.mobileMoney ? "Cash or mobile money, taken once" : "In cash, taken once" : "Take no money"}</dd>
          </div>
          <div>
            <dt>Order items ({count})</dt>
            <dd className={styles.itemList}>{items.slice(0, 4).map((item, i) => <span key={i} title={item.name}>{item.image && <img src={item.image} alt="" loading="lazy" />}<small>{item.quantity} × {item.name}</small></span>)}{items.length > 4 && <span>+{items.length - 4}</span>}</dd>
          </div>
        </dl>

        {(order?.deliveryInstructions || notes.length > 0) && <div className={styles.note}>
          <MessageSquareText aria-hidden="true" />
          <div>
            {order?.deliveryInstructions && <p><strong>{firstName(customer)}:</strong> {order.deliveryInstructions}</p>}
            {notes.map((note) => <p key={note}><strong>GreenFarm:</strong> {note}</p>)}
          </div>
        </div>}

        <MomoStatus delivery={next} actions={actions} />
        <div className={styles.act}>
          <PrimaryAction delivery={next} actions={actions} className={styles.primary} label={task.kind === "collect" ? pickedUp : undefined} />
          {goTo && <DirectionsButton kind={goTo.kind} name={goTo.name} address={goTo.address} className={styles.directions} />}
        </div>
        <footer className={styles.stopFoot}>
          {phone && <a href={`tel:${phone}`}><Phone />Contact {atSeller ? "seller" : "customer"}</a>}
          <button type="button" onClick={() => (next.status === "Assigned" ? actions.decline(next) : actions.fail(next))} disabled={busy}><TriangleAlert aria-hidden="true" />{next.status === "Assigned" ? "Decline" : "Report a problem"}</button>
          <Link to={`/delivery-partner/deliveries/${next._id}`}>Full details<ChevronRight aria-hidden="true" /></Link>
        </footer>
      </div>
    </article>
  );
}
