/**
 * Delivers order status emails after commit, including seller-originated cancellations, and the single receipt for a
 * checkout from several sellers (Phase 11).
 */
import type { ClientSession } from 'mongoose';
import User from '../models/User.js';
import type { OrderDocument } from '../models/Order.js';
import { orderLimits } from '../config/orderLimits.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { inBackground } from './background.js';
import { sendEmail, storefrontLink, type EmailSettings } from './email.js';
import { orderPlacedEmail, orderUpdateEmail, type OrderUpdate, type OrderUpdateDetails } from './emailTemplates.js';
import type { AppConfig } from '../types.js';

/**
 * Emails to customers about their orders: a receipt when an order is placed, and a short update when it is
 * confirmed, given a rider (or GreenFarm has no rider free yet), picked up by the rider, delivered or collected by the
 * customer's own rider, couldn't be delivered, or cancelled. (Packed, a rider accepting and a rider declining stay in
 * the notification bell only.)
 *
 * notifyOrder queues the email on the transaction's session, and services/orders.ts transaction() sends what is
 * queued only after the transaction commits: a change that is rolled back sends nothing, and a retried transaction
 * starts its queue again. Emails go out in the background, so a mail problem never holds up or undoes an order.
 *
 * The receipt is always sent. Updates follow the customer's "Order updates" switch in their settings.
 */
interface Settings { email: EmailSettings | null; siteUrl: string; production: boolean }
let settings: Settings = { email: null, siteUrl: '', production: false };

/** Called by createApp: where emails go out from, and the storefront address their links point at. */
export function useOrderEmails(config: Pick<AppConfig, 'email' | 'siteUrl' | 'secureCookies'>) {
  settings = { email: config.email, siteUrl: config.siteUrl, production: config.secureCookies };
}

type Receipt = { number: string; subtotal: number; deliveryFee: number; tax: number; total: number };
type Queued = { order: OrderDocument; status: string; details?: OrderUpdateDetails } | { checkout: Receipt; orders: OrderDocument[] };
const queues = new WeakMap<ClientSession, Queued[]>();

/** A fresh queue for each attempt of a transaction. */
export const startOrderEmails = (session: ClientSession) => { queues.set(session, []); };

/**
 * Queues the email for `status` (the order status, the delivery step, or "No Rider"), if that change has one.
 * `details` are copied now, so the email names the rider assigned in this transaction.
 */
export function queueOrderEmail(order: OrderDocument, status: string, session: ClientSession, details?: OrderUpdateDetails) {
  if (!settings.email || (status !== 'Order Placed' && !UPDATES[status])) return;
  queues.get(session)?.push({ order, status, ...(details && { details: { ...details } }) });
}

/**
 * Queues the one receipt for a checkout with several seller orders (Phase 11): every seller's items and totals, and
 * what to pay each rider. A checkout with one order uses queueOrderEmail, so its receipt is unchanged.
 */
export function queueCheckoutEmail(checkout: Receipt, orders: OrderDocument[], session: ClientSession) {
  if (!settings.email) return;
  queues.get(session)?.push({ checkout: { ...checkout }, orders });
}

/** After the commit: sends what the transaction queued. */
export function sendOrderEmails(session: ClientSession) {
  const queued = queues.get(session) ?? [];
  queues.delete(session);
  const email = settings.email;
  if (!email) return;
  for (const item of queued) {
    if ('checkout' in item) inBackground('Order email (checkout placed)', () => sendCheckout(email, item.checkout, item.orders));
    else inBackground(`Order email (${item.status})`, () => send(email, item.order, item.status, item.details));
  }
}

// Delivery steps and order statuses that send an update. "Picked Up" is the moment an order goes out for delivery
// (the partner then marks "On The Way", which sends nothing more). "Assigned" is sent by management assigning a
// rider (a partner accepting changes nothing the customer sees), and "No Rider" when GreenFarm tells the customer
// none is free yet. An order the customer's own rider collected is Delivered too, with its own wording.
const UPDATES: Record<string, (order: OrderDocument) => OrderUpdate> = {
  Confirmed: () => 'confirmed',
  Assigned: () => 'rider-assigned',
  'No Rider': () => 'no-rider',
  'Picked Up': () => 'on-the-way',
  Delivered: (order) => order.fulfilment === 'pickup' ? 'collected' : 'delivered',
  'Failed Delivery': () => 'delivery-failed',
  Cancelled: (order) => order.cancelReason === 'Cancelled by customer' ? 'cancelled-by-customer'
    : order.cancelReason === 'Cancelled by vendor' ? 'cancelled-by-vendor'
    : order.cancelReason.startsWith('Cancelled automatically') ? 'cancelled-automatically' : 'cancelled-by-greenfarm',
};

/** The receipt for a checkout with several sellers. The customer and address are the same on every seller order. */
async function sendCheckout(email: EmailSettings, checkout: Receipt, orders: OrderDocument[]) {
  const first = orders[0];
  const customer = first?.customer;
  if (!first || !customer?.email) return;
  const line = ({ name, unit, price, quantity }: { name: string; unit: string; price: number; quantity: number }) => ({ name, unit, price, quantity });
  return sendEmail(email, orderPlacedEmail({
    to: customer.email, name: customer.name.trim().split(/\s+/)[0] ?? '', number: checkout.number,
    items: orders.flatMap((order) => order.items.map(line)),
    subtotal: checkout.subtotal, deliveryFee: checkout.deliveryFee, tax: checkout.tax, total: checkout.total,
    address: first.shippingAddress ?? {}, link: storefrontLink(settings.siteUrl, settings.production, '/my-orders'),
    confirmWithinHours: orderLimits.confirmWithinHours,
    sellers: orders.map((order) => ({
      name: order.vendorSnapshot?.name ?? 'GreenFarm', number: String(order.number), items: order.items.map(line),
      deliveryFee: order.deliveryFee, total: order.total,
    })),
  }));
}

async function send(email: EmailSettings, order: OrderDocument, status: string, details?: OrderUpdateDetails) {
  const customer = order.customer;
  if (!customer?.email) return;
  const name = customer.name.trim().split(/\s+/)[0] ?? '';
  const link = storefrontLink(settings.siteUrl, settings.production, `/my-orders/${order._id}`);
  const number = String(order.number);
  if (status === 'Order Placed') {
    return sendEmail(email, orderPlacedEmail({
      to: customer.email, name, number,
      items: order.items.map(({ name: item, unit, price, quantity }) => ({ name: item, unit, price, quantity })),
      subtotal: order.subtotal, deliveryFee: order.deliveryFee, tax: order.tax, total: order.total,
      address: order.shippingAddress ?? {}, link, confirmWithinHours: orderLimits.confirmWithinHours,
    }));
  }
  const user = await User.findById(order.user).select('isActive preferences.notifications.order').lean();
  if (!user || !user.isActive || user.preferences?.notifications?.order === false) return;
  return sendEmail(email, orderUpdateEmail({
    to: customer.email, name, number, update: UPDATES[status]!(order), total: order.total, link, confirmWithinHours: orderLimits.confirmWithinHours,
    ownRider: !order.vendorId || order.vendorId.equals(GREENFARM_VENDOR_ID),
    ...(details && { details }),
  }));
}
