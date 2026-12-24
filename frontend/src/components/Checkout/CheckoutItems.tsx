/**
 * CheckoutItems: what is being bought, delivery by delivery. Module: components/Checkout; used by pages/Checkout.tsx.
 *
 * Most orders come in one delivery and are one plain list. Goods collected in different regions, and pre-orders, come
 * separately: each delivery is then titled, with what the shopper pays when it arrives (utils/oneCheckout.ts
 * deliveryPlan). Sellers aren't named, as in the cart.
 * Props: quote (the server's prices; null until they are in), calculating (they are being worked out again), noAddress
 * (delivery can't be worked out yet).
 */
import { CalendarClock, Truck } from "lucide-react";
import { Link } from "react-router-dom";
import type { OneQuote } from "../../frontApisRoute/checkout";
import { sizedImage } from "../../utils/links";
import { deliveryPlan } from "../../utils/oneCheckout";
import { lineKey } from "../../utils/sellingOptions";
import { money } from "../cart/cartShared";
import CheckoutCard from "./CheckoutCard";

export default function CheckoutItems({ quote, calculating, noAddress }: { quote: OneQuote | null; calculating: boolean; noAddress: boolean }) {
  const plan = quote ? deliveryPlan(quote) : [];
  return (
    <CheckoutCard number={2} title="Your items" action={<Link to="/cart" className="checkout-link">Edit cart</Link>}>
      {!quote && <p role="status">{calculating ? "Checking prices and delivery…" : "Prices aren't available right now."}</p>}
      {plan.map((delivery) => (
        <section key={delivery.key} className="checkout-delivery" aria-label={delivery.title} aria-busy={calculating}>
          {plan.length > 1 && <h3>{delivery.title}</h3>}
          <ul>
            {delivery.items.map((line) => (
              <li key={lineKey({ product: { _id: line.product }, variant: line.variant })}>
                <img src={sizedImage(line.image, 120)} alt="" width={56} height={56} />
                <span><strong>{line.name}</strong><span>{line.unit} · Qty {line.quantity}</span></span>
                <b>{money(line.lineTotal)}</b>
              </li>
            ))}
          </ul>
          <p className="checkout-how">
            {delivery.preorder ? <CalendarClock aria-hidden="true" /> : <Truck aria-hidden="true" />}
            <span>
              {delivery.how}
              {!noAddress && plan.length > 1 && <> <strong>Pay {money(delivery.due)}</strong> when it arrives, with {delivery.fee ? `${money(delivery.fee)} delivery` : "free delivery"}{delivery.tax > 0 && ` and ${money(delivery.tax)} tax`}.</>}
              {delivery.notes.map((note) => <span key={note}>{note}</span>)}
            </span>
          </p>
        </section>
      ))}
    </CheckoutCard>
  );
}
