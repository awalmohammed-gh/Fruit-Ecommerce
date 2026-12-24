/**
 * DeliveryPanel: everything about the chosen delivery: its five steps, where to collect it and where to take it, the
 * items with their prices, the money to collect, and the next step. Module: pages/delivery/deliveries; used by
 * DeliveryList. Props: delivery, actions (useDeliveryActions), onBack (phones: back to the queue).
 *
 * The prices are the customer's own receipt, so the rider can answer "what am I paying for?". GreenFarm's own orders are
 * collected at the store (its address is a public setting); another seller's address comes with the delivery.
 * Once a delivery is finished the server stops sending the customer and the pickup, so only the items and payment stay.
 */
import { Link } from "react-router-dom";
import { SiWhatsapp } from "@icons-pack/react-simple-icons";
import {
  ArrowLeft, ArrowRight, BadgeCheck, CircleCheck, Info, MapPin, MessageSquareText, Package, Phone, Store, TriangleAlert, UserRound, Wallet, X,
} from "lucide-react";
import StoreIcon from "../../../components/brand/StoreIcon";
import { MomoStatus, PrimaryAction } from "../../../components/Delivery/DeliveryCard";
import DeliverySteps from "../../../components/Delivery/DeliverySteps";
import DirectionsButton from "../../../components/Delivery/DirectionsButton";
import type { useDeliveryActions } from "../../../components/Delivery/useDeliveryActions";
import type { PartnerDelivery } from "../../../frontApisRoute/delivery";
import { useStoreContact } from "../../../hooks/useSiteContent";
import { addressWords, cedis, deliveryStatusLabel, deliveryTone, shortDate, time } from "../../../utils/delivery";
import { itemCount, toCollect } from "../../../utils/deliveryQueue";
import { payIn, paymentText } from "../../../utils/doorPayment";
import { sizedImage, whatsappLink } from "../../../utils/links";
import { groupStops, routePlaces, sellerOf } from "../../../utils/riderRun";
import { tripLine, tripOf } from "./trip";
import styles from "../DeliveryList.module.css";

type Actions = ReturnType<typeof useDeliveryActions>;
type Order = NonNullable<PartnerDelivery["order"]>;
/** Items listed here; a longer order is complete on its own page. */
const ITEMS_SHOWN = 6;

const phoneHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

/** The address in words, then what helps to find it. */
function Place({ address, gps, hint, missing }: { address: string; gps: string; hint: string; missing: string }) {
  return (
    <div className={styles.line}><MapPin aria-hidden="true" />
      <div>
        <p>{address || missing}</p>
        {gps && <p className={styles.quiet}>GhanaPost GPS <b>{gps}</b></p>}
        {hint && <p className={styles.quiet}>{hint}</p>}
      </div>
    </div>
  );
}

