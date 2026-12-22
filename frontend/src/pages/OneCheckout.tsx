/**
 * One checkout for the whole basket (/checkout). Feature: cart and checkout (since 2026-12-22).
 *
 * The customer checks out once, whatever the number of sellers in the basket, and every seller receives its own order.
 * Parts collected in the same region come together with one rider (one code, one payment at the door); a seller in
 * another region comes in its own delivery, and pre-ordered goods come when they arrive. The page says all of this
 * before the order is placed. Three steps (delivery address, payment, review) beside a summary priced by the server.
 *
 * Request lifecycle:
 * 1. The basket comes from CartContext (the server cart).
 * 2. GET /api/checkout/quote?addressId= prices it all: each seller's part, its delivery fee (the route fee once per
 *    delivery, a smaller charge for each extra seller the rider collects from), tax and the deliveries. A different
 *    address, or any basket change, asks again; until the new quote is in, ordering waits.
 * 3. POST /api/checkout/orders sends the address, instructions, the total shown (the server refuses to charge a
 *    different one), the pre-order dates accepted and this attempt's Idempotency-Key, so a double click or a retry
 *    places one checkout.
 * 4. The basket reloads (now empty) and the checkout's page opens as the confirmation.
 *
 * Props: none. State: step, chosen address, payment method, instructions, the order error, the accepted pre-order dates
 * and a once-only checkout key. Hooks: useCart, usePricing, useAddresses, useResource (the quote).
 * Loading: "Loading your basket..." and "Calculating..." for totals. Errors: the cart's error with Retry, the quote's
 * error with Try again, sellers GreenFarm can't deliver from to this address, basket problems with "Update my basket",
 * and the order error. Empty: an empty basket.
 * Not reusable as a component: one page. Every amount shown is the server's.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, ArrowLeft, Info, LockKeyhole, ShieldCheck, ShoppingBasket, Store, Truck, Users } from "lucide-react";
import toast, { errorMessage } from "../components/toast/toast";
import { checkoutApi, type OneQuote } from "../frontApisRoute/checkout";
import { useResource } from "../hooks/useResource";
import { usePricing } from "../hooks/usePricing";
import { useCart } from "../context/CartContext";
import { useAddresses } from "../hooks/useAddresses";
import type { SavedAddress } from "../frontApisRoute/addresses";
import CheckoutAddress from "../components/Checkout/CheckoutAddress";
import CheckoutPayment from "../components/Checkout/CheckoutPayment";
import OneCheckoutReview from "../components/Checkout/OneCheckoutReview";
import { newCheckoutKey } from "../utils/orderLimits";
import { lineKey, type LineRef } from "../utils/sellingOptions";
import { deliveryLabel, problemText } from "../utils/oneCheckout";
import { taxLabel } from "../utils/commission";
import "./checkout.css";

const money=(value:number)=>value.toLocaleString("en-GH",{style:"currency",currency:"GHS"});
const steps=[{key:"address",label:"Delivery"},{key:"payment",label:"Payment"},{key:"review",label:"Review"}];
const quoted=(product:string,variant?:string):LineRef=>({product:{_id:product},variant});
const units=(count:number)=>`${count} ${count===1 ? "item" : "items"}`;

export default function OneCheckout() {
  const navigate=useNavigate();
  const {items,reloadCart,updateQuantity,removeFromCart,applyQuote,loading:cartLoading,saving:cartSaving,error:cartError,refresh:refreshCart}=useCart();
  const {pricing,mobileMoney}=usePricing(items.length > 0);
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
  // The pre-order dates the customer accepted: if they change, the tick goes away by itself.
  const [acceptedTerms,setAcceptedTerms]=useState("");
  const signature=items.map(item=>`${lineKey(item)}:${item.quantity}`).join(",");
  const quoteKey=items.length && !cartSaving && !cartLoading && !addressesLoading ? `one-quote:${address?._id ?? ""}:${signature}` : null;
  const quoteResult=useResource(quoteKey,()=>checkoutApi.quoteAll(address?._id).then(result=>result.quote));
  const quote:OneQuote|null=quoteResult.data ?? null;
  useEffect(()=>{if(quote) applyQuote(quote.parts.flatMap(part=>part.items));},[quote,applyQuote]);
  const problems=quote?.problems ?? [];
  const unavailable=quote?.delivery?.unavailable ?? [];
  const calculating=!quote || quoteResult.loading;
  const noAddress=!address && !addressesLoading;
  const currentStep=noAddress ? "address" : step;
  const currentIndex=steps.findIndex(item=>item.key===currentStep);
  const ready=!!address && !addressesLoading && !addressSaving && !addressesError && !!quote?.delivery && !unavailable.length && !quoteResult.loading && !quoteResult.error && !problems.length && !cartLoading && !cartSaving && !cartError && quote.parts.length>0;
  const terms=quote?.terms ?? "";
  const accepted=!terms || acceptedTerms===terms;
  const fixCart=()=>{for(const problem of problems){const line=quoted(problem.productId,problem.variantId);if(problem.reason==="unavailable" || problem.available===0) removeFromCart(line); else updateQuantity(line,problem.available);}};
  const placeOrder=async()=>{
    if(!ready || !accepted || !address || !quote || paymentMethod!=="cash" || loading || placing.current) return;
    placing.current=true;setLoading(true);setOrderError("");
    try {
      const {checkout}=await checkoutApi.placeAll({addressId:address._id,deliveryInstructions:instructions.trim(),expectedTotal:quote.total,...(terms && {acceptedTerms:true,expectedTerms:terms})},checkoutKey);
      await reloadCart().catch(()=>toast.error("Your order was placed. Reload your basket to see the updated cart."));
      const sellers=new Set(quote.parts.map(part=>part.seller.name)).size;
      toast.success(sellers>1 ? `Order placed. Each of your ${sellers} sellers has received their part.` : "Order placed");
      navigate(`/my-orders/checkout/${checkout._id}`,{replace:true,state:{placed:true}});
    } catch(failure){
      // Nothing was placed. A changed total or basket shows the new quote; the customer reviews and tries again.
      const message=errorMessage(failure,"Unable to place your order");
      setOrderError(message);toast.error(message);quoteResult.reload();
    } finally {placing.current=false;setLoading(false);}
  };

  if(cartLoading) return <div className="checkout-container checkout-status min-h-dvh" role="status">Loading your basket...</div>;
  if(cartError) return <div className="checkout-container checkout-status" role="alert"><p>{cartError}</p><button className="checkout-primary" onClick={refreshCart}>Retry</button></div>;
  if(!items.length) return <div className="checkout-container checkout-status checkout-empty"><ShoppingBasket aria-hidden="true" /><h1>Your basket is empty</h1><p>Add some fresh groceries before checking out.</p><Link to="/products" className="checkout-primary">Browse products</Link></div>;

  const count=items.reduce((sum,item)=>sum+item.quantity,0);
  const sellers=new Set(quote?.parts.map(part=>part.seller.name) ?? []).size;
  const totals=quote ? [quote.now,quote.preorder].filter(Boolean) as NonNullable<OneQuote["now"]>[] : [];
  const add=(key:"subtotal"|"deliveryFee"|"tax")=>totals.reduce((sum,part)=>sum+Math.round(part[key]*100),0)/100;
  return <div className="checkout-container checkout-page">
    <div className="checkout-intro"><Link to="/cart" className="checkout-back"><ArrowLeft size={16} aria-hidden="true" />Back to basket</Link><h1>Checkout</h1>
      <p>{sellers>1 ? `One checkout for everything from your ${sellers} sellers. Each seller receives its own order and prepares it for you.` : "Complete your order in a few easy steps."}</p>
      {quote && quote.deliveries.length>0 && <ul className="one-checkout-deliveries" aria-label="How your order comes">
        {quote.deliveries.map((delivery,index)=><li key={index}>{delivery.together ? <Users aria-hidden="true" /> : <Truck aria-hidden="true" />}<span>{deliveryLabel(delivery,quote.deliveries.filter(entry=>entry.kind==="now").length)}</span></li>)}
      </ul>}
    </div>
    <ol className="checkout-progress" aria-label="Checkout steps">{steps.map((item,index)=><li key={item.key} className={`${index===currentIndex ? "is-current" : index<currentIndex ? "is-complete" : ""}`}><button type="button" disabled={index>currentIndex || loading} onClick={()=>setStep(item.key)} aria-current={index===currentIndex ? "step" : undefined}><span className="checkout-step-number">{index+1}</span><span>{item.label}</span></button></li>)}</ol>
    <div className="checkout-columns">
      <div className="checkout-form-column">
        {problems.length>0 && <div className="checkout-alert" role="alert"><h2><AlertTriangle size={19} aria-hidden="true" />Some items in your basket changed</h2><ul>{problems.map(problem=><li key={lineKey(quoted(problem.productId,problem.variantId))}>{problemText(problem)}</li>)}</ul><button type="button" disabled={cartSaving} onClick={fixCart}>Update my basket</button></div>}
        {unavailable.length>0 && <div className="checkout-alert is-error" role="alert"><p>GreenFarm can't deliver {unavailable.join(" and ")}'s items to {quote?.delivery?.region} yet. Choose another delivery address, or remove those items from your basket.</p></div>}
        {quoteResult.error && <div className="checkout-alert is-error" role="alert"><p>We couldn't check current prices: {quoteResult.error}</p><button type="button" onClick={quoteResult.reload}>Try again</button></div>}
        {orderError && <div className="checkout-alert is-error" role="alert">{orderError}</div>}
        {currentStep==="address" && <CheckoutAddress address={address} setAddress={setAddress} setStep={setStep} instructions={instructions} setInstructions={setInstructions} />}
        {currentStep==="payment" && <CheckoutPayment mobileMoney={mobileMoney} paymentMethod={paymentMethod} setPaymentMethod={setPaymentMethod} setStep={setStep} disabled={!ready} />}
        {currentStep==="review" && address && quote && <OneCheckoutReview mobileMoney={mobileMoney} address={address} quote={quote} handlePlaceOrder={placeOrder} loading={loading} disabled={!ready} instructions={instructions} setStep={setStep}
          accepted={accepted} onAccept={checked=>setAcceptedTerms(checked && terms ? terms : "")} />}
      </div>
      <aside className="checkout-panel checkout-summary" aria-labelledby="checkout-basket-heading" aria-busy={quoteResult.loading || cartSaving}>
        <div className="checkout-summary-heading"><ShoppingBasket aria-hidden="true" /><h2 id="checkout-basket-heading">Your order <span>({units(count)})</span></h2><Link to="/cart">Edit basket</Link></div>
        {quote ? <div className="one-checkout-parts">{quote.parts.map(part=><section key={`${part.seller.slug}:${part.kind}`} aria-label={`From ${part.seller.name}`}>
          <h3><Store size={15} aria-hidden="true" />{part.seller.name}{part.kind==="preorder" && <span className="one-checkout-tag">Pre-order</span>}</h3>
          <ul>{part.items.map(line=><li key={lineKey(quoted(line.product,line.variant))}><span>{line.quantity} × {line.name}</span><b>{money(line.lineTotal)}</b></li>)}</ul>
          <p>Delivery {part.deliveryFee===0 ? "free" : money(part.deliveryFee)}</p>
        </section>)}</div> : <p className="checkout-panel-description" role="status">Calculating...</p>}
        <dl className="checkout-totals"><div><dt>Subtotal</dt><dd>{calculating ? "Calculating..." : money(add("subtotal"))}</dd></div>
          <div><dt>Delivery <span title="One fee for each delivery, and a smaller charge for each extra seller the rider collects from on the way."><Info size={16} aria-label="Delivery fee information" /></span></dt><dd>{noAddress ? "Choose an address" : calculating ? "Calculating..." : add("deliveryFee")===0 ? "Free" : money(add("deliveryFee"))}</dd></div>
          {(quote ? add("tax")>0 : pricing?.taxRate!==0) && <div><dt>{taxLabel(pricing?.taxRate)}</dt><dd>{calculating ? "Calculating..." : money(add("tax"))}</dd></div>}</dl>
        <div className="checkout-total"><strong>Total</strong><b>{calculating ? "Calculating..." : noAddress ? <>{money(add("subtotal")+add("tax"))}<small className="checkout-total-note"> + delivery</small></> : money(quote.total)}</b></div>
        {quote?.preorder && quote.now && <p className="checkout-panel-description">Pay {money(quote.now.total)} when your goods in stock arrive, and {money(quote.preorder.total)} when your pre-order arrives.</p>}
        <ul className="checkout-trust" aria-label="About this checkout">
          <li><ShieldCheck aria-hidden="true" /><span>Safe &amp; secure checkout</span></li>
          <li><LockKeyhole aria-hidden="true" /><span>Your details are protected</span></li>
          <li><Truck aria-hidden="true" /><span>Pay on delivery</span></li>
        </ul>
      </aside>
    </div>
  </div>;
}
