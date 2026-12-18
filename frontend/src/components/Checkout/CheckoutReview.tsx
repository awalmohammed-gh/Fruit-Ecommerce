/**
 * The review step of checkout: address, instructions, items, payment and the "Place order" button.
 * Props: address, items (every line), sellers (Phase 11: the server's parts, one per seller), handlePlaceOrder,
 * loading (placing), disabled (the basket isn't ready), total (the server's), instructions and setStep.
 * State: none. Hooks: useConnection (the button waits while offline). API calls: none; the page places the order.
 * With two or more sellers the items sit under each seller with what that seller's rider collects, and the payment
 * note says the order arrives in that many deliveries. Reusable only within checkout.
 */
import { ArrowLeft, Check, MapPin, MessageSquare, PencilLine, Store } from "lucide-react";
import type { SavedAddress } from "../../frontApisRoute/addresses";
import { sizedImage } from "../../utils/links";
import { useConnection } from "../../pwa/connection";

type ReviewLine = {product:{_id:string;name:string;image:string;price:number};quantity:number};
interface Props {
  address: SavedAddress;
  items: ReviewLine[];
  sellers?: { name: string; total: number; deliveryFee: number; items: ReviewLine[] }[];
  handlePlaceOrder: () => void;
  loading: boolean;
  disabled: boolean;
  total: number;
  instructions: string;
  setStep: (value:string) => void;
}
const money=(value:number)=>value.toLocaleString("en-GH",{style:"currency",currency:"GHS"});
export default function CheckoutReview({address,items,sellers=[],handlePlaceOrder,loading,disabled,total,instructions,setStep}:Props) {
  const several=sellers.length>1;
  const line=(item:ReviewLine)=><div key={item.product._id}><img src={sizedImage(item.product.image,120)} alt="" width="64" height="54" /><p><strong>{item.product.name}</strong><span>Qty: {item.quantity}</span></p><b>{money(item.product.price*item.quantity)}</b></div>;
  // An order is only placed by the server; offline, the button waits instead of failing after a tap.
  const offline = useConnection() !== "online";
  return <section className="checkout-panel checkout-review" aria-labelledby="checkout-review-heading">
    <div className="checkout-panel-heading"><Check aria-hidden="true" /><h2 id="checkout-review-heading">Review your order</h2></div><p className="checkout-panel-description">Check your details before placing your order.</p>
    <div className="checkout-review-address"><h3><MapPin aria-hidden="true" />Deliver to {address.label}<button type="button" disabled={loading} onClick={() => setStep("address")}><PencilLine size={17} />Edit</button></h3><p>{address.fullName}<br />{[address.addressLine1,address.addressLine2,address.city,address.region,address.digitalAddress].filter(Boolean).join(", ")}</p><p>{address.phone}</p></div>
    {instructions.trim() && <div className="checkout-review-instructions"><h3><MessageSquare aria-hidden="true" />Delivery instructions</h3><p>{instructions.trim()}</p></div>}
    {several ? sellers.map(seller => <section key={seller.name} className="checkout-review-seller" aria-label={`From ${seller.name}`}>
      <h3><Store size={16} aria-hidden="true" />From {seller.name}</h3>
      <div className="checkout-review-items">{seller.items.map(line)}</div>
      <p className="checkout-review-seller-total"><span>Delivery {seller.deliveryFee===0 ? "free" : money(seller.deliveryFee)}</span><strong>Pay this rider {money(seller.total)}</strong></p>
    </section>) : <div className="checkout-review-items">{items.map(line)}</div>}
    <div className="checkout-review-payment"><span>Payment</span><strong>Cash on delivery</strong></div>
    {several && <p className="checkout-panel-description">Your order comes in {sellers.length} deliveries, one from each seller. Pay each rider the amount shown for their delivery.</p>}
    {offline && !loading && <p className="checkout-panel-description" role="status">Your order hasn't been sent. You can place it as soon as you're back online; your basket and details are kept.</p>}
    <div className="checkout-actions"><button type="button" disabled={loading} className="checkout-secondary" onClick={() => setStep("payment")}><ArrowLeft aria-hidden="true" />Payment</button><button type="button" className="checkout-primary" disabled={loading || disabled || offline} onClick={handlePlaceOrder}>{loading ? "Placing order..." : disabled ? "Checking your basket..." : offline ? "Waiting for a connection..." : `Place order - ${money(total)}`}<Check aria-hidden="true" /></button></div>
  </section>;
}
