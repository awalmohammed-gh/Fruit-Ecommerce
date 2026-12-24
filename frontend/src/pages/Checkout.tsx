/**
 * Vendor checkout (/checkout/:vendorSlug). Feature: cart and checkout.
 *
 * One reusable page for every seller: the customer checks out one seller's items from their basket, and that seller
 * gets one order. Other sellers' items stay in the basket for their own checkout. Three steps (delivery address,
 * payment, review) beside a summary priced by the server's seller quote.
 * /checkout without a seller is the one checkout for the whole basket (pages/OneCheckout.tsx, since 2026-12-22): the
 * basket and the cart drawer send customers there. This page stays for links to one seller's checkout, and an older
 * ?seller= link still opens that seller's checkout.
 *
 * Request lifecycle:
 * 1. The basket comes from CartContext (the server cart); this seller's lines are its group (sellerGroups).
 * 2. GET /api/checkout/:vendorSlug/quote?addressId= prices them, with the delivery fee from this seller to the chosen
 *    address. A different address, or any basket change, asks again; until the new quote is in, ordering waits.
 * 3. POST /api/checkout/:vendorSlug/orders sends the address, instructions, the total shown (the server refuses to
 *    charge a different one) and this attempt's Idempotency-Key, so a double click or a retry places one order.
 * 4. The basket reloads (only this seller's lines are gone) and the order's page opens as the confirmation.
 *
 * Pre-orders (?mode=preorder) use the same page for the seller's pre-ordered lines: it says when the goods are expected and
 * that there is nothing to pay now, and the customer ticks that the date is an estimate before placing. The dates shown
 * go back with the order, so changed dates are never accepted unseen.
 *
 * Props: none (the seller comes from the URL). State: step, chosen address, payment method, instructions, the order
 * error and a once-only checkout key. Hooks: useParams, useCart, usePricing, useAddresses, useResource (the quote).
 * Totals: without a delivery address the delivery fee isn't known yet, so "Total to pay" shows the subtotal and tax
 * with "+ delivery" (the server's quote already counts a default fee, which must not be shown as the amount to pay).
 * Loading: "Loading your basket..." and "Calculating..." for totals. Errors: the cart's error with Retry, the quote's
 * error with Try again (also a closed seller), an address GreenFarm can't deliver to, and the order error.
 * Empty: an empty basket, or nothing from this seller in it.
 * Not reusable as a component: one page. The seller slug only says which seller is asked for; the server decides
 * which lines are that seller's and prices everything itself.
 */
import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, ArrowUpRight, CalendarClock, Check, Info, LockKeyhole, ShieldCheck, ShoppingBasket, Store, Truck } from "lucide-react";
import toast, { errorMessage } from "../components/toast/toast";
import { checkoutApi } from "../frontApisRoute/checkout";
import { useResource } from "../hooks/useResource";
import { usePricing } from "../hooks/usePricing";
import { useCart } from "../context/CartContext";
import { useAddresses } from "../hooks/useAddresses";
import type { SavedAddress } from "../frontApisRoute/addresses";
import CheckoutAddress from "../components/Checkout/CheckoutAddress";
import CheckoutPayment from "../components/Checkout/CheckoutPayment";
import CheckoutReview from "../components/Checkout/CheckoutReview";
import { newCheckoutKey } from "../utils/orderLimits";
import { sizedImage, vendorPath } from "../utils/links";
import { deliveryProgress } from "../utils/checkout";
import { lineKey, type LineRef } from "../utils/sellingOptions";
import { checkoutStartPath } from "../utils/sellerGroups";
import { expectedText, type SaleMode } from "../utils/preorders";
import { taxLabel } from "../utils/commission";
import type { QuoteProblem } from "../frontApisRoute/orders";
import OneCheckout from "./OneCheckout";
import "./checkout.css";

const money=(value:number)=>value.toLocaleString("en-GH",{style:"currency",currency:"GHS"});
const steps=[{key:"address",label:"Delivery"},{key:"payment",label:"Payment"},{key:"review",label:"Review"}];
/** The basket line a quote's item or problem is about: its product and the option chosen. */
const quoted=(product:string,variant?:string):LineRef=>({product:{_id:product},variant});
const units=(count:number)=>`${count} ${count===1 ? "item" : "items"}`;

/** What changed about one line, as the customer reads it. */
function problemText(problem:QuoteProblem) {
  const {name,available}=problem;
  if(problem.reason==="unavailable") return name ? `${name}: the option you chose is no longer sold.` : "A product is no longer available.";
  if(problem.reason==="preorder_closed") return `${name} can't be pre-ordered any more.`;
  if(problem.reason==="preorder_full") return available ? `Only ${available} of ${name} can still be pre-ordered.` : `Every ${name} on pre-order has been taken.`;
  if(problem.reason==="customer_limit") return available ? `You can pre-order ${available} more of ${name}.` : `You have already pre-ordered as many of ${name} as one customer can.`;
  return available ? `Only ${available} of ${name} left.` : `${name} is out of stock.`;
}

