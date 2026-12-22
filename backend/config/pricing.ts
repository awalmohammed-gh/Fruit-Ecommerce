/**
 * Order pricing: the currency and tax, and the delivery charges a new store starts with.
 *
 * Module: configuration. services/orders.ts (quoteCart) and controllers/cartController.ts price orders with orderTotals.
 * Delivery charges are administrators' to change (Delivery rates page): the values here apply only until they are
 * first saved. Read the current ones with deliveryCharges (services/deliveryFees.ts), never from `pricing`.
 * The fee of one seller's order is a DeliveryRate from the seller's pickup region to the customer's region;
 * `deliveryFee` is for any route without a rate, and `storeRegion` is where GreenFarm's own orders are collected.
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
  taxRate: number;
  /** Added to a trip's fee for each seller after the first (models/DeliverySettings.ts); 0 when not set. */
  extraPickupFee?: number }

/**
 * One order's totals from its subtotal. `fee` is the order's delivery rate (services/deliveryFees.ts); left out, the
 * default fee. Delivery is free when the fee is switched off, and above the free-delivery level when that is on.
 */
export function orderTotals(subtotal: number, charges: DeliveryCharges, fee: number = charges.deliveryFee) {
  const free = !charges.feeEnabled || (charges.freeDeliveryEnabled && subtotal > charges.freeDeliveryOver);
  const deliveryFee = free ? 0 : fee;
  const tax = roundMoney(subtotal * charges.taxRate);
  return { subtotal: roundMoney(subtotal), deliveryFee, tax, total: roundMoney(subtotal + deliveryFee + tax) };
}
