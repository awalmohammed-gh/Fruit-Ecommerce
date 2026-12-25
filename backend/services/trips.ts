/**
 * Trips: the parts of one checkout that one rider collects from several sellers and brings together (since 2026-12-22).
 *
 * Purpose: a customer who buys from several sellers checks out once (services/oneCheckout.ts). Each seller still gets
 * its own order, but the parts collected in the same region share a trip ID (Order.trip) and one delivery code. The
 * rider then works the trip as one delivery: GreenFarm assigns every part to the same rider at once (services/delivery.ts
 * assignOrder), the rider confirms each seller's pickup separately ("Picked Up" per part), starts the delivery for all
 * of them together, checks the customer's code once, and takes one payment for the whole trip (cash, typed mobile money,
 * or one Paystack request; services/paystack.ts). Every part is then delivered and paid in the same transaction.
 * Module: delivery. Used by controllers/deliveryController.ts, services/delivery.ts, services/paystack.ts,
 * controllers/orderController.ts and controllers/momoController.ts.
 *
 * Money stays per part: each part keeps its own payment record with its own amount (its total), so rider cash
 * hand-ins, the office's mobile money checks, commission, seller earnings, payouts and refunds work exactly as for any
 * order. A typed mobile money transaction ID covers the whole trip: the first part keeps it as typed and the others get
 * "-2", "-3"... after it (paymentReference), because a transaction ID can only be used once.
 * The customer hears once per step: the trip's lead part (the first one not cancelled) tells them; the other parts only
 * send their payment receipts.
 * An order leaves its trip when the customer sends their own rider for it (controllers/orderController.ts choosePickup).
 * Security: a rider only ever reaches parts assigned to them (riderTrip filters by their open assignments); a customer
 * only sees their own (the caller filters by user).
 */
import type { ClientSession, Types } from 'mongoose';
import DeliveryAssignment, { type AssignmentDocument } from '../models/DeliveryAssignment.js';
import Order, { type OrderDocument } from '../models/Order.js';
import { roundMoney } from '../config/pricing.js';
import { sameId } from '../config/filledIndex.js';
import { newDeliveryOtp } from './orders.js';

export interface TripPart { order: OrderDocument; assignment: AssignmentDocument }

const cents = (value: number) => Math.round(value * 100);
const sum = (values: number[]) => roundMoney(values.reduce((total, value) => total + cents(value), 0) / 100);
export const tripNumber = (receipt: Types.ObjectId | null | undefined) => receipt ? String(receipt).slice(-8).toUpperCase() : '';

/** The trip's parts still on their way (not delivered, not cancelled), oldest first. */
export const openParts = (trip: Types.ObjectId, session: ClientSession | null, select = '') =>
  Order.find({ trip: sameId(trip), status: { $nin: ['Delivered', 'Cancelled'] } }).select(select).sort({ _id: 1 }).session(session);

/**
 * Gives the customer a new delivery code, for every part of the trip still on its way (they share one). Used when a rider
 * who was out with the order no longer has it: they may have heard the old code, and it must not finish the next attempt.
 */
export async function renewCode(order: Pick<OrderDocument, '_id' | 'trip'>, session: ClientSession) {
  await Order.updateMany(order.trip ? { trip: sameId(order.trip), status: { $nin: ['Delivered', 'Cancelled'] } } : { _id: order._id },
    { deliveryOtp: newDeliveryOtp() }).session(session);
}

/**
 * Whether `order` speaks to the customer for its trip: the trip's first part that wasn't cancelled. An order that
 * travels alone always does. Reads one order through the { trip } index.
 */
export async function isTripLead(order: Pick<OrderDocument, '_id' | 'trip'>, session: ClientSession | null) {
  if (!order.trip) return true;
  const lead = await Order.findOne({ trip: sameId(order.trip), status: { $ne: 'Cancelled' } }).sort({ _id: 1 }).select('_id').session(session).lean();
  return !lead || lead._id.equals(order._id);
}

