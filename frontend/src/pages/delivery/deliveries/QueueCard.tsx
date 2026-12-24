/**
 * QueueCard: one delivery in the rider's queue: who and where, photos of what to carry, the money and the status.
 * Module: pages/delivery/deliveries; used by DeliveryList. Props: delivery, selected, onSelect.
 * A finished delivery no longer names its customer (the server stops sending them), so it says when it was delivered.
 */
import { ChevronRight, MapPin, ShoppingBasket } from "lucide-react";
import type { PartnerDelivery } from "../../../frontApisRoute/delivery";
import { cedis, deliveryStatusLabel, deliveryTone, shortDate, time } from "../../../utils/delivery";
import { itemCount, toCollect } from "../../../utils/deliveryQueue";
import { paymentText } from "../../../utils/doorPayment";
import { sizedImage } from "../../../utils/links";
import { tripLine, tripOf } from "./trip";
import styles from "../DeliveryList.module.css";

const PHOTOS = 3;

export default function QueueCard({ delivery, selected, onSelect }: { delivery: PartnerDelivery; selected: boolean; onSelect: () => void }) {
  const { order, status } = delivery;
  const trip = tripOf(order);
  const place = order && [order.address.line1, order.address.city].filter(Boolean).join(", ");
  const items = order?.items ?? [];
  const count = itemCount(delivery);
  return (
    <li>
      <button type="button" className={styles.card} aria-pressed={selected} onClick={onSelect}>
        <span className={styles.basket} aria-hidden="true"><ShoppingBasket /></span>
        <span className={styles.cardWho}>
          <span className={styles.cardTitle}><strong>{order ? `Order #${order.number}` : "Delivery"}</strong>
            <span className={styles.badge} data-tone={deliveryTone(status)}>{deliveryStatusLabel(status)}</span></span>
          {order?.recipient.name && <span>{order.recipient.name}</span>}
          {place && <span className={styles.cardPlace}><MapPin aria-hidden="true" /><span>{place}</span></span>}
          {delivery.completedAt && <span>{shortDate(delivery.completedAt)} at {time(delivery.completedAt)}</span>}
        </span>
        {trip && <span className={styles.tripNote}>{tripLine(order)}</span>}
        <span className={styles.cardFoot}>
          {items.slice(0, PHOTOS).map((item, index) => item.image && <img key={index} src={sizedImage(item.image, 96)} alt="" width={48} height={48} loading="lazy" decoding="async" />)}
          {items.length > PHOTOS && <span aria-hidden="true">+{items.length - PHOTOS}</span>}
          <span className="sr-only">{count} {count === 1 ? "item" : "items"}</span>
          {order && <span className={styles.cardMoney}>
            <strong>{cedis(toCollect(delivery) || order.total)}</strong>
            <span className={styles.payChip}>{trip && !order.isPaid ? `For all ${trip.parts.length} parts` : paymentText(order)}</span>
          </span>}
          <ChevronRight className={styles.cardArrow} aria-hidden="true" />
        </span>
      </button>
    </li>
  );
}
