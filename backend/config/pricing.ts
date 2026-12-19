/**
 * Order pricing: the one place the currency, tax, free-delivery level and default delivery fee are defined.
 *
 * Module: configuration. The storefront reads `pricing` through GET /api/orders/pricing; services/orders.ts
 * (quoteCart) and controllers/cartController.ts price orders with orderTotals.
 * Vendor checkout: the delivery fee of one seller's order comes from services/deliveryFees.ts (a DeliveryRate from the
 * seller's pickup region to the customer's region). `deliveryFee` here is the default for any route without a rate,
 * and `storeRegion` is where GreenFarm's own orders are collected. Free delivery over `freeDeliveryOver` applies to
 * every order, whatever its rate.
 *
 * Money: amounts are cedis with at most two decimals, as stored on orders. roundMoney keeps every result to pesewas.
 */
export const pricing = {
  currency: "GHS",
  freeDeliveryOver: 250,
  deliveryFee: 23,
  taxRate: 0.1,
  // GreenFarm's own store (Spintex Road, Accra): the pickup region of GreenFarm's orders.
  storeRegion: "Greater Accra",
} as const;

export const roundMoney = (value: number) => Math.round(value * 100) / 100;

/**
 * One order's totals from its subtotal. `fee` is the order's delivery rate (services/deliveryFees.ts); left out, the
 * default fee. Delivery is free over pricing.freeDeliveryOver either way.
 */
export function orderTotals(subtotal: number, fee: number = pricing.deliveryFee) {
  const deliveryFee = subtotal > pricing.freeDeliveryOver ? 0 : fee;
  const tax = roundMoney(subtotal * pricing.taxRate);
  return { subtotal: roundMoney(subtotal), deliveryFee, tax, total: roundMoney(subtotal + deliveryFee + tax) };
}