/**
 * The rider's parts of the trip `order` travels in, each with the rider's open assignment for it, oldest first; just
 * `order` when it travels alone. `order` and `assignment` are the documents already loaded, so changes to them are the
 * ones saved. Parts of the trip that aren't with this rider (not assigned yet, or with someone else) are in `missing`,
 * so a step for the whole trip can refuse to leave them behind.
 */
export async function riderTrip(order: OrderDocument, assignment: AssignmentDocument, session: ClientSession | null) {
  if (!order.trip) return { parts: [{ order, assignment }], missing: [] as OrderDocument[] };
  const orders = await openParts(order.trip, session, '+deliveryOtp');
  const assignments = await DeliveryAssignment.find({ order: { $in: orders.map((part) => part._id) }, active: true, deliveryPartner: assignment.deliveryPartner }).session(session);
  const byOrder = new Map(assignments.map((open) => [String(open.order), open]));
  const parts: TripPart[] = [];
  const missing: OrderDocument[] = [];
  for (const part of orders) {
    const found: TripPart | null = part._id.equals(order._id) ? { order, assignment }
      : byOrder.has(String(part._id)) ? { order: part, assignment: byOrder.get(String(part._id))! } : null;
    if (found && found.assignment.active && found.order.assignment?.equals(found.assignment._id)) parts.push(found);
    else missing.push(part);
  }
  return { parts, missing };
}

/** The transaction ID a trip's part keeps: as typed for the first, then "-2", "-3"... */
export const paymentReference = (reference: string, index: number) => index ? `${reference}-${index + 1}` : reference;

/** Who sells a part, as the customer and the rider read it. */
const sellerOf = (order: Pick<OrderDocument, 'vendorSnapshot'>) => order.vendorSnapshot?.name ?? 'GreenFarm';

type Summarised = Pick<OrderDocument, '_id' | 'number' | 'trip' | 'status' | 'isPaid' | 'total' | 'vendorSnapshot' | 'parentOrderId' | 'deliveryStatus' | 'items'>;
/**
 * Each trip of `orders`, summed up: the checkout's number, every part (number, seller, status, paid, total, items) and,
 * for the parts not cancelled, the total and what is still to pay. One query for all of them. `user` limits it to one
 * customer's orders; leave it out for a rider or the office (who already reached those orders).
 */
export async function tripSummaries(orders: Pick<OrderDocument, 'trip'>[], user?: Types.ObjectId) {
  const trips = [...new Set(orders.flatMap((order) => order.trip ? [String(order.trip)] : []))];
  if (!trips.length) return new Map<string, ReturnType<typeof summary>>();
  const parts = await Order.find({ trip: { $in: trips, $type: 'objectId' }, ...(user && { user }) })
    .select('number trip status isPaid total vendorSnapshot parentOrderId deliveryStatus items.name items.unit items.quantity').sort({ _id: 1 }).lean<Summarised[]>();
  const byTrip = new Map<string, Summarised[]>();
  for (const part of parts) byTrip.set(String(part.trip), [...(byTrip.get(String(part.trip)) ?? []), part]);
  return new Map([...byTrip].map(([trip, list]) => [trip, summary(list)]));
}

function summary(parts: Summarised[]) {
  const live = parts.filter((part) => part.status !== 'Cancelled');
  return {
    number: tripNumber(parts[0]?.parentOrderId),
    checkout: parts[0]?.parentOrderId ?? null,
    parts: parts.map((part) => ({
      _id: part._id, number: part.number, seller: sellerOf(part), status: part.status, deliveryStatus: part.deliveryStatus ?? null,
      isPaid: Boolean(part.isPaid), total: part.total,
      items: part.items.map((item) => ({ name: item.name, unit: item.unit, quantity: item.quantity })),
    })),
    total: sum(live.map((part) => part.total)),
    due: sum(live.filter((part) => !part.isPaid).map((part) => part.total)),
  };
}
export type TripSummary = ReturnType<typeof summary>;
