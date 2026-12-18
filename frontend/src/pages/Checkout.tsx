/**
 * Checkout (/checkout). Feature: cart and checkout.
 *
 * Three steps (delivery address, payment, review) over the customer's server cart, priced by the server's quote.
 * Phase 11: the basket may hold several sellers. The quote comes back per seller, and the summary and review show
 * each seller's items, delivery fee and the amount its rider collects. One "Place order" places every seller's order
 * at once; each seller gets its own order. ?seller=<slug> checks out that seller only (from the basket's "Check out
 * this seller only") and leaves the other sellers' items in the basket. After placing, a checkout with several
 * sellers opens its checkout page (/my-orders/checkout/:id); one with a single order opens that order, as before.
 *
 * Props: none. State: step, chosen address, payment method, instructions, the order error and a once-only checkout
 * key (the Idempotency-Key). Hooks: useCart, usePricing, useAddresses, useResource (the quote), useSearchParams.
 * API calls: POST /api/orders/quote while the basket is shown; POST /api/orders to place the order.
 * Loading: "Loading your basket..." and "Calculating..." for totals. Errors: the cart's error with Retry, the quote's
 * error with Try again, and the order error. Empty: an empty basket, or a ?seller with nothing left in the basket.
 * Not reusable: one page. Every price and total shown comes from the server's quote; only product IDs and
 * quantities are sent, and the server prices the order again.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, Check, Info, ShieldCheck, ShoppingBasket, Store, Truck } from "lucide-react";
import toast, { errorMessage } from "../components/toast/toast";
import { ordersApi } from "../frontApisRoute/orders";
import { useResource } from "../hooks/useResource";
import { usePricing } from "../hooks/usePricing";
import { useCart } from "../context/CartContext";
import { useAddresses } from "../hooks/useAddresses";
import type { SavedAddress } from "../frontApisRoute/addresses";
import CheckoutAddress from "../components/Checkout/CheckoutAddress";
import CheckoutPayment from "../components/Checkout/CheckoutPayment";
import CheckoutReview from "../components/Checkout/CheckoutReview";
import { newCheckoutKey } from "../utils/orderLimits";
import { sizedImage } from "../utils/links";
import { deliveryProgress } from "../utils/checkout";
import "./checkout.css";

const money=(value:number)=>value.toLocaleString("en-GH",{style:"currency",currency:"GHS"});
const steps=[{key:"address",label:"Delivery"},{key:"payment",label:"Payment"},{key:"review",label:"Review"}];

export default function Checkout() {
  const navigate=useNavigate();
  const {items:basket,sellerGroups,reloadCart,updateQuantity,removeFromCart,applyQuote,loading:cartLoading,saving:cartSaving,error:cartError,refresh:refreshCart}=useCart();
  // ?seller=<slug>: only that seller's lines are checked out; the rest stay in the basket.
  const [params]=useSearchParams();
  const sellerOnly=params.get("seller");
  const sellerGroup=sellerOnly ? sellerGroups.find(group=>group.seller.slug===sellerOnly) : undefined;
  const items=sellerOnly ? sellerGroup?.items ?? [] : basket;
  const cartTotal=items.reduce((sum,item)=>sum+item.product.price*item.quantity,0);
  const {pricing}=usePricing(items.length > 0);
  const {addresses,loading:addressesLoading,saving:addressSaving,error:addressesError}=useAddresses(items.length > 0);
  const [step,setStep]=useState("address");
  const [loading,setLoading]=useState(false);
  const placing=useRef(false);
  const [checkoutKey]=useState(newCheckoutKey);
  const [selectedAddressId,setSelectedAddressId]=useState("");
  const address=addresses.find(item=>item._id===selectedAddressId) ?? addresses.find(item=>item.isDefault) ?? addresses[0];
  const setAddress=(selected:SavedAddress)=>setSelectedAddressId(selected._id);
  const [paymentMethod,setPaymentMethod]=useState("cash");
  const [instructions,setInstructions]=useState("");
  const [orderError,setOrderError]=useState("");
  const lines=items.map(item=>({productId:item.product._id,quantity:item.quantity}));
  const quoteKey=lines.length && !cartSaving && !cartLoading ? `quote:${lines.map(line=>`${line.productId}:${line.quantity}`).join(",")}` : null;
  const quoteResult=useResource(quoteKey,()=>ordersApi.quote(lines).then(result=>result.quote));
  const quote=quoteResult.data;
  useEffect(()=>{if(quote) applyQuote(quote.items);},[quote,applyQuote]);
  const subtotal=quote?.subtotal ?? cartTotal;
  const total=quote?.total ?? cartTotal;
  const problems=quote?.problems ?? [];
  const freeOver=pricing?.freeDeliveryOver ?? 0;
  const progress=deliveryProgress(subtotal,freeOver);
  const reviewItems=(quote?.items ?? []).map(line=>({product:{_id:line.product,name:line.name,image:line.image,price:line.price},quantity:line.quantity}));
  // The server's parts, one per seller: each is a separate order with its own delivery and cash total.
  const parts=quote?.groups ?? [];
  const several=parts.length>1;
  const reviewSellers=parts.map(part=>({name:part.seller.name,total:part.total,deliveryFee:part.deliveryFee,
    items:part.items.map(line=>({product:{_id:line.product,name:line.name,image:line.image,price:line.price},quantity:line.quantity}))}));
  const currentStep=!address && !addressesLoading ? "address" : step;
  const currentIndex=steps.findIndex(item=>item.key===currentStep);
  const ready=!!address && !addressesLoading && !addressSaving && !addressesError && !!quote && !quoteResult.loading && !quoteResult.error && !problems.length && !cartLoading && !cartSaving && !cartError;
  const fixCart=()=>{for(const problem of problems){if(problem.reason==="unavailable" || problem.available===0) removeFromCart(problem.productId); else updateQuantity(problem.productId,problem.available);}};
  const placeOrder=async()=>{
    if(!ready || !address || paymentMethod!=="cash" || loading || placing.current) return;
    placing.current=true;setLoading(true);setOrderError("");
    try {
      const {order,checkout}=await ordersApi.create({addressId:address._id,paymentMethod:"cash",items:lines,deliveryInstructions:instructions.trim()},checkoutKey);
      await reloadCart().catch(()=>toast.error("Your order was placed. Reload your basket to see the updated cart."));
      if(checkout && checkout.orders.length>1){
        toast.success(`Order #${checkout.number} placed with ${checkout.orders.length} sellers`);
        navigate(`/my-orders/checkout/${checkout._id}`,{replace:true});
      } else {
        toast.success(`Order #${order.number} placed`);
        navigate(`/my-orders/${order._id}`,{replace:true});
      }
    } catch(failure){
      const message=errorMessage(failure, "Unable to place your order");
      setOrderError(message);toast.error(message);quoteResult.reload();
    } finally {placing.current=false;setLoading(false);}
  };

  if(cartLoading) return <div className="checkout-container checkout-status min-h-dvh" role="status">Loading your basket...</div>;
  if(cartError) return <div className="checkout-container checkout-status" role="alert"><p>{cartError}</p><button className="checkout-primary" onClick={refreshCart}>Retry</button></div>;
  if(sellerOnly && !items.length && basket.length) return <div className="checkout-container checkout-status checkout-empty"><ShoppingBasket aria-hidden="true" /><h1>Nothing from this seller in your basket</h1><p>Their items may have been removed or bought already.</p><Link to="/checkout" className="checkout-primary">Check out your basket</Link></div>;
  if(!items.length) return <div className="checkout-container checkout-status checkout-empty"><ShoppingBasket aria-hidden="true" /><h1>Your basket is empty</h1><p>Add some fresh groceries before checking out.</p><Link to="/products" className="checkout-primary">Browse products</Link></div>;

  return <div className="checkout-container checkout-page">
    <div className="checkout-intro"><Link to="/cart" className="checkout-back"><ArrowLeft size={16} aria-hidden="true" />Back to basket</Link><h1>Checkout</h1><p>Complete your purchase in a few easy steps.</p>
      {sellerGroup && <p className="checkout-seller-only"><Store size={16} aria-hidden="true" />Checking out <strong>{sellerGroup.seller.name}</strong> only. Your other items stay in your basket. {sellerGroups.length>1 && <Link to="/checkout">Check out everything instead</Link>}</p>}
      {!sellerOnly && several && <p className="checkout-seller-only"><Store size={16} aria-hidden="true" />Your order comes from {parts.length} sellers. Each seller gets its own order and sends its own delivery.</p>}
    </div>
    <ol className="checkout-progress" aria-label="Checkout steps">{steps.map((item,index)=><li key={item.key} className={`${index===currentIndex ? "is-current" : index<currentIndex ? "is-complete" : ""}`}><button type="button" disabled={index>currentIndex || loading} onClick={()=>setStep(item.key)} aria-current={index===currentIndex ? "step" : undefined}><span className="checkout-step-number">{index<currentIndex ? <Check size={19} aria-hidden="true" /> : index+1}</span><span>{item.label}</span></button></li>)}</ol>
    <div className="checkout-columns">
      <div className="checkout-form-column">
        {problems.length>0 && <div className="checkout-alert" role="alert"><h2><AlertTriangle size={19} aria-hidden="true" />Some items in your basket changed</h2><ul>{problems.map(problem=><li key={problem.productId}>{problem.reason==="unavailable" ? "A product is no longer available." : problem.available===0 ? `${problem.name} is out of stock.` : `Only ${problem.available} of ${problem.name} left.`}</li>)}</ul><button type="button" disabled={cartSaving} onClick={fixCart}>Update my basket</button></div>}
        {quoteResult.error && <div className="checkout-alert is-error" role="alert"><p>We couldn't check current prices: {quoteResult.error}</p><button type="button" onClick={quoteResult.reload}>Try again</button></div>}
        {orderError && <div className="checkout-alert is-error" role="alert">{orderError}</div>}
        {currentStep==="address" && <CheckoutAddress address={address} setAddress={setAddress} setStep={setStep} instructions={instructions} setInstructions={setInstructions} />}
        {currentStep==="payment" && <CheckoutPayment paymentMethod={paymentMethod} setPaymentMethod={setPaymentMethod} setStep={setStep} disabled={!ready} />}
        {currentStep==="review" && address && <CheckoutReview address={address} items={reviewItems} sellers={reviewSellers} handlePlaceOrder={placeOrder} loading={loading} disabled={!ready} total={total} instructions={instructions} setStep={setStep} />}
      </div>
      <aside className="checkout-panel checkout-summary" aria-labelledby="checkout-basket-heading" aria-busy={quoteResult.loading || cartSaving}>
        <div className="checkout-summary-heading"><ShoppingBasket aria-hidden="true" /><h2 id="checkout-basket-heading">Your basket <span>({items.reduce((sum,item)=>sum+item.quantity,0)} {items.reduce((sum,item)=>sum+item.quantity,0)===1 ? "item" : "items"})</span></h2><Link to="/cart">Edit basket</Link></div>
        {several ? <div className="checkout-basket-sellers">{parts.map(part=><section key={part.seller.slug} className="checkout-basket-seller" aria-label={`From ${part.seller.name}`}>
          <h3><Store size={15} aria-hidden="true" />{part.seller.name}</h3>
          <div className="checkout-basket-items">{part.items.map(line=><div className="checkout-basket-item" key={line.product}><img src={sizedImage(line.image,200)} alt="" width="100" height="70" /><p><strong>{line.name}</strong><span>Qty: {line.quantity}</span></p><b>{money(line.price*line.quantity)}</b></div>)}</div>
          <dl className="checkout-seller-totals"><div><dt>Delivery</dt><dd>{part.deliveryFee===0 ? "Free" : money(part.deliveryFee)}</dd></div><div><dt>Pay this rider</dt><dd>{money(part.total)}</dd></div></dl>
        </section>)}</div> : <div className="checkout-basket-items">{items.map(item=>{
          const unitPrice=quote?.items.find(line=>line.product===item.product._id)?.price ?? item.product.price;
          return <div className="checkout-basket-item" key={item.product._id}><img src={sizedImage(item.product.image,200)} alt="" width="100" height="70" /><p><strong>{item.product.name}</strong><span>Qty: {item.quantity}</span></p><b>{money(unitPrice*item.quantity)}</b></div>;
        })}</div>}
        <dl className="checkout-totals"><div><dt>Subtotal</dt><dd>{money(subtotal)}</dd></div><div><dt>{several ? `Delivery (${parts.length} deliveries)` : "Delivery fee"} <span title={several ? `Each seller's order has its own delivery fee, free when that seller's items come to more than ${money(freeOver)}.` : freeOver ? `Free delivery on orders over ${money(freeOver)}.` : "Calculated from the store's delivery rules."}><Info size={16} aria-label="Delivery fee information" /></span></dt><dd>{!quote || quoteResult.loading ? "Calculating..." : quote.deliveryFee===0 ? "Free" : money(quote.deliveryFee)}</dd></div><div><dt>Tax {pricing ? `(${Math.round(pricing.taxRate*100)}%)` : ""}</dt><dd>{!quote || quoteResult.loading ? "Calculating..." : money(quote.tax)}</dd></div></dl>
        {pricing && freeOver>0 && !several && <div className="checkout-delivery-progress"><p><Truck aria-hidden="true" /><strong>{quote && !quoteResult.loading && quote.deliveryFee===0 ? "You've unlocked free delivery!" : `Add ${money(progress.remaining)} more for free delivery!`}</strong></p><div className="checkout-delivery-track" role="progressbar" aria-label="Progress towards free delivery" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.percent)}><span style={{width:`${progress.percent}%`}} /></div><div className="checkout-delivery-scale"><span>{money(subtotal)}</span><span>{money(freeOver)}</span></div></div>}
        <div className="checkout-total"><strong>Total to pay</strong><b>{!quote || quoteResult.loading ? "Calculating..." : money(total)}</b></div>
        <div className="checkout-summary-security"><span><ShieldCheck aria-hidden="true" />Safe and secure checkout</span><span className="checkout-payment-label">Cash on delivery</span></div>
      </aside>
    </div>
  </div>;
}