/** An older /checkout?seller= link: on to that seller's own checkout. */
function CheckoutStart({named}:{named:string}) {
  const {sellerGroups}=useCart();
  return <Navigate to={checkoutStartPath(sellerGroups,named)} replace />;
}

export default function Checkout() {
  const {vendorSlug}=useParams();
  const [params]=useSearchParams();
  const mode:SaleMode=params.get("mode")==="preorder" ? "preorder" : "now";
  const named=params.get("seller");
  // A new seller starts a new checkout: fresh steps, address choice and checkout key.
  if(vendorSlug) return <SellerCheckout key={`${vendorSlug}:${mode}`} slug={vendorSlug} mode={mode} />;
  return named ? <CheckoutStart named={named} /> : <OneCheckout />;
}

function SellerCheckout({slug,mode}:{slug:string;mode:SaleMode}) {
  const preorder=mode==="preorder";
  const navigate=useNavigate();
  const {items:basket,sellerGroups,reloadCart,updateQuantity,removeFromCart,applyQuote,loading:cartLoading,saving:cartSaving,error:cartError,refresh:refreshCart}=useCart();
  const group=sellerGroups.find(entry=>entry.seller.slug===slug && entry.mode===mode);
  const items=group?.items ?? [];
  const otherItems=basket.length-items.length;
  const cartTotal=items.reduce((sum,item)=>sum+item.product.price*item.quantity,0);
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
  // The terms the customer ticked: if the dates change, the tick goes away by itself.
  const [acceptedTerms,setAcceptedTerms]=useState("");
  // The key names everything the quote depends on: the seller, the address and this seller's lines.
  const signature=items.map(item=>`${lineKey(item)}:${item.quantity}`).join(",");
  const quoteKey=items.length && !cartSaving && !cartLoading && !addressesLoading ? `seller-quote:${slug}:${mode}:${address?._id ?? ""}:${signature}` : null;
  const quoteResult=useResource(quoteKey,()=>checkoutApi.quote(slug,address?._id,mode).then(result=>result.quote));
  const quote=quoteResult.data;
  useEffect(()=>{if(quote) applyQuote(quote.items);},[quote,applyQuote]);
  const sellerName=quote?.seller.name ?? group?.seller.name ?? "this seller";
  const subtotal=quote?.subtotal ?? cartTotal;
  const total=quote?.total ?? cartTotal;
  const problems=quote?.problems ?? [];
  const undeliverable=quote?.delivery?.available===false;
  // Zero hides the free-delivery offer: administrators can switch it off, or make every delivery free.
  const freeOver=pricing && pricing.feeEnabled!==false && pricing.freeDeliveryEnabled!==false ? pricing.freeDeliveryOver : 0;
  const progress=deliveryProgress(subtotal,freeOver);
  const calculating=!quote || quoteResult.loading;
  // No address yet: the delivery fee is unknown, so the total can't include it.
  const noAddress=!address && !addressesLoading;
  const reviewItems=(quote?.items ?? []).map(line=>({product:{_id:line.product,name:line.name,unit:line.unit,image:line.image,price:line.price},variant:line.variant,quantity:line.quantity}));
  const currentStep=!address && !addressesLoading ? "address" : step;
  const currentIndex=steps.findIndex(item=>item.key===currentStep);
  // Ordering waits for a fresh quote for this exact address and basket, with delivery available and no problems.
  const ready=!!address && !addressesLoading && !addressSaving && !addressesError && !!quote?.delivery && !undeliverable && !quoteResult.loading && !quoteResult.error && !problems.length && !cartLoading && !cartSaving && !cartError && (!preorder || !!quote.preorder);
  const terms=quote?.preorder?.terms;
  const accepted=!preorder || (!!terms && acceptedTerms===terms);
  const fixCart=()=>{for(const problem of problems){const line=quoted(problem.productId,problem.variantId);if(problem.reason==="unavailable" || problem.available===0) removeFromCart(line); else updateQuantity(line,problem.available);}
    // A line the basket no longer shows changes nothing on this page when it goes, so ask for the new quote ourselves.
    quoteResult.reload();};
  const placeOrder=async()=>{
    if(!ready || !accepted || !address || !quote || paymentMethod!=="cash" || loading || placing.current) return;
    placing.current=true;setLoading(true);setOrderError("");
    try {
      const {order}=await checkoutApi.place(slug,{addressId:address._id,deliveryInstructions:instructions.trim(),expectedTotal:quote.total,...(preorder && terms && {mode,acceptedTerms:true,expectedTerms:terms})},checkoutKey);
      await reloadCart().catch(()=>toast.error("Your order was placed. Reload your basket to see the updated cart."));
      toast.success(`${preorder ? "Pre-order" : "Order"} #${order.number} placed with ${sellerName}`);
      navigate(`/my-orders/${order._id}`,{replace:true,state:{placed:true}});
    } catch(failure){
      // Nothing was placed. A changed total or basket shows the new quote; the customer reviews and tries again.
      const message=errorMessage(failure, "Unable to place your order");
      setOrderError(message);toast.error(message);quoteResult.reload();
    } finally {placing.current=false;setLoading(false);}
  };

  if(cartLoading) return <div className="checkout-container checkout-status min-h-dvh" role="status">Loading your basket...</div>;
  if(cartError) return <div className="checkout-container checkout-status" role="alert"><p>{cartError}</p><button className="checkout-primary" onClick={refreshCart}>Retry</button></div>;
  if(!items.length && basket.length) return <div className="checkout-container checkout-status checkout-empty"><ShoppingBasket aria-hidden="true" /><h1>{preorder ? "No pre-orders from this seller in your basket" : "Nothing from this seller in your basket"}</h1><p>Their items may have been removed or bought already. Your other items are still in your basket.</p><Link to="/cart" className="checkout-primary">Go to your basket</Link></div>;
  if(!items.length) return <div className="checkout-container checkout-status checkout-empty"><ShoppingBasket aria-hidden="true" /><h1>Your basket is empty</h1><p>Add some fresh groceries before checking out.</p><Link to="/products" className="checkout-primary">Browse products</Link></div>;

  const count=items.reduce((sum,item)=>sum+item.quantity,0);
  return <div className="checkout-container checkout-page">
    <div className="checkout-intro"><Link to="/cart" className="checkout-back"><ArrowLeft size={16} aria-hidden="true" />Back to basket</Link><h1>{preorder ? "Pre-order" : "Checkout"}</h1><p>Complete your {preorder ? "pre-order" : "order"} from {sellerName} in a few easy steps.</p>
      <div className="checkout-seller-card">
        {quote?.seller.logo ? <img src={sizedImage(quote.seller.logo,96)} alt="" width="48" height="48" /> : <span className="checkout-seller-mark" aria-hidden="true"><Store size={22} /></span>}
        <p><span>{preorder ? "Pre-ordering from" : "Ordering from"}</span><span className="checkout-seller-name"><strong>{sellerName}</strong> <span>· {units(count)}</span></span></p>
        {/* How the customer pays: at the door, so the card says it before the steps begin. */}
        <div className="checkout-seller-pay"><Truck aria-hidden="true" /><span><strong>Payment on delivery</strong><span>{preorder ? "Nothing to pay now. " : ""}Pay cash{mobileMoney ? " or mobile money" : ""} when your order arrives.</span></span></div>
        <Link to={vendorPath(slug)}>Visit shop<ArrowUpRight size={16} aria-hidden="true" /></Link>
      </div>
      {otherItems>0 && <p className="checkout-seller-only"><Store size={16} aria-hidden="true" />Only {sellerName}'s {preorder ? "pre-orders" : "items in stock"} are in this order. {otherItems===1 ? "Your other item stays in your basket for its own checkout." : `Your other ${units(otherItems)} stay in your basket for their own checkout.`}</p>}
      {quote?.preorder && <p className="checkout-seller-only checkout-preorder-date"><CalendarClock size={16} aria-hidden="true" /><span><strong>Expected {expectedText(quote.preorder)}.</strong> {items.length>1 && "Everything in this pre-order comes together, when the last of it has arrived. "}Nothing to pay now.</span></p>}
    </div>
    <ol className="checkout-progress" aria-label="Checkout steps">{steps.map((item,index)=><li key={item.key} className={`${index===currentIndex ? "is-current" : index<currentIndex ? "is-complete" : ""}`}><button type="button" disabled={index>currentIndex || loading} onClick={()=>setStep(item.key)} aria-current={index===currentIndex ? "step" : undefined}><span className="checkout-step-number">{index<currentIndex ? <Check size={19} aria-hidden="true" /> : index+1}</span><span>{item.label}</span></button></li>)}</ol>
    <div className="checkout-columns">
      <div className="checkout-form-column">
        {problems.length>0 && <div className="checkout-alert" role="alert"><h2><AlertTriangle size={19} aria-hidden="true" />Some items in your basket changed</h2><ul>{problems.map(problem=><li key={lineKey(quoted(problem.productId,problem.variantId))}>{problemText(problem)}</li>)}</ul><button type="button" disabled={cartSaving} onClick={fixCart}>Update my basket</button></div>}
        {undeliverable && <div className="checkout-alert is-error" role="alert"><p>GreenFarm can't deliver {sellerName}'s orders to {quote?.delivery?.region} yet. Choose another delivery address.</p></div>}
        {quoteResult.error && <div className="checkout-alert is-error" role="alert"><p>We couldn't check current prices: {quoteResult.error}</p><button type="button" onClick={quoteResult.reload}>Try again</button></div>}
        {orderError && <div className="checkout-alert is-error" role="alert">{orderError}</div>}
        {currentStep==="address" && <CheckoutAddress address={address} setAddress={setAddress} setStep={setStep} instructions={instructions} setInstructions={setInstructions} />}
        {currentStep==="payment" && <CheckoutPayment mobileMoney={mobileMoney} paymentMethod={paymentMethod} setPaymentMethod={setPaymentMethod} setStep={setStep} disabled={!ready} />}
        {currentStep==="review" && address && <CheckoutReview mobileMoney={mobileMoney} address={address} seller={sellerName} items={reviewItems} handlePlaceOrder={placeOrder} loading={loading} disabled={!ready} total={total} instructions={instructions} setStep={setStep}
          preorder={quote?.preorder && {expected:expectedText(quote.preorder),notes:[...new Set(quote.items.flatMap(line=>line.preorder?.note ? [`${line.name}: ${line.preorder.note}`] : []))],accepted,onAccept:checked=>setAcceptedTerms(checked && terms ? terms : "")}} />}
      </div>
      <aside className="checkout-panel checkout-summary" aria-labelledby="checkout-basket-heading" aria-busy={quoteResult.loading || cartSaving}>
        <div className="checkout-summary-heading"><ShoppingBasket aria-hidden="true" /><h2 id="checkout-basket-heading">Your order <span>({units(count)})</span></h2><Link to="/cart">Edit basket</Link></div>
        <div className="checkout-basket-items">{items.map(item=>{
          const line=quote?.items.find(entry=>lineKey(quoted(entry.product,entry.variant))===lineKey(item));
          return <div className="checkout-basket-item" key={lineKey(item)}><img src={sizedImage(item.product.image,200)} alt="" width="100" height="70" /><p><strong>{item.product.name}</strong><span>{item.quantity} × {money(line?.price ?? item.product.price)} • {item.product.unit}</span></p><b>{money(line?.lineTotal ?? (line?.price ?? item.product.price)*item.quantity)}</b></div>;
        })}</div>
        <dl className="checkout-totals"><div><dt>Subtotal</dt><dd>{money(subtotal)}</dd></div><div><dt>Delivery fee <span title={`GreenFarm's fee to deliver ${sellerName}'s order to your address.${freeOver ? ` Free on orders over ${money(freeOver)}.` : ""}`}><Info size={16} aria-label="Delivery fee information" /></span></dt><dd>{noAddress ? "Choose an address" : calculating ? "Calculating..." : undeliverable ? "Not available" : quote.deliveryFee===0 ? "Free" : money(quote.deliveryFee)}</dd></div>{(quote ? quote.tax>0 : pricing?.taxRate!==0) && <div><dt>{taxLabel(pricing?.taxRate)}</dt><dd>{calculating ? "Calculating..." : money(quote.tax)}</dd></div>}</dl>
        {pricing && freeOver>0 && !undeliverable && <div className="checkout-delivery-progress"><p><Truck aria-hidden="true" /><strong>{quote && !quoteResult.loading && quote.deliveryFee===0 ? "You've unlocked free delivery!" : `Add ${money(progress.remaining)} more from ${sellerName} for free delivery!`}</strong></p><div className="checkout-delivery-track" role="progressbar" aria-label="Progress towards free delivery" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.percent)}><span style={{width:`${progress.percent}%`}} /></div><div className="checkout-delivery-scale"><span>{money(subtotal)}</span><span>{money(freeOver)}</span></div></div>}
        <div className="checkout-total"><strong>Total to pay</strong><b>{calculating ? "Calculating..." : noAddress ? <>{money(quote.subtotal+quote.tax)}<small className="checkout-total-note"> + delivery</small></> : money(total)}</b></div>
        <ul className="checkout-trust" aria-label="About this checkout">
          <li><ShieldCheck aria-hidden="true" /><span>Safe &amp; secure checkout</span></li>
          <li><LockKeyhole aria-hidden="true" /><span>Your details are protected</span></li>
          <li><Truck aria-hidden="true" /><span>Pay on delivery</span></li>
        </ul>
      </aside>
    </div>
  </div>;
}
