/**
 * Order pricing: the currency and tax, and the delivery charges a new store starts with.
 *
 * Module: configuration. services/orders.ts (quoteCart) and controllers/cartController.ts price orders with orderTotals.
 * Delivery charges are administrators' to change (Delivery rates page): the values here apply only until they are
 * first saved. Read the current ones with deliveryCharges (services/deliveryFees.ts), never from `pricing`.
 * Every product carries its own delivery fee (since 2026-12-24): the route's fee, once for each different product, however
 * many of it are bought. What a route costs follows the pricing method (deliveryMethods): `deliveryFee` everywhere, the
 * route's own DeliveryRate, or its distance. `storeRegion` and `storeTown` are where GreenFarm's own orders are collected.
 *
 * Money: amounts are cedis with at most two decimals, as stored on orders. roundMoney keeps every result to pesewas.
 */
/**
 * How a delivery fee is worked out (services/deliveryFees.ts): the standard fee everywhere, the saved price of each route,
 * or the distance between the two towns.
 */
export const deliveryMethods = ["fixed", "zone", "distance"] as const;
export type DeliveryMethod = typeof deliveryMethods[number];

export const pricing = {
  currency: "GHS",
  freeDeliveryOver: 250,
  deliveryFee: 23,
  // Routes with their own price have always counted, so that is the method until administrators choose another.
  method: "zone",
  distanceBase: 10,
  distancePerKm: 1.5,
  taxRate: 0.1,
  // GreenFarm's own store (Spintex Road, Accra): where GreenFarm's orders are collected. The town is one of config/towns.ts.
  storeRegion: "Greater Accra",
  storeTown: "Spintex / East Airport",
} as const;

export const roundMoney = (value: number) => Math.round(value * 100) / 100;

/** The delivery charges in force (models/DeliverySettings.ts): the fee and the free-delivery level, each on or off. */
export interface DeliveryCharges { feeEnabled: boolean; deliveryFee: number; freeDeliveryEnabled: boolean; freeDeliveryOver: number;
  method: DeliveryMethod;
  /** By distance: what every delivery starts at, and what each kilometre adds. */
  distanceBase: number; distancePerKm: number;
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
