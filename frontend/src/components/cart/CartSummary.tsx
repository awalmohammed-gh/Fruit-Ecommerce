/**
 * CartSummary: the basket page's summary panel. Module: components/cart; used by pages/Cart.tsx.
 *
 * Shows the subtotal for the whole basket (the server's), the savings on offer prices, how delivery is charged (once for
 * each product, or free while GreenFarm has the fee switched off), one "Proceed to checkout" button (pages/Checkout.tsx) and "Keep Shopping" under it.
 *
 * Props: count (items in the basket), subtotal, savings. Nothing here is charged.
 */
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { usePricing } from "../../hooks/usePricing";
import { CHECKOUT_PATH, money } from "./cartShared";

/** The summary panel; see the file comment. */
export default function CartSummary({ count, subtotal, savings }: { count: number; subtotal: number; savings: number }) {
  const { pricing } = usePricing();
  const delivery = !pricing ? "" : pricing.feeEnabled === false ? "Delivery is free. " : "Each product has its own delivery fee. ";
  return (
    <aside aria-labelledby="cart-summary-heading" className="basket-summary">
      <h2 id="cart-summary-heading">Cart summary</h2>
      <p className="basket-summary-total">
        <span>Subtotal ({count} {count === 1 ? "item" : "items"})</span>
        <strong>{money(subtotal)}</strong>
      </p>
      {savings > 0 && <p className="basket-summary-savings">You save <strong>{money(savings)}</strong> on this basket.</p>}
      <p className="basket-summary-note">{delivery}The exact total is worked out at checkout.</p>
      <Link to={CHECKOUT_PATH} className="basket-checkout">Proceed to checkout <ArrowRight aria-hidden="true" /></Link>
      <Link to="/products" className="basket-continue">Keep Shopping</Link>
    </aside>
  );
}
