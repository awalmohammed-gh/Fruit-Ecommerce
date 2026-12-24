/**
 * HistoryRow: one finished delivery. Closed it says what, when and how much; opened it shows every step with its time,
 * the items and the payment. Module: pages/delivery/history; used by DeliveryHistory. Props: delivery.
 * It never names the customer: the server stops sending them once a delivery has ended.
 */
import { Check, ChevronDown, Minus, ShoppingBasket, X } from "lucide-react";
import type { PartnerDelivery } from "../../../frontApisRoute/delivery";
import { cedis, deliveryStatusLabel, deliveryTone, shortDate, time } from "../../../utils/delivery";
import { itemCount } from "../../../utils/deliveryQueue";
import { paymentText } from "../../../utils/doorPayment";
import { sizedImage } from "../../../utils/links";
import { CLOSED_NOTE, lengthWords, minutesToDoor } from "../../../utils/riderHistory";
import styles from "../DeliveryHistory.module.css";

const ICONS = { done: Check, problem: X, closed: Minus };
const PAID_WITH = { cash: "Cash", "mobile-money": "Mobile money" };

export default function HistoryRow({ delivery }: { delivery: PartnerDelivery }) {
  const { order, status, failureReason } = delivery;
  const ended = delivery.completedAt ?? delivery.assignedAt;
  const delivered = status === "Delivered";
  const tone = status === "Declined" ? "closed" : deliveryTone(status);
  const Icon = ICONS[tone as keyof typeof ICONS] ?? Minus;
  const minutes = minutesToDoor(delivery);
  const items = order?.items ?? [];
  const count = itemCount(delivery);
  // Steps of another day also say which day.
  const when = (at: string) => (at.slice(0, 10) === ended.slice(0, 10) ? time(at) : `${shortDate(at)}, ${time(at)}`);
  return (
    <details className={styles.row}>
      <summary>
        <span className={styles.disc} data-tone={tone} aria-hidden="true"><Icon /></span>
        <span className={styles.what}>
          <strong>{order ? `Order #${order.number}` : "Delivery"}</strong>
          <span>{failureReason || CLOSED_NOTE[status] || items.map(({ name }) => name).join(", ")}</span>
        </span>
        <span className={styles.when}>
          <b data-tone={tone}>{deliveryStatusLabel(status)}</b>
          <span>{time(ended)}{minutes !== null && <span className={styles.length}> · {lengthWords(minutes)}</span>}</span>
        </span>
        {delivered && order && <span className={styles.money}>
          <strong>{cedis(order.total)}</strong>
          <span>{order.payment ? PAID_WITH[order.payment.method] : "Paid"}</span>
        </span>}
        <ChevronDown className={styles.arrow} aria-hidden="true" />
      </summary>

      <div className={styles.more}>
        <section aria-label="Steps">
          <h4>Steps</h4>
          <ol className={styles.steps}>
            {delivery.history.map((step, index) => <li key={index} data-tone={index === delivery.history.length - 1 ? tone : undefined}>
              <span>{deliveryStatusLabel(step.status)}{step.note && <small>{step.note}</small>}</span><time dateTime={step.at}>{when(step.at)}</time>
            </li>)}
          </ol>
          {minutes !== null && <p className={styles.quiet}>{lengthWords(minutes)} from pickup to the customer's door.</p>}
        </section>

        {order && <section aria-label="Items">
          <h4>{count} {count === 1 ? "item" : "items"}</h4>
          <ul className={styles.items}>
            {items.map((item, index) => <li key={index}>
              {item.image ? <img src={sizedImage(item.image, 96)} alt="" width={40} height={40} loading="lazy" decoding="async" /> : <i aria-hidden="true"><ShoppingBasket /></i>}
              <span>{item.name}<small>{item.quantity} × {item.unit}</small></span>
              <b>{cedis(item.price * item.quantity)}</b>
            </li>)}
          </ul>
        </section>}

        {delivered && order && <section aria-label="Payment">
          <h4>Payment</h4>
          <dl className={styles.payment}>
            {order.deliveryFee > 0 && <div><dt>Delivery fee</dt><dd>{cedis(order.deliveryFee)}</dd></div>}
            {order.tax > 0 && <div><dt>Tax</dt><dd>{cedis(order.tax)}</dd></div>}
            <div><dt>{paymentText(order)}</dt><dd>{cedis(order.total)}</dd></div>
            {order.payment?.reference && <div><dt>Transaction ID</dt><dd>{order.payment.reference}</dd></div>}
            {order.earned != null && <div data-earned=""><dt>You earned</dt><dd>{cedis(order.earned)}</dd></div>}
          </dl>
        </section>}
      </div>
    </details>
  );
}
