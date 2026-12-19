/**
 * CheckoutPayment: the payment step of checkout. Module: components/Checkout; used by pages/Checkout.tsx.
 *
 * Cash on delivery is the only method; card payment is shown as unavailable. Nothing is collected online.
 * Props: setStep (back to delivery, on to review), paymentMethod, setPaymentMethod, disabled (the quote isn't ready).
 */
import { ArrowLeft, ArrowRight, Banknote, CreditCard, ShieldCheck } from "lucide-react";

interface Props {
  setStep: (step:string) => void;
  paymentMethod: string;
  setPaymentMethod: (value:string) => void;
  disabled: boolean;
}
export default function CheckoutPayment({setStep,paymentMethod,setPaymentMethod,disabled}:Props) {
  return <section className="checkout-panel checkout-payment" aria-labelledby="checkout-payment-heading">
    <div className="checkout-panel-heading"><CreditCard aria-hidden="true" /><h2 id="checkout-payment-heading">Payment method</h2></div>
    <p className="checkout-panel-description">Choose how you would like to pay.</p>
    <fieldset className="checkout-payment-options"><legend className="sr-only">Payment method</legend>
      <label className="checkout-payment-option is-selected"><input type="radio" name="checkout-payment" checked={paymentMethod==="cash"} value="cash" onChange={() => setPaymentMethod("cash")} /><Banknote aria-hidden="true" /><span><strong>Cash on delivery</strong><small>Pay when your groceries arrive.</small></span></label>
      <label className="checkout-payment-option is-disabled"><input type="radio" name="checkout-payment" disabled checked={false} /><CreditCard aria-hidden="true" /><span><strong>Credit / debit card</strong><small>Not available yet.</small></span></label>
    </fieldset>
    <p className="checkout-payment-note"><ShieldCheck aria-hidden="true" />No payment is collected online. Review your order before placing it.</p>
    <div className="checkout-actions"><button type="button" className="checkout-secondary" onClick={() => setStep("address")}><ArrowLeft aria-hidden="true" />Delivery</button><button type="button" className="checkout-primary" disabled={disabled || paymentMethod!=="cash"} onClick={() => { setStep("review"); window.scrollTo({top:0}); }}>Review order <ArrowRight aria-hidden="true" /></button></div>
  </section>;
}
