/**
 * The review step of the one checkout for several sellers (pages/OneCheckout.tsx, since 2026-12-22): the address,
 * the instructions, every seller's part with its items, delivery fee and total, how the deliveries come, the payment
 * at the door, the pre-order dates to accept (when there are pre-orders) and the one "Place order" button.
 * Props: address, quote (the server's), handlePlaceOrder, loading (placing), disabled (the quote isn't ready),
 * instructions, mobileMoney (riders also take mobile money), setStep, accepted / onAccept (the pre-order box; the
 * button waits for it). State: none. Hooks: useConnection (the button waits while offline). API calls: none.
 * Reusable only within the one checkout.
 */
import { ArrowLeft, CalendarClock, Check, MapPin, MessageSquare, PencilLine, Store, Truck, Users } from "lucide-react";
import type { SavedAddress } from "../../frontApisRoute/addresses";
import type { OneQuote } from "../../frontApisRoute/checkout";
import { sizedImage } from "../../utils/links";
import { lineKey } from "../../utils/sellingOptions";
import { payIn } from "../../utils/doorPayment";
import { expectedText } from "../../utils/preorders";
import { deliveryLabel, sellerList } from "../../utils/oneCheckout";
import { useConnection } from "../../pwa/connection";

interface Props {
  address: SavedAddress;
  quote: OneQuote;
  handlePlaceOrder: () => void;
  loading: boolean;
  disabled: boolean;
  instructions: string;
  mobileMoney: boolean;
  setStep: (value: string) => void;
  accepted: boolean;
  onAccept: (checked: boolean) => void;
}
const money = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

export default function OneCheckoutReview({ address, quote, handlePlaceOrder, loading, disabled, instructions, mobileMoney, setStep, accepted, onAccept }: Props) {
  // An order is only placed by the server; offline, the button waits instead of failing after a tap.
  const offline = useConnection() !== "online";
  const preorders = quote.parts.filter((part) => part.kind === "preorder");
  const waiting = !!quote.terms && !accepted;
  const inStock = quote.deliveries.filter((delivery) => delivery.kind === "now").length;
  return <section className="checkout-panel checkout-review" aria-labelledby="checkout-review-heading">
    <div className="checkout-panel-heading"><Check aria-hidden="true" /><h2 id="checkout-review-heading">Review your order</h2></div>
    <p className="checkout-panel-description">Check your details before placing your order. You place it once; each seller receives its own part.</p>
    <div className="checkout-review-address"><h3><MapPin aria-hidden="true" />Deliver to {address.label}<button type="button" disabled={loading} onClick={() => setStep("address")}><PencilLine size={17} />Edit</button></h3><p>{address.fullName}<br />{[address.addressLine1, address.addressLine2, address.city, address.region, address.digitalAddress].filter(Boolean).join(", ")}</p><p>{address.phone}</p></div>
    {instructions.trim() && <div className="checkout-review-instructions"><h3><MessageSquare aria-hidden="true" />Delivery instructions</h3><p>{instructions.trim()}</p></div>}
    {quote.parts.map((part) => <section key={`${part.seller.slug}:${part.kind}`} className="checkout-review-seller" aria-label={`From ${part.seller.name}`}>
      <h3><Store size={16} aria-hidden="true" />From {part.seller.name}{part.kind === "preorder" && <span className="one-checkout-tag">Pre-order</span>}</h3>
      <div className="checkout-review-items">{part.items.map((line) => <div key={lineKey({ product: { _id: line.product }, variant: line.variant })}><img src={sizedImage(line.image, 120)} alt="" width="64" height="54" /><p><strong>{line.name}</strong><span>{line.unit} · Qty: {line.quantity}</span></p><b>{money(line.lineTotal)}</b></div>)}</div>
      <p className="one-checkout-part-total">Delivery {part.deliveryFee === 0 ? "free" : money(part.deliveryFee)}{part.tax > 0 && <> · tax {money(part.tax)}</>} · <strong>{money(part.total)}</strong></p>
    </section>)}
    <div className="one-checkout-how">
      <h3>How your order comes</h3>
      <ul>{quote.deliveries.map((delivery, index) => <li key={index}>{delivery.together ? <Users size={17} aria-hidden="true" /> : <Truck size={17} aria-hidden="true" />}<span>{deliveryLabel(delivery, inStock)}</span></li>)}</ul>
    </div>
    <div className="checkout-review-payment"><span>Payment</span><strong>Pay on delivery</strong></div>
    <p className="checkout-panel-description">
      {quote.now && <>Pay {inStock > 1 ? "each rider the amount for their delivery" : money(quote.now.total)} {payIn(mobileMoney)} when your order arrives. Check your items first. </>}
      {quote.preorder && <>Nothing to pay now for your pre-order: pay {money(quote.preorder.total)} when it arrives.</>}
    </p>
    {preorders.length > 0 && <div className="checkout-preorder">
      {preorders.map((part) => <h3 key={part.seller.slug}><CalendarClock size={16} aria-hidden="true" /> {part.seller.name}: expected {part.expected ? expectedText(part.expected) : "soon"}</h3>)}
      {[...new Set(preorders.flatMap((part) => part.items.flatMap((line) => line.preorder?.note ? [`${line.name}: ${line.preorder.note}`] : [])))].map((note) => <p key={note}>{note}</p>)}
      <ul><li>The price and delivery fee stay as shown, even if they change later.</li><li>We'll tell you when your goods arrive, or if the date changes.</li><li>You can cancel free of charge until your order is packed.</li></ul>
      <label><input type="checkbox" checked={accepted} disabled={loading} onChange={(event) => onAccept(event.target.checked)} /><span>I understand that the date is {sellerList(preorders.map((part) => part.seller.name))}'s estimate, and that my pre-order may come earlier or later.</span></label>
    </div>}
    {offline && !loading && <p className="checkout-panel-description" role="status">Your order hasn't been sent. You can place it as soon as you're back online; your basket and details are kept.</p>}
    <div className="checkout-actions"><button type="button" disabled={loading} className="checkout-secondary" onClick={() => setStep("payment")}><ArrowLeft aria-hidden="true" />Payment</button><button type="button" className="checkout-primary" disabled={loading || disabled || offline || waiting} onClick={handlePlaceOrder}>{loading ? "Placing order..." : disabled ? "Checking your order..." : offline ? "Waiting for a connection..." : waiting ? "Tick the box above to continue" : `Place order - ${money(quote.total)}`}<Check aria-hidden="true" /></button></div>
  </section>;
}
