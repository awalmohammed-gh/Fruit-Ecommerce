import { Link } from "react-router-dom";
import { ArrowRight, Check, Truck } from "lucide-react";
import { useCart } from "../../context/CartContext";
import { usePricing } from "../../hooks/usePricing";
import { useNearViewport } from "../../hooks/useNearViewport";

/**
 * The delivery terms, straight from the server's pricing rules, and how far the shopper's basket is from free
 * delivery. Sits just under the hero: the first thing a grocery shopper weighs is what delivery will cost.
 */
export default function DeliveryMeter() {
  const { ref, near } = useNearViewport();
  const { pricing, estimate } = usePricing(near);
  const { items, setIsCartOpen } = useCart();
  const money = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: pricing?.currency ?? "GHS" });
  const subtotal = items.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
  const threshold = pricing?.freeDeliveryOver ?? 0;
  const free = !!pricing && subtotal > threshold;
  // Free delivery needs a basket *over* the threshold, so a basket of exactly that much is still a pesewa short.
  const toGo = Math.max(0.01, estimate(subtotal)?.toFreeDelivery ?? 0);
  const progress = threshold ? Math.min(1, subtotal / threshold) : 0;
  const hasBasket = items.length > 0;

  let title: string, detail: string;
  if (!pricing) {
    // Until the rules arrive, a line that's true either way (same height, so nothing moves when they do).
    title = "Fresh groceries, delivered across Accra"; detail = "Shop the market and we'll bring it to your door.";
  } else if (!hasBasket) {
    title = `Free delivery on orders over ${money(threshold)}`; detail = `Below that, a flat ${money(pricing.deliveryFee)} anywhere we deliver in Accra.`;
  } else if (free) {
    title = "You've unlocked free delivery"; detail = `Your basket is ${money(subtotal)}. Delivery is on us.`;
  } else {
    title = `${money(toGo)} away from free delivery`; detail = `Your basket is ${money(subtotal)}. Delivery is ${money(pricing.deliveryFee)} until you pass ${money(threshold)}.`;
  }

  return (
    <section ref={ref} className={`delivery-meter${free ? " is-free" : ""}`} aria-label="Delivery">
      <span className="delivery-meter-icon" aria-hidden="true">{free ? <Check /> : <Truck />}</span>
      <div className="delivery-meter-text" aria-live="polite">
        <p className="delivery-meter-title">{title}</p>
        <p className="delivery-meter-detail">{detail}</p>
      </div>
      {pricing && hasBasket && (
        <div className="delivery-meter-bar" role="progressbar" aria-label="Progress to free delivery" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
          <span style={{ transform: `scaleX(${progress})` }} />
        </div>
      )}
      {hasBasket
        ? <button type="button" className="home-button" onClick={() => setIsCartOpen(true)}>{free ? "Review basket" : "View basket"} <ArrowRight aria-hidden="true" /></button>
        : <Link to="/products" className="delivery-meter-link">Browse everything <ArrowRight aria-hidden="true" /></Link>}
    </section>
  );
}
