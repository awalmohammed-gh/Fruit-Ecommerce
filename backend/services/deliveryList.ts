/**
 * The reading side of the admin delivery pages: which orders and deliveries a set of filters selects, the figures above
 * them, the latest events and where riders are. Module: delivery (platform side). Reads only.
 * Used by controllers/deliveryAdminController.ts, behind the delivery permission (routes/adminRoutes.ts).
 *
 * Two kinds of rows: orders nobody carries yet (Order, NEEDS_RIDER), and deliveries, one per rider and attempt
 * (DeliveryAssignment). "Issues" are the orders a rider could not deliver or turned down that still have no new rider,
 * so the number goes down as they are solved; "failed" is every failed attempt there ever was.
 * Without filters every number comes from an index; with filters the deliveries are looked up with their orders.
 */
import type { PipelineStage, Types } from 'mongoose';
import { regions } from '../config/regions.js';
import { GREENFARM_VENDOR_ID, ownedByVendor } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import DeliveryAssignment, { DELIVERY_STATUSES, OPEN_DELIVERY_STATUSES, type DeliveryStatus } from '../models/DeliveryAssignment.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import Order from '../models/Order.js';
import Vendor from '../models/Vendor.js';
import { DAYS, phonePattern } from './orderList.js';
import { NEEDS_RIDER } from './staffOrders.js';

const DAY = 86_400_000;
/** The statuses that send an order back to the office. */
export const FAILED_STATUSES: DeliveryStatus[] = ['Failed Delivery', 'Declined'];

/** The tabs of deliveries; each groups one or more statuses. "open" is every delivery a rider still has. */
export const TRACKING_GROUPS: Record<string, DeliveryStatus[]> = {
  open: OPEN_DELIVERY_STATUSES,
  assigned: ['Assigned', 'Accepted'],
  'picked-up': ['Picked Up'],
  'on-the-way': ['On The Way'],
  delivered: ['Delivered'],
  failed: FAILED_STATUSES,
  closed: ['Reassigned', 'Cancelled'],
};

/** Orders without a rider: all of them, or only those whose last attempt failed. */
export const waitingFilter = (issues: boolean) => ({ ...NEEDS_RIDER, ...(issues && { deliveryStatus: { $in: FAILED_STATUSES } }) });

/** Riders who can take an order now: approved, signed up and not suspended. */
export const CAN_DELIVER = { applicationStatus: 'Approved' as const, accountActivated: true, isActive: true };

export interface DeliveryFilters { q: string; vendorId: Types.ObjectId | null; area: string; payment: string; days: string }

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The filters that are about the order itself. A value the page doesn't offer is refused. */
function orderPart({ vendorId, area, payment, days }: DeliveryFilters, now: Date) {
  if (area && !regions.includes(area)) throw new HttpError(400, 'Choose an area from the list');
  if (payment && payment !== 'collect' && payment !== 'paid') throw new HttpError(400, 'Choose a payment state from the list');
  if (days && !DAYS.includes(days)) throw new HttpError(400, 'Choose a date range from the list');
  return {
    ...(vendorId && ownedByVendor(vendorId)),
    ...(area && { 'shippingAddress.region': area }),
    ...(payment && { isPaid: payment === 'paid' }),
    ...(days && { createdAt: { $gte: new Date(now.getTime() - Number(days) * DAY) } }),
  };
}

