/**
 * usePricing: the server's delivery and tax rules, for estimates before checkout (the cart drawer). Module: hooks.
 * Also says whether riders take mobile money. The order itself is always priced by the server. Public data, fetched once per visit and only when needed.
 */
import { useState } from "react";
import { ordersApi } from "../frontApisRoute/orders";
import { useResource } from "./useResource";

let pending: ReturnType<typeof ordersApi.pricing> | null = null;
const loadPricing = () => {
  pending ??= ordersApi.pricing().catch((error) => { pending = null; throw error; });
  return pending;
};

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Delivery and tax rules from the server, for showing estimates before checkout.
 * The order itself is always priced by the server.
 * `needed` false: nothing is fetched yet (the cart drawer is mounted on every page but rarely open).
 * Once fetched, the rules are shared for the rest of the visit.
 */
export function usePricing(needed = true) {
  const [wanted, setWanted] = useState(needed);
  if (needed && !wanted) setWanted(true);
  const { data } = useResource(wanted ? "pricing" : null, loadPricing);
  const pricing = data?.pricing ?? null;
  /** `products`: how many different products, because each one carries the delivery fee. */
  const estimate = (subtotal: number, products: number) => {
    if (!pricing) return null;
    // Administrators can switch the delivery fee off (delivery is then free) and the free-delivery level off.
    const free = pricing.feeEnabled === false || (pricing.freeDeliveryEnabled !== false && subtotal > pricing.freeDeliveryOver);
    const deliveryFee = free ? 0 : round(pricing.deliveryFee * products);
    const tax = round(subtotal * pricing.taxRate);
    return { deliveryFee, tax, total: round(subtotal + deliveryFee + tax), toFreeDelivery: Math.max(0, round(pricing.freeDeliveryOver - subtotal)) };
  };
  return { pricing, estimate, mobileMoney: data?.payments?.mobileMoney ?? false };
}
