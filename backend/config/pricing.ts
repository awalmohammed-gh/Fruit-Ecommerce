/**
 * Order pricing: the currency and tax, and the delivery charges a new store starts with.
 *
 * Module: configuration. services/orders.ts (quoteCart) and controllers/cartController.ts price orders with orderTotals.
 * Delivery charges are administrators' to change (Delivery rates page): the values here apply only until they are
 * first saved. Read the current ones with deliveryCharges (services/deliveryFees.ts), never from `pricing`.
 * Every product carries its own delivery fee (since 2026-12-24): the fee is a DeliveryRate from the seller's pickup region
 * to the customer's region, once for each different product, however many of it are bought. `deliveryFee` is for any route
 * without a rate, and `storeRegion` is where GreenFarm's own orders are collected.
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

/** The delivery charges in force (models/DeliverySettings.ts): the fee and the free-delivery level, each on or off. */
export interface DeliveryCharges { feeEnabled: boolean; deliveryFee: number; freeDeliveryEnabled: boolean; freeDeliveryOver: number;
  /** The tax in force as a fraction (0.1 is 10%), 0 while administrators have it switched off (models/FinanceSettings.ts). */
  taxRate: number }

/** How many different products are bought: two sizes of one product, or five of it, are one product. */
export const productCount = (productIds: { toString(): string }[]) => new Set(productIds.map(String)).size;

/**
 * One order's totals from its subtotal and its number of different products (productCount). `fee` is what the route costs
 * for one product (services/deliveryFees.ts); left out, the default fee. Delivery is free when the fee is switched off,
 * and above the free-delivery level when that is on.
 */
export function orderTotals(subtotal: number, products: number, charges: DeliveryCharges, fee: number = charges.deliveryFee) {
  const free = !charges.feeEnabled || (charges.freeDeliveryEnabled && subtotal > charges.freeDeliveryOver);
  const deliveryFee = free ? 0 : roundMoney(fee * products);
  const tax = roundMoney(subtotal * charges.taxRate);
  return { subtotal: roundMoney(subtotal), deliveryFee, tax, total: roundMoney(subtotal + deliveryFee + tax) };
}
