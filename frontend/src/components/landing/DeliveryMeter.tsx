import { Banknote, Check, Truck } from "lucide-react";
import { useCart } from "../../context/CartContext";
import { usePricing } from "../../hooks/usePricing";
import { useNearViewport } from "../../hooks/useNearViewport";

export default function DeliveryMeter() {
  const { ref, near } = useNearViewport();
  const { pricing, estimate } = usePricing(near);
  const { items, setIsCartOpen } = useCart();
  const money = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: pricing?.currency ?? "GHS" });
  const subtotal = items.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
  const totals = estimate(subtotal);

  return (
    <section ref={ref} id="delivery-info" className="delivery-meter" aria-label="Delivery information">
      <div className="delivery-meter-row">
        <span className="delivery-meter-icon" aria-hidden="true"><Truck /></span>
        <div className="delivery-meter-text">
          <p className="delivery-meter-title">Delivery across Accra</p>
          <p className="delivery-meter-detail"><Banknote aria-hidden="true" /> Cash on delivery</p>
        </div>
        <details className="delivery-fees" id="delivery-fees">
          <summary>See delivery fees</summary>
          <div className="delivery-fees-panel">
            {pricing
              ? <p>{money(pricing.deliveryFee)} delivery. Free on orders over {money(pricing.freeDeliveryOver)}.</p>
              : <p>Your delivery fee is shown at checkout.</p>}
            {items.length > 0 && totals && (
              <div className="delivery-fees-basket">
                <p role="status">{totals.deliveryFee === 0
                  ? <><Check aria-hidden="true" /> Your basket qualifies for free delivery.</>
                  : `${money(Math.max(.01, totals.toFreeDelivery))} away from free delivery.`}</p>
                <button type="button" onClick={() => setIsCartOpen(true)}>View basket</button>
              </div>
            )}
          </div>
        </details>
      </div>
    </section>
  );
}
