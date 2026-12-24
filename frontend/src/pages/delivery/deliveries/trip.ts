/**
 * A trip on the Deliveries page: one checkout from several sellers, collected seller by seller and delivered together
 * with one code and one payment (backend/services/trips.ts). Module: pages/delivery/deliveries.
 */
import type { PartnerDelivery } from "../../../frontApisRoute/delivery";
import { tripStepLabel } from "../../../utils/oneCheckout";

/** The trip this order is a part of, or null when it travels alone. */
export const tripOf = (order: PartnerDelivery["order"]) => (order?.trip && order.trip.parts.length > 1 ? order.trip : null);

/** "Part 1 of 2: ...", or null for an order travelling alone. */
export function tripLine(order: PartnerDelivery["order"]) {
  const trip = tripOf(order);
  return trip && order ? tripStepLabel(Math.max(0, trip.parts.findIndex((part) => part._id === order._id)), trip.parts.length) : null;
}
