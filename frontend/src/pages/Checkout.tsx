import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, ArrowLeft, Check, Info, ShieldCheck, ShoppingBasket, Truck } from "lucide-react";
import toast from "../components/toast/toast";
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
  const {items,cartTotal,reloadCart,updateQuantity,removeFromCart,applyQuote,loading:cartLoading,saving:cartSaving,error:cartError,refresh:refreshCart}=useCart();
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
  const currentStep=!address && !addressesLoading ? "address" : step;
  const currentIndex=steps.findIndex(item=>item.key===currentStep);
  const ready=!!address && !addressesLoading && !addressSaving && !addressesError && !!quote && !quoteResult.loading && !quoteResult.error && !problems.length && !cartLoading && !cartSaving && !cartError;
  const fixCart=()=>{for(const problem of problems){if(problem.reason==="unavailable" || problem.available===0) removeFromCart(problem.productId); else updateQuantity(problem.productId,problem.available);}};
  const placeOrder=async()=>{
    if(!ready || !address || paymentMethod!=="cash" || loading || placing.current) return;
    placing.current=true;setLoading(true);setOrderError("");
    try {
      const {order}=await ordersApi.create({addressId:address._id,paymentMethod:"cash",items:lines,deliveryInstructions:instructions.trim()},checkoutKey);
      await reloadCart().catch(()=>toast.error("Your order was placed. Reload your basket to see the updated cart."));
      toast.success(`Order #${order.number} placed`);
      navigate(`/my-orders/${order._id}`,{replace:true});
    } catch(failure){
      const message=failure instanceof Error ? failure.message : "Unable to place your order";
      setOrderError(message);toast.error(message);quoteResult.reload();
    } finally {placing.current=false;setLoading(false);}
  };

  if(cartLoading) return <div className="checkout-container checkout-status min-h-dvh" role="status">Loading your basket...</div>;
  if(cartError) return <div className="checkout-container checkout-status" role="alert"><p>{cartError}</p><button className="checkout-primary" onClick={refreshCart}>Retry</button></div>;
  if(!items.length) return <div className="checkout-container checkout-status checkout-empty"><ShoppingBasket aria-hidden="true" /><h1>Your basket is empty</h1><p>Add some fresh groceries before checking out.</p><Link to="/products" className="checkout-primary">Browse products</Link></div>;

  return <div className="checkout-container checkout-page">
    <div className="checkout-intro"><Link to="/cart" className="checkout-back"><ArrowLeft size={16} aria-hidden="true" />Back to basket</Link><h1>Checkout</h1><p>Complete your purchase in a few easy steps.</p></div>
    <ol className="checkout-progress" aria-label="Checkout steps">{steps.map((item,index)=><li key={item.key} className={`${index===currentIndex ? "is-current" : index<currentIndex ? "is-complete" : ""}`}><button type="button" disabled={index>currentIndex || loading} onClick={()=>setStep(item.key)} aria-current={index===currentIndex ? "step" : undefined}><span className="checkout-step-number">{index<currentIndex ? <Check size={19} aria-hidden="true" /> : index+1}</span><span>{item.label}</span></button></li>)}</ol>
    <div className="checkout-columns">
      <div className="checkout-form-column">
        {problems.length>0 && <div className="checkout-alert" role="alert"><h2><AlertTriangle size={19} aria-hidden="true" />Some items in your basket changed</h2><ul>{problems.map(problem=><li key={problem.productId}>{problem.reason==="unavailable" ? "A product is no longer available." : problem.available===0 ? `${problem.name} is out of stock.` : `Only ${problem.available} of ${problem.name} left.`}</li>)}</ul><button type="button" disabled={cartSaving} onClick={fixCart}>Update my basket</button></div>}
        {quoteResult.error && <div className="checkout-alert is-error" role="alert"><p>We couldn't check current prices: {quoteResult.error}</p><button type="button" onClick={quoteResult.reload}>Try again</button></div>}
        {orderError && <div className="checkout-alert is-error" role="alert">{orderError}</div>}
        {currentStep==="address" && <CheckoutAddress address={address} setAddress={setAddress} setStep={setStep} instructions={instructions} setInstructions={setInstructions} />}
        {currentStep==="payment" && <CheckoutPayment paymentMethod={paymentMethod} setPaymentMethod={setPaymentMethod} setStep={setStep} disabled={!ready} />}
        {currentStep==="review" && address && <CheckoutReview address={address} items={reviewItems} handlePlaceOrder={placeOrder} loading={loading} disabled={!ready} total={total} instructions={instructions} setStep={setStep} />}
      </div>
      <aside className="checkout-panel checkout-summary" aria-labelledby="checkout-basket-heading" aria-busy={quoteResult.loading || cartSaving}>
        <div className="checkout-summary-heading"><ShoppingBasket aria-hidden="true" /><h2 id="checkout-basket-heading">Your basket <span>({items.reduce((sum,item)=>sum+item.quantity,0)} {items.reduce((sum,item)=>sum+item.quantity,0)===1 ? "item" : "items"})</span></h2><Link to="/cart">Edit basket</Link></div>
        <div className="checkout-basket-items">{items.map(item=>{
          const unitPrice=quote?.items.find(line=>line.product===item.product._id)?.price ?? item.product.price;
          return <div className="checkout-basket-item" key={item.product._id}><img src={sizedImage(item.product.image,200)} alt="" width="100" height="70" /><p><strong>{item.product.name}</strong><span>Qty: {item.quantity}</span></p><b>{money(unitPrice*item.quantity)}</b></div>;
        })}</div>
        <dl className="checkout-totals"><div><dt>Subtotal</dt><dd>{money(subtotal)}</dd></div><div><dt>Delivery fee <span title={freeOver ? `Free delivery on orders over ${money(freeOver)}.` : "Calculated from the store's delivery rules."}><Info size={16} aria-label="Delivery fee information" /></span></dt><dd>{!quote || quoteResult.loading ? "Calculating..." : quote.deliveryFee===0 ? "Free" : money(quote.deliveryFee)}</dd></div><div><dt>Tax {pricing ? `(${Math.round(pricing.taxRate*100)}%)` : ""}</dt><dd>{!quote || quoteResult.loading ? "Calculating..." : money(quote.tax)}</dd></div></dl>
        {pricing && freeOver>0 && <div className="checkout-delivery-progress"><p><Truck aria-hidden="true" /><strong>{quote && !quoteResult.loading && quote.deliveryFee===0 ? "You've unlocked free delivery!" : `Add ${money(progress.remaining)} more for free delivery!`}</strong></p><div className="checkout-delivery-track" role="progressbar" aria-label="Progress towards free delivery" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.percent)}><span style={{width:`${progress.percent}%`}} /></div><div className="checkout-delivery-scale"><span>{money(subtotal)}</span><span>{money(freeOver)}</span></div></div>}
        <div className="checkout-total"><strong>Total to pay</strong><b>{!quote || quoteResult.loading ? "Calculating..." : money(total)}</b></div>
        <div className="checkout-summary-security"><span><ShieldCheck aria-hidden="true" />Safe and secure checkout</span><span className="checkout-payment-label">Cash on delivery</span></div>
      </aside>
    </div>
  </div>;
}
