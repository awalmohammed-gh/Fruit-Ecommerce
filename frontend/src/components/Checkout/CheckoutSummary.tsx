/**
 * CheckoutSummary: the amounts, the pre-order agreement and the one "Place order" button. Module: components/Checkout;
 * used by pages/Checkout.tsx.
 *
 * Every amount is the server's. The button waits, and says why, while prices are worked out, without an address, while
 * offline (an order is only placed by the server), and until the shopper ticks that a pre-order's date is an estimate.
 * Props: checkout (hooks/useCheckout.ts), count (items being bought), pricing (the store's delivery and tax rules).
 */
import { ArrowRight, ShieldCheck, Truck } from "lucide-react";
import type { useCheckout } from "../../hooks/useCheckout";
import type { usePricing } from "../../hooks/usePricing";
import { useConnection } from "../../pwa/connection";
import { deliveryProgress } from "../../utils/checkout";
import { taxLabel } from "../../utils/commission";
import { productsIn, summaryTotals } from "../../utils/oneCheckout";
import { money } from "../cart/cartShared";

interface Props { checkout: ReturnType<typeof useCheckout>; count: number; pricing: ReturnType<typeof usePricing>["pricing"] }

export default function CheckoutSummary({ checkout, count, pricing }: Props) {
  const { quote, calculating, noAddress, accepted, ready, placing } = checkout;
  const offline = useConnection() !== "online";
  const totals = quote && summaryTotals(quote);
  // Every product carries its own delivery fee, so say how many the amount is for.
  const products = quote && totals?.deliveryFee ? productsIn(quote) : 0;
  const shown = (amount: number) => (calculating ? "Calculating…" : money(amount));
  // Zero hides the free-delivery offer: administrators can switch it off, or make every delivery free.
  const freeOver = pricing && pricing.feeEnabled !== false && pricing.freeDeliveryEnabled !== false ? pricing.freeDeliveryOver : 0;
  const progress = quote?.now && freeOver > 0 && quote.now.deliveryFee > 0 ? deliveryProgress(quote.now.subtotal, freeOver) : null;
  const label = placing ? "Placing your order…"
    : noAddress ? "Add a delivery address"
    : offline ? "Waiting for a connection…"
    : !ready ? (calculating ? "Checking your order…" : "Check the message above")
    : !accepted ? "Tick the box to continue"
    : `Place order · ${money(quote?.total ?? 0)}`;

  return (
    <aside className="checkout-card checkout-summary" aria-labelledby="checkout-summary-heading" aria-busy={calculating}>
      <h2 id="checkout-summary-heading">Order summary</h2>
      <dl>
        <div><dt>Items ({count})</dt><dd>{shown(totals?.subtotal ?? 0)}</dd></div>
        <div><dt>Delivery{products > 1 && !noAddress && ` (${products} products)`}</dt><dd>{noAddress ? "Add an address" : !calculating && totals?.deliveryFee === 0 ? "Free" : shown(totals?.deliveryFee ?? 0)}</dd></div>
        {(totals ? totals.tax > 0 : pricing?.taxRate !== 0) && <div><dt>{taxLabel(pricing?.taxRate)}</dt><dd>{shown(totals?.tax ?? 0)}</dd></div>}
        <div className="checkout-total">
          <dt>Total</dt>
          <dd>{calculating || !totals ? "Calculating…" : noAddress ? <>{money(totals.subtotal + totals.tax)} <small>+ delivery</small></> : money(quote.total)}</dd>
        </div>
      </dl>
      {progress && !noAddress && (
        <div className="checkout-free">
          <p><Truck aria-hidden="true" /> <span>Add <strong>{money(progress.remaining)}</strong> more for free delivery</span></p>
          <span role="progressbar" aria-label="Progress towards free delivery" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.percent)}><span style={{ width: `${progress.percent}%` }} /></span>
        </div>
      )}
      {quote?.terms && (
        <div className="checkout-preorder">
          <p>Nothing to pay now for your pre-order. The price and delivery fee stay as shown, we tell you when it arrives or if the date changes, and you can cancel free of charge until it is packed.</p>
          <label>
            <input type="checkbox" checked={accepted} disabled={placing} onChange={(event) => checkout.acceptDates(event.target.checked)} />
            <span>I understand that the date is an estimate, and that my pre-order may come earlier or later.</span>
          </label>
        </div>
      )}
      <button type="button" className="checkout-primary" disabled={!ready || !accepted || offline || placing} onClick={() => { void checkout.place(); }}>
        {label} {ready && accepted && !offline && !placing && <ArrowRight aria-hidden="true" />}
      </button>
      {offline && !placing && <p className="checkout-small" role="status">Your order hasn't been sent. You can place it as soon as you're back online; your cart and details are kept.</p>}
      <p className="checkout-small"><ShieldCheck aria-hidden="true" /> <span>Nothing is paid online. You pay when your order arrives.</span></p>
    </aside>
  );
}