/** What the search box looks in: order number, customer (name, phone) and seller. `at` is where the order is in the record. */
async function textPart(q: string, at = '') {
  const text = q.replace(/^#/, '').trim(), pattern = new RegExp(escapeRegex(text), 'i'), phone = phonePattern(text);
  const sellers = await Vendor.find({ name: pattern }).select('_id').limit(50).lean();
  return [
    { [`${at}number`]: pattern }, { [`${at}customer.name`]: pattern },
    ...(phone ? [{ [`${at}customer.phone`]: phone }, { [`${at}shippingAddress.phone`]: phone }] : []),
    ...sellers.map(({ _id }) => ({ [`${at}vendorId`]: ownedByVendor(_id).vendorId })),
  ];
}

/** The orders without a rider that the filters select. */
async function waitingOrders(filters: DeliveryFilters, issues: boolean, now = new Date()) {
  return { ...waitingFilter(issues), ...orderPart(filters, now), ...(filters.q && { $or: await textPart(filters.q) }) };
}

/** The steps that select deliveries by their order and rider; only the statuses when nothing is filtered. */
async function deliverySteps(filters: DeliveryFilters, statuses: readonly DeliveryStatus[], now = new Date()): Promise<PipelineStage[]> {
  const about = orderPart(filters, now), match = { $match: { status: { $in: [...statuses] } } };
  if (!filters.q && !Object.keys(about).length) return [match];
  const riders = filters.q ? await DeliveryPartner.find({ fullName: new RegExp(escapeRegex(filters.q), 'i') }).select('_id').lean() : [];
  return [
    match,
    { $lookup: { from: Order.collection.name, localField: 'order', foreignField: '_id', as: 'about',
      pipeline: [{ $match: about }, { $project: { number: 1, customer: 1, 'shippingAddress.phone': 1, vendorId: 1 } }] } },
    { $unwind: '$about' },
    ...(filters.q ? [{ $match: { $or: [...await textPart(filters.q, 'about.'), { deliveryPartner: { $in: riders.map(({ _id }) => _id) } }] } }] : []),
  ];
}

/** How many rows each tab has under these filters. */
export async function tabCounts(filters: DeliveryFilters) {
  const [rows, waiting, issues] = await Promise.all([
    deliverySteps(filters, DELIVERY_STATUSES).then((steps) => DeliveryAssignment.aggregate<{ _id: DeliveryStatus; count: number }>([...steps, { $group: { _id: '$status', count: { $sum: 1 } } }])),
    waitingOrders(filters, false).then((filter) => Order.countDocuments(filter)),
    waitingOrders(filters, true).then((filter) => Order.countDocuments(filter)),
  ]);
  const count = (statuses: readonly DeliveryStatus[]) => rows.reduce((sum, row) => sum + (statuses.includes(row._id) ? row.count : 0), 0);
  return { waiting, issues, all: count(DELIVERY_STATUSES), ...Object.fromEntries(Object.entries(TRACKING_GROUPS).map(([tab, statuses]) => [tab, count(statuses)])) } as Record<string, number>;
}

/** One page of orders without a rider, the longest waiting first. */
export async function waitingPage(filters: DeliveryFilters, issues: boolean, page: number, limit: number) {
  return Order.find(await waitingOrders(filters, issues)).sort({ createdAt: 1, _id: 1 }).skip((page - 1) * limit).limit(limit);
}

/** The deliveries on one page, the newest change first. */
export async function deliveryIds(filters: DeliveryFilters, group: string, page: number, limit: number) {
  const steps = await deliverySteps(filters, group ? TRACKING_GROUPS[group]! : DELIVERY_STATUSES);
  const rows = await DeliveryAssignment.aggregate<{ _id: Types.ObjectId }>([...steps, { $sort: { updatedAt: -1, _id: -1 } }, { $skip: (page - 1) * limit }, { $limit: limit }, { $project: { _id: 1 } }]);
  return rows.map(({ _id }) => _id);
}

/** The last failed attempt of each order that came back: who tried, and why it didn't work. Keyed by order ID. */
export async function lastAttempts(orders: { _id: Types.ObjectId; deliveryStatus?: string | null }[]) {
  const back = orders.filter((order) => FAILED_STATUSES.includes(order.deliveryStatus as DeliveryStatus)).map((order) => order._id);
  const attempts = back.length ? await DeliveryAssignment.find({ order: { $in: back }, status: { $in: FAILED_STATUSES } }).sort({ assignedAt: 1 })
    .select('order status failureReason completedAt deliveryPartner').populate<{ deliveryPartner: { _id: Types.ObjectId; fullName: string } | null }>('deliveryPartner', 'fullName').lean() : [];
  return new Map(attempts.map((attempt) => [String(attempt.order), {
    _id: attempt._id, reason: attempt.failureReason, at: attempt.completedAt, riderId: attempt.deliveryPartner?._id ?? null, rider: attempt.deliveryPartner?.fullName ?? '',
  }]));
}

/**
 * The cards, the choices of the filters, and every region with the orders waiting there and the riders who live there,
 * so the office sees where riders are missing. Orders the customer's own rider collects need no GreenFarm rider.
 */
export async function deliveryOverview() {
  const none: DeliveryFilters = { q: '', vendorId: null, area: '', payment: '', days: '' };
  const [counts, waiting, riders, sellerIds] = await Promise.all([
    tabCounts(none),
    Order.aggregate<{ _id: string; count: number }>([{ $match: { ...NEEDS_RIDER, fulfilment: { $ne: 'pickup' } } }, { $group: { _id: '$shippingAddress.region', count: { $sum: 1 } } }]),
    DeliveryPartner.aggregate<{ _id: string; count: number }>([{ $match: CAN_DELIVER }, { $group: { _id: '$region', count: { $sum: 1 } } }]),
    Order.distinct('vendorId'),
  ]);
  const sellers = await Vendor.find({ _id: { $in: [GREENFARM_VENDOR_ID, ...sellerIds] } }).select('name').sort({ name: 1 }).lean();
  const at = (rows: { _id: string; count: number }[], region: string) => rows.find((row) => row._id === region)?.count ?? 0;
  return {
    counts, sellers: sellers.map(({ _id, name }) => ({ _id, name })),
    areas: regions.map((region) => ({ region, waiting: at(waiting, region), riders: at(riders, region) })),
  };
}

export interface DeliveryEvent { at: Date; kind: DeliveryStatus | 'Ready'; number: string; orderId: Types.ObjectId; deliveryId: Types.ObjectId | null; rider: string; note: string }

/**
 * The latest things that happened: every step of a delivery, and orders packed for their first rider.
 * An event is never newer than its delivery's last change, so the newest `limit` events are found in the deliveries
 * changed last; twice as many are read because a delivery can also change without an event.
 */
export async function recentActivity(limit: number): Promise<DeliveryEvent[]> {
  const [deliveries, packed] = await Promise.all([
    DeliveryAssignment.find().sort({ updatedAt: -1 }).limit(limit * 2).select('order deliveryPartner history failureReason')
      .populate<{ order: { _id: Types.ObjectId; number: string } | null }>('order', 'number').populate<{ deliveryPartner: { fullName: string } | null }>('deliveryPartner', 'fullName').lean(),
    // A failed delivery is packed again too, but that is told by the failure itself.
    Order.find({ status: 'Packed', deliveryPartner: null, deliveryStatus: null }).sort({ updatedAt: -1 }).limit(limit).select('number statusHistory').lean(),
  ]);
  const steps = deliveries.flatMap(({ _id, order, deliveryPartner, history, failureReason }) => !order ? [] : history.map((step): DeliveryEvent => ({
    at: step.at, kind: step.status, number: order.number, orderId: order._id, deliveryId: _id, rider: deliveryPartner?.fullName ?? '',
    note: FAILED_STATUSES.includes(step.status) ? failureReason ?? '' : '',
  })));
  const ready = packed.flatMap(({ _id, number, statusHistory }) => statusHistory.filter(({ status }) => status === 'Packed').slice(-1).map((step): DeliveryEvent => ({
    at: step.timestamp!, kind: 'Ready', number: number ?? '', orderId: _id, deliveryId: null, rider: '', note: '',
  })));
  return [...steps, ...ready].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
}

/** The most deliveries the map reads at once; the newest changes come first. */
const MOST_ON_MAP = 300;

/**
 * Riders who have an order now, with what they carry and where their phone was last seen. A position exists only while
 * a rider is out with an order (models/Order.ts liveLocation) and is gone afterwards.
 */
export async function ridersOut() {
  const open = await DeliveryAssignment.find({ status: { $in: OPEN_DELIVERY_STATUSES } }).sort({ updatedAt: -1 }).limit(MOST_ON_MAP).select('status order deliveryPartner')
    .populate<{ deliveryPartner: { _id: Types.ObjectId; fullName: string; phone: string; transportType: string } | null }>('deliveryPartner', 'fullName phone transportType')
    .populate<{ order: { number: string; status: string; shippingAddress: { city: string; region: string }; liveLocation?: { lat: number; lng: number; updatedAt: Date } } | null }>('order', 'number status shippingAddress.city shippingAddress.region liveLocation').lean();
  type Seen = { lat: number; lng: number; updatedAt: Date };
  const riders = new Map<string, { _id: Types.ObjectId; fullName: string; phone: string; transportType: string; seen: Seen | null; stops: { _id: Types.ObjectId; number: string; status: DeliveryStatus; city: string; region: string }[] }>();
  for (const { _id, status, order, deliveryPartner: partner } of open) {
    if (!order || !partner) continue;
    const { fullName, phone, transportType } = partner, key = String(partner._id);
    const rider = riders.get(key) ?? { _id: partner._id, fullName, phone, transportType, seen: null, stops: [] };
    const seen = order.status === 'Out for Delivery' && order.liveLocation?.updatedAt ? order.liveLocation : null;
    if (seen && (!rider.seen || seen.updatedAt > rider.seen.updatedAt)) rider.seen = { lat: seen.lat, lng: seen.lng, updatedAt: seen.updatedAt };
    rider.stops.push({ _id, number: order.number, status, city: order.shippingAddress.city, region: order.shippingAddress.region });
    riders.set(key, rider);
  }
  return [...riders.values()].sort((a, b) => a.fullName.localeCompare(b.fullName));
}
