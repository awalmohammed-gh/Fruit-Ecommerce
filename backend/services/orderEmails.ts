import type { ClientSession } from 'mongoose';
import User from '../models/User.js';
import type { OrderDocument } from '../models/Order.js';
import { orderLimits } from '../config/orderLimits.js';
import { inBackground } from './background.js';
import { sendEmail, storefrontLink, type EmailSettings } from './email.js';
import { orderPlacedEmail, orderUpdateEmail, type OrderUpdate } from './emailTemplates.js';
import type { AppConfig } from '../types.js';

/**
 * Emails to customers about their orders: a receipt when an order is placed, and a short update when it is
 * confirmed, picked up by a rider, delivered, couldn't be delivered, or cancelled. (Packed, assigned and a rider
 * declining stay in the notification bell only.)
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

type Queued = { order: OrderDocument; status: string };
const queues = new WeakMap<ClientSession, Queued[]>();

/** A fresh queue for each attempt of a transaction. */
export const startOrderEmails = (session: ClientSession) => { queues.set(session, []); };

/** Queues the email for `status` (the order status or the delivery step), if that change has one. */
export function queueOrderEmail(order: OrderDocument, status: string, session: ClientSession) {
  if (!settings.email || (status !== 'Order Placed' && !UPDATES[status])) return;
  queues.get(session)?.push({ order, status });
}

/** After the commit: sends what the transaction queued. */
export function sendOrderEmails(session: ClientSession) {
  const queued = queues.get(session) ?? [];
  queues.delete(session);
  const email = settings.email;
  if (!email) return;
  for (const { order, status } of queued) inBackground(`Order email (${status})`, () => send(email, order, status));
}

// Delivery steps and order statuses that send an update. "Picked Up" is the moment an order goes out for delivery
// (the partner then marks "On The Way", which sends nothing more).
const UPDATES: Record<string, (order: OrderDocument) => OrderUpdate> = {
  Confirmed: () => 'confirmed',
  'Picked Up': () => 'on-the-way',
  Delivered: () => 'delivered',
  'Failed Delivery': () => 'delivery-failed',
  Cancelled: (order) => order.cancelReason === 'Cancelled by customer' ? 'cancelled-by-customer'
    : order.cancelReason.startsWith('Cancelled automatically') ? 'cancelled-automatically' : 'cancelled-by-greenfarm',
};

async function send(email: EmailSettings, order: OrderDocument, status: string) {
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
  }));
}