function Pickup({ delivery, order }: { delivery: PartnerDelivery; order: Order }) {
  const store = useStoreContact();
  const { pickup } = order;
  const name = sellerOf(delivery);
  const ownStore = !pickup && name === "GreenFarm";
  const phone = pickup ? pickup.phone : ownStore ? store.phone : "";
  const address = pickup ? addressWords({ ...pickup, line1: pickup.address }) : ownStore ? store.address : "";
  const waiting = delivery.status === "Assigned" || delivery.status === "Accepted";
  return (
    <section className={styles.place} data-kind="pickup" aria-labelledby="pickup-heading">
      <header><Store aria-hidden="true" /><h3 id="pickup-heading">Pickup Details (Vendor)</h3>
        <span className={styles.chip} data-tone="green">{waiting ? "Collect Items" : <><CircleCheck aria-hidden="true" />Collected</>}</span></header>
      <div className={styles.placeBody}>
        <div className={styles.seller}>
          <span className={styles.sellerPicture}>
            {pickup?.logo ? <img src={sizedImage(pickup.logo, 128)} alt="" width={56} height={56} /> : ownStore ? <StoreIcon size={36} /> : <Store aria-hidden="true" />}
          </span>
          <div>
            <p className={styles.name}>{name}{ownStore && <small> (Official Store)</small>}
              {(ownStore || pickup?.verified) && <BadgeCheck role="img" aria-label={ownStore ? "Official GreenFarm store" : "Verified vendor"} />}</p>
            {phone && <a className={styles.phone} href={phoneHref(phone)}><Phone aria-hidden="true" />{phone}</a>}
          </div>
        </div>
        <Place address={address} gps={pickup?.digitalAddress ?? ""} hint={pickup?.directions ?? ""} missing="Ask GreenFarm where to collect it" />
        <p className={styles.note} data-tone="green"><Info aria-hidden="true" />{waiting
          ? <span>Pick up the packed items and give order number <b>#{order.number}</b> at the store.</span>
          : <span>You have collected the items for order <b>#{order.number}</b>.</span>}</p>
        <DirectionsButton kind="Pickup" name={name} address={address} className={styles.outline} />
      </div>
    </section>
  );
}

function DropOff({ order }: { order: Order }) {
  const { recipient, address } = order;
  const words = addressWords(address);
  return (
    <section className={styles.place} data-kind="drop-off" aria-labelledby="drop-off-heading">
      <header><UserRound aria-hidden="true" /><h3 id="drop-off-heading">Drop-off Details (Customer)</h3></header>
      <div className={styles.placeBody}>
        <div className={styles.customer}>
          <div><p className={styles.name}>{recipient.name}</p>{recipient.phone && <p className={styles.number}>{recipient.phone}</p>}</div>
          {recipient.phone && <>
            <a className={styles.call} href={phoneHref(recipient.phone)} aria-label={`Call ${recipient.name}`}><Phone aria-hidden="true" /></a>
            <a className={styles.whatsapp} href={whatsappLink(recipient.phone)} target="_blank" rel="noopener noreferrer" aria-label={`Message ${recipient.name} on WhatsApp`}><SiWhatsapp aria-hidden="true" /></a>
          </>}
        </div>
        <Place address={words} gps={address.digitalAddress} hint={address.landmark} missing="Ask the customer for their address" />
        {order.deliveryInstructions && <p className={styles.note} data-tone="amber"><MessageSquareText aria-hidden="true" /><span>{order.deliveryInstructions}</span></p>}
        <DirectionsButton kind="Drop-off" name={recipient.name} address={words} className={styles.outline} />
      </div>
    </section>
  );
}

function Items({ delivery, order, detailsPath }: { delivery: PartnerDelivery; order: Order; detailsPath: string }) {
  const more = order.items.length - ITEMS_SHOWN;
  const extras = [["Delivery fee", order.deliveryFee], ["Tax", order.tax]] as const;
  return (
    <section className={styles.box} aria-labelledby="items-heading">
      <header><Package aria-hidden="true" /><h3 id="items-heading">Order Items ({itemCount(delivery)})</h3>
        <Link to={detailsPath}>View full order<ArrowRight aria-hidden="true" /></Link></header>
      <ul className={styles.items}>
        {order.items.slice(0, ITEMS_SHOWN).map((item, index) => (
          <li key={index}>
            {item.image ? <img src={sizedImage(item.image, 128)} alt="" width={56} height={42} loading="lazy" decoding="async" /> : <span aria-hidden="true"><Package /></span>}
            <p><strong>{item.name}</strong><span>{item.unit} × {item.quantity}</span></p>
            <b>{cedis(item.price * item.quantity)}</b>
          </li>
        ))}
      </ul>
      {more > 0 && <p className={styles.quiet}>And {more} more in the full order.</p>}
      <dl className={styles.sums}>
        {extras.map(([label, amount]) => amount > 0 && <div key={label}><dt>{label}</dt><dd>{cedis(amount)}</dd></div>)}
        <div><dt>Order total</dt><dd>{cedis(order.total)}</dd></div>
      </dl>
    </section>
  );
}

function Payment({ delivery, order, actions }: { delivery: PartnerDelivery; order: Order; actions: Actions }) {
  const trip = tripOf(order);
  const due = toCollect(delivery);
  const finished = delivery.completedAt !== null;
  const collect = due > 0 && !finished;
  const ways = payIn(Boolean(order.mobileMoney || order.momoOnline));
  return (
    <section className={styles.box} aria-labelledby="payment-heading">
      <header><Wallet aria-hidden="true" /><h3 id="payment-heading">Payment Information</h3></header>
      <dl className={styles.payment}>
        <div><dt>Payment method</dt><dd className={styles.chip} data-tone={order.isPaid ? "green" : "amber"}>{paymentText(order)}</dd></div>
        {order.payment?.reference && <div><dt>Transaction ID</dt><dd>{order.payment.reference}</dd></div>}
        <div><dt>{collect ? "Amount to collect" : order.isPaid ? "Amount paid" : "Order total"}</dt><dd className={styles.amount}>{cedis(collect ? due : order.total)}</dd></div>
      </dl>
      {collect && !order.momoPending && <p className={styles.note} data-tone="amber"><Info aria-hidden="true" />
        <span>Collect {cedis(due)} {trip ? `once, for all ${trip.parts.length} parts,` : ""} from the customer {ways} on delivery and confirm the payment in the app.</span></p>}
      <MomoStatus delivery={delivery} actions={actions} />
    </section>
  );
}

/** Phones: the road to where the rider goes now, in the row of buttons that is always in reach. */
function PhoneDirections({ delivery }: { delivery: PartnerDelivery }) {
  const { address } = useStoreContact();
  const places = routePlaces(groupStops([delivery])[0]!, address);
  const goTo = delivery.status === "Assigned" || delivery.status === "Accepted" ? places[0]! : places.at(-1)!;
  return <DirectionsButton kind={goTo.kind} name={goTo.name} address={goTo.address} className={styles.directions}>Directions</DirectionsButton>;
}

export default function DeliveryPanel({ delivery, actions, onBack }: { delivery: PartnerDelivery; actions: Actions; onBack: () => void }) {
  const { order, status } = delivery;
  const isNew = status === "Assigned";
  const finished = delivery.completedAt !== null;
  const trip = tripOf(order);
  return (
    <>
      <button type="button" className={styles.back} onClick={onBack}><ArrowLeft aria-hidden="true" />Back to the queue</button>
      <header className={styles.panelHead}>
        <div><h2>{order ? `Order #${order.number}` : "Delivery"}</h2><p>{finished ? "Delivered" : "Assigned to you"} at {time(delivery.completedAt ?? delivery.assignedAt)}, {shortDate(delivery.completedAt ?? delivery.assignedAt)}</p></div>
        <span className={`${styles.badge} ${styles.badgeLarge}`} data-tone={deliveryTone(status)}><Package aria-hidden="true" />{deliveryStatusLabel(status)}</span>
      </header>
      <DeliverySteps status={status} className={styles.steps} />
      {!order ? <p className={styles.quiet}>The order information is unavailable. Call GreenFarm.</p> : <>
        {trip && <p className={styles.tripNote}>{tripLine(order)}: {trip.parts.map((part) => `${part.seller} (#${part.number})`).join(", ")}</p>}
        {delivery.notes && <p className={styles.note} data-tone="amber"><TriangleAlert aria-hidden="true" /><span><b>From GreenFarm:</b> {delivery.notes}</span></p>}
        <div className={styles.grid} data-collected={status === "Picked Up" || status === "On The Way" || undefined}>
          {!finished && <><Pickup delivery={delivery} order={order} /><DropOff order={order} /></>}
          <Items delivery={delivery} order={order} detailsPath={`/delivery-partner/deliveries/${encodeURIComponent(delivery._id)}`} />
          <Payment delivery={delivery} order={order} actions={actions} />
        </div>
        {!finished && <div className={styles.actions}>
          <PrimaryAction delivery={delivery} actions={actions} className={styles.primary} />
          <PhoneDirections delivery={delivery} />
          <button type="button" className={styles.danger} disabled={actions.working !== null} onClick={() => (isNew ? actions.decline(delivery) : actions.fail(delivery))}>
            {isNew ? <><X aria-hidden="true" />Decline Delivery</> : <><TriangleAlert aria-hidden="true" />Report a Problem</>}
          </button>
        </div>}
      </>}
    </>
  );
}
