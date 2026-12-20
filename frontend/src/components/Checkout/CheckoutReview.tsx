/**
 * The review step of checkout: address, instructions, the seller and its items, payment and the "Place order" button.
 * Props: address, seller (the name of the seller being checked out), items (its lines, priced by the server),
 * handlePlaceOrder, loading (placing), disabled (the quote isn't ready), total (the server's), instructions, setStep.
 * preorder (pre-orders only): when the goods are expected, the seller's notes, and the box the customer ticks to accept that
 * the date is an estimate; the button waits for it.
 * State: none. Hooks: useConnection (the button waits while offline). API calls: none; the page places the order.
 * Reusable only within checkout (pages/Checkout.tsx).
 */
import { ArrowLeft, Check, MapPin, MessageSquare, PencilLine, Store } from "lucide-react";
import type { SavedAddress } from "../../frontApisRoute/addresses";
import { sizedImage } from "../../utils/links";
import { lineKey } from "../../utils/sellingOptions";
import { payIn } from "../../utils/doorPayment";
import { useConnection } from "../../pwa/connection";

type ReviewLine = {product:{_id:string;name:string;unit:string;image:string;price:number};variant?:string;quantity:number};
interface Props {
  address: SavedAddress;
  seller: string;
  items: ReviewLine[];
  handlePlaceOrder: () => void;
  loading: boolean;
  disabled: boolean;
  total: number;
  instructions: string;
  /** Whether GreenFarm's riders take mobile money too. */
  mobileMoney: boolean;
  setStep: (value:string) => void;
  preorder?: {expected:string;notes:string[];accepted:boolean;onAccept:(checked:boolean)=>void}|undefined;
}
const money=(value:number)=>value.toLocaleString("en-GH",{style:"currency",currency:"GHS"});
export default function CheckoutReview({address,seller,items,handlePlaceOrder,loading,disabled,total,instructions,mobileMoney,setStep,preorder}:Props) {
  const line=(item:ReviewLine)=><div key={lineKey(item)}><img src={sizedImage(item.product.image,120)} alt="" width="64" height="54" /><p><strong>{item.product.name}</strong><span>{item.product.unit} · Qty: {item.quantity}</span></p><b>{money(item.product.price*item.quantity)}</b></div>;
  // An order is only placed by the server; offline, the button waits instead of failing after a tap.
  const offline = useConnection() !== "online";
  const waiting = !!preorder && !preorder.accepted;
  return <section className="checkout-panel checkout-review" aria-labelledby="checkout-review-heading">
    <div className="checkout-panel-heading"><Check aria-hidden="true" /><h2 id="checkout-review-heading">Review your {preorder ? "pre-order" : "order"}</h2></div><p className="checkout-panel-description">Check your details before placing your order.</p>
    <div className="checkout-review-address"><h3><MapPin aria-hidden="true" />Deliver to {address.label}<button type="button" disabled={loading} onClick={() => setStep("address")}><PencilLine size={17} />Edit</button></h3><p>{address.fullName}<br />{[address.addressLine1,address.addressLine2,address.city,address.region,address.digitalAddress].filter(Boolean).join(", ")}</p><p>{address.phone}</p></div>
    {instructions.trim() && <div className="checkout-review-instructions"><h3><MessageSquare aria-hidden="true" />Delivery instructions</h3><p>{instructions.trim()}</p></div>}
    <section className="checkout-review-seller" aria-label={`From ${seller}`}>
      <h3><Store size={16} aria-hidden="true" />From {seller}</h3>
      <div className="checkout-review-items">{items.map(line)}</div>
    </section>
    <div className="checkout-review-payment"><span>Payment</span><strong>Pay on delivery</strong></div>
    <p className="checkout-panel-description">{preorder ? "Nothing to pay now. " : ""}Pay {money(total)} {payIn(mobileMoney)} when your order arrives. Check your items first.</p>
    {preorder && <div className="checkout-preorder">
      <h3>Expected {preorder.expected}</h3>
      {preorder.notes.map(note=><p key={note}>{note}</p>)}
      <ul><li>The price and delivery fee stay as shown, even if they change later.</li><li>We'll tell you when your goods arrive, or if the date changes.</li><li>You can cancel free of charge until your order is packed.</li></ul>
      <label><input type="checkbox" checked={preorder.accepted} disabled={loading} onChange={event=>preorder.onAccept(event.target.checked)} /><span>I understand that the date is {seller}'s estimate, and that my order may come earlier or later.</span></label>
    </div>}
    {offline && !loading && <p className="checkout-panel-description" role="status">Your order hasn't been sent. You can place it as soon as you're back online; your basket and details are kept.</p>}
    <div className="checkout-actions"><button type="button" disabled={loading} className="checkout-secondary" onClick={() => setStep("payment")}><ArrowLeft aria-hidden="true" />Payment</button><button type="button" className="checkout-primary" disabled={loading || disabled || offline || waiting} onClick={handlePlaceOrder}>{loading ? "Placing order..." : disabled ? "Checking your order..." : offline ? "Waiting for a connection..." : waiting ? "Tick the box above to continue" : `Place ${preorder ? "pre-order" : "order"} - ${money(total)}`}<Check aria-hidden="true" /></button></div>
  </section>;
}
