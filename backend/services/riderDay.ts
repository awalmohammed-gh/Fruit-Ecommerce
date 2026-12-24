/**
 * What a rider finished on one day, for their dashboard (GET /api/delivery/summary, `day`). Module: delivery.
 * Used by controllers/deliveryController.ts. Reads only.
 *
 * Counted as stops, the way the rider works: several sellers' parts of one checkout, brought to one customer together
 * (services/trips.ts), are one stop with one amount. Only deliveries the rider really ended count: delivered, or tried
 * and not completed. Ones they declined, or that the office moved or cancelled, are not part of the rider's day.
 * Security: only this rider's own deliveries, and never a customer's name or address (those stay with open work).
 * Index: { deliveryPartner, status, completedAt }.
 */
import type { Types } from 'mongoose';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import Order from '../models/Order.js';
import { roundMoney } from '../config/pricing.js';

/** How many finished stops the dashboard lists; the history page has them all. */
const SHOWN = 5;
type Outcome = 'Delivered' | 'Failed Delivery';

export interface FinishedStop {
  /** One of its deliveries, for the link to the details page. */
  _id: Types.ObjectId;
  /** The order number of each part, oldest order first. */
  numbers: string[];
  status: Outcome;
  completedAt: Date;
  /** What the customer paid for all its parts, and how. 0 when it wasn't delivered. */
  amount: number;
  method: 'cash' | 'mobile-money' | null;
}

export async function riderDay(partner: Types.ObjectId, start: Date, end: Date) {
  const rows = await DeliveryAssignment.find({ deliveryPartner: partner, status: { $in: ['Delivered', 'Failed Delivery'] }, completedAt: { $gte: start, $lt: end } })
    .select('order status completedAt').sort({ completedAt: -1, _id: -1 }).lean();
  const orders = await Order.find({ _id: { $in: rows.map((row) => row.order) } }).select('number total isPaid payment.method trip').lean();
  const orderOf = new Map(orders.map((order) => [String(order._id), order]));

  const stops: (FinishedStop & { trip: string; orders: Set<string> })[] = [];
  for (const row of rows) {
    const id = String(row.order), order = orderOf.get(id), status = row.status as Outcome;
    const amount = status === 'Delivered' && order?.isPaid ? order.total : 0;
    const trip = order?.trip ? String(order.trip) : '', numbers = order?.number ? [order.number] : [];
    // The same order twice means two tries at the door, so the second one is a stop of its own.
    const together = trip && stops.find((stop) => stop.trip === trip && stop.status === status && !stop.orders.has(id));
    if (together) {
      together.orders.add(id);
      together.numbers = [...together.numbers, ...numbers].sort();
      together.amount = roundMoney(together.amount + amount);
    } else stops.push({ _id: row._id, numbers, status, completedAt: row.completedAt!, amount,
      method: (status === 'Delivered' && order?.payment?.method) || null, trip, orders: new Set([id]) });
  }
  const count = (status: Outcome) => stops.filter((stop) => stop.status === status).length;
  return {
    delivered: count('Delivered'), failed: count('Failed Delivery'),
    finished: stops.slice(0, SHOWN).map(({ trip: _trip, orders: _orders, ...stop }): FinishedStop => stop),
  };
}
