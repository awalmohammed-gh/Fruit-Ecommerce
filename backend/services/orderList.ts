/**
 * The admin Orders page's reading side: which orders a set of filters selects, and the figures above the list.
 * Module: orders (platform side). Reads only. Used by controllers/adminOrderController.ts (list, overview).
 *
 * Every filter only narrows the list: a value nobody offers is refused (400), and nothing here decides what a staff
 * member may see (routes/adminRoutes.ts checks the permission, services/staffOrders.ts hides the fields).
 */
import { Types } from 'mongoose';
import { orderLimits } from '../config/orderLimits.js';
import { GREENFARM_VENDOR_ID, ownedByVendor } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import Order, { ORDER_STATUSES, READY_FOR_DELIVERY, STAGES, type OrderStatus } from '../models/Order.js';
import Vendor from '../models/Vendor.js';

const DAY = 86_400_000;

/**
 * The tabs of the Orders page. They follow STAGES (which the dashboard, the badges and the seller pages share), except
 * that orders on the road have a tab of their own. "unconfirmed" is the part of Pending nobody has confirmed yet.
 */
export const LIST_STAGES: Record<string, OrderStatus[]> = {
  ...STAGES,
  processing: STAGES.processing!.filter((status) => status !== 'Out for Delivery'),
  out: ['Out for Delivery'],
  unconfirmed: ['Order Placed'],
};

/** Where an order's delivery stands. "unassigned" leaves out orders the customer's own rider collects. */
const DELIVERY: Record<string, object> = {
  unassigned: { status: { $in: READY_FOR_DELIVERY }, deliveryPartner: null, fulfilment: { $ne: 'pickup' } },
  assigned: { status: 'Assigned' },
  out: { status: 'Out for Delivery' },
  delivered: { status: 'Delivered' },
  'own-rider': { fulfilment: 'pickup' },
};
/** "Placed in the last … days". */
export const DAYS = ['7', '30', '90', '365'];

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A phone number however it was typed: spaces and dashes don't matter, and 024… finds +233 24… (the last nine digits
 * are the same). Null when the text isn't a phone number. `whole`: the number itself, not a part of it.
 */
export function phonePattern(text: string, whole = false): RegExp | null {
  const digits = text.replace(/\D/g, '');
  if (!/^[+\d\s().-]+$/.test(text) || digits.length < (whole ? 9 : 4)) return null;
  return new RegExp(`${(digits.length > 9 ? digits.slice(-9) : digits).split('').join('\\D*')}${whole ? '\\D*$' : ''}`);
}

/** Orders whose number, customer (name, email, phone) or seller matches the search box. */
async function matching(search: string) {
  const text = search.replace(/^#/, '').trim(), pattern = new RegExp(escapeRegex(text), 'i'), phone = phonePattern(text);
  const sellers = await Vendor.find({ name: pattern }).select('_id').limit(50).lean();
  return { $or: [
    { number: pattern }, { 'customer.name': pattern }, { 'customer.email': pattern },
    ...(phone ? [{ 'customer.phone': phone }, { 'shippingAddress.phone': phone }] : []),
    ...sellers.map((seller) => ownedByVendor(seller._id)),
  ] };
}

export interface OrderFilters { q: string; payment: string; delivery: string; days: string; vendorId: Types.ObjectId | null }

/** Turns the page's filters into one database filter (the tab is added by the caller, as the tab counts leave it out). */
export async function orderFilter({ q, payment, delivery, days, vendorId }: OrderFilters, now = new Date()) {
  if (delivery && !Object.hasOwn(DELIVERY, delivery)) throw new HttpError(400, 'Choose a delivery state from the list');
  if (days && !DAYS.includes(days)) throw new HttpError(400, 'Choose a date range from the list');
  const parts = [...(q ? [await matching(q)] : []), ...(delivery ? [DELIVERY[delivery]!] : [])];
  return {
    ...(vendorId && ownedByVendor(vendorId)),
    ...((payment === 'paid' || payment === 'unpaid') && { isPaid: payment === 'paid' }),
    ...(days && { createdAt: { $gte: new Date(now.getTime() - Number(days) * DAY) } }),
    // Each may name the same field (two $or, or a status beside the tab's), so they stand side by side.
    ...(parts.length && { $and: parts }),
  };
}

/** The number of days each card's small line covers: one point a day, the last seven compared with the seven before. */
export const LINE_DAYS = 14;

/**
 * The figures above the list: how many orders have each status, how many were placed per day (and which stage those are
 * in now), the orders waiting to be confirmed, and the sellers that have orders (for the filter).
 * All of it comes from indexes; no order is loaded except the one that has waited longest.
 */
export async function ordersOverview(now = new Date()) {
  const from = new Date(now.getTime() - LINE_DAYS * DAY);
  const anyStatus = { $in: [...ORDER_STATUSES] };
  const [counts, placed, oldest, sellerIds] = await Promise.all([
    Order.aggregate<{ _id: OrderStatus; count: number }>([{ $match: { status: anyStatus } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Order.aggregate<{ _id: { status: OrderStatus; day: number }; count: number }>([
      { $match: { status: anyStatus, createdAt: { $gte: from, $lte: now } } },
      { $group: { _id: { status: '$status', day: { $min: [LINE_DAYS - 1, { $floor: { $divide: [{ $subtract: ['$createdAt', from] }, DAY] } }] } }, count: { $sum: 1 } } },
    ]),
    Order.findOne({ status: 'Order Placed' }).sort({ createdAt: 1 }).select('number createdAt').lean(),
    Order.distinct('vendorId'),
  ]);
  const byStatus = Object.fromEntries(ORDER_STATUSES.map((status) => [status, counts.find((row) => row._id === status)?.count ?? 0])) as Record<OrderStatus, number>;
  const line = (statuses: readonly OrderStatus[]) => Array.from({ length: LINE_DAYS }, (_, day) =>
    placed.reduce((sum, row) => sum + (row._id.day === day && statuses.includes(row._id.status) ? row.count : 0), 0));
  const sellers = await Vendor.find({ _id: { $in: [GREENFARM_VENDOR_ID, ...sellerIds] } }).select('name').sort({ name: 1 }).lean();
  return {
    byStatus,
    lines: { all: line(ORDER_STATUSES), ...Object.fromEntries(Object.entries(LIST_STAGES).map(([stage, statuses]) => [stage, line(statuses)])) },
    unconfirmed: { count: byStatus['Order Placed'], oldest: oldest && { _id: oldest._id, number: oldest.number, createdAt: oldest.createdAt }, cancelledAfterHours: orderLimits.confirmWithinHours },
    sellers: sellers.map(({ _id, name }) => ({ _id, name })),
  };
}
