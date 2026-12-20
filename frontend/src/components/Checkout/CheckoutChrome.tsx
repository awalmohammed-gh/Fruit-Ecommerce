/**
 * The frame around checkout: CheckoutHeader (the GreenFarm logo linking home, and the secure checkout badge) and
 * CheckoutBenefits (fresh produce, delivery and safe payment reminders). Module: components/Checkout; used by
 * pages/Checkout.tsx. No state or API calls.
 */
import { Link } from "react-router-dom";
import { Leaf, LockKeyhole, ShieldCheck, Truck } from "lucide-react";
import StoreIcon from "../brand/StoreIcon";
import "../../pages/checkout.css";

export function CheckoutHeader() {
  return <header className="checkout-header"><div className="checkout-container checkout-header-inner">
    <Link to="/" className="nav-brand" aria-label="GreenFarm home"><StoreIcon size={36} /><span aria-hidden="true">GreenFarm</span></Link>
    <span className="checkout-secure"><LockKeyhole aria-hidden="true" /><span>Secure checkout</span></span>
  </div></header>;
}

export function CheckoutBenefits() {
  return <section className="checkout-benefits" aria-label="Shopping benefits"><div className="checkout-container checkout-benefits-inner">
    <div><Truck aria-hidden="true" /><p><strong>Reliable delivery</strong><span>To your doorstep, across Ghana</span></p></div>
    <div><Leaf aria-hidden="true" /><p><strong>Fresh & quality produce</strong><span>From trusted farms</span></p></div>
    <div><ShieldCheck aria-hidden="true" /><p><strong>Secure checkout</strong><span>Pay safely on delivery</span></p></div>
  </div></section>;
}
