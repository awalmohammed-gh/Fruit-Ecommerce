/**
 * The marketplace's pre-order rules, in one place. Module: pre-orders.
 *
 * Used by models/preorderOptions.ts, models/Order.ts, services/preorders.ts, services/preorderFulfilment.ts and the
 * product form's validation. Changing a number here changes the rule everywhere; orders already placed keep the
 * terms they were placed with. The storefront mirrors the numbers it shows (frontend/src/utils/preorders.ts).
 */
import { orderLimits } from './orderLimits.js';

export const preorderPolicy = {
  /** How far ahead goods may be expected. */
  maxDaysAhead: 180,
  /** The most a seller may offer in one opening. */
  maxLimit: 100_000,
  /** The most of one option a seller may allow one customer. The basket's own limit, so the two never disagree. */
  maxPerCustomer: orderLimits.maxPerProduct,
  /** Pre-orders one customer may have waiting at the same time, across every seller. */
  maxOpenPerCustomer: 5,
  /** Shoppers see how many places are left only when there are this many or fewer. */
  showPlacesBelow: 10,
  /** The note a seller may add for customers. */
  maxNote: 300,
  /** Goods one arrival may record. */
  maxArrival: 1_000_000,
  /** Which version of the terms a customer accepted, stored on the order. Change it when the wording changes. */
  termsVersion: '2026-12',
} as const;

/** Why a seller or GreenFarm can't supply a pre-order, as shown to the customer. The code is what is stored. */
export const preorderCancelReasons = {
  'not-supplied': "the goods couldn't be supplied",
  quality: "the goods that came weren't good enough to sell",
  shortage: 'not enough of the goods came',
  other: "the seller can't fulfil it",
} as const;
export type PreorderCancelReason = keyof typeof preorderCancelReasons;
export const isPreorderCancelReason = (value: unknown): value is PreorderCancelReason =>
  typeof value === 'string' && Object.hasOwn(preorderCancelReasons, value);
