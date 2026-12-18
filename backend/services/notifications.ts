/** Sends scoped account notifications and reads the super admin's platform stock-alert preferences. */
import mongoose, { type ClientSession, type PipelineStage, type QueryFilter } from 'mongoose';
import Notification, { NotificationCounter, type NotificationDocument } from '../models/Notification.js';
import NotificationReceipt from '../models/NotificationReceipt.js';
import AdminSettings, { ADMIN_ALERT_KEYS, DEFAULT_LOW_STOCK, type AdminAlertKey } from '../models/AdminSettings.js';
import type { AccountType } from '../models/Session.js';
import type { OrderDocument } from '../models/Order.js';
import { HttpError } from '../middleware/errors.js';
import { queueOrderEmail } from './orderEmails.js';
import type { OrderUpdateDetails } from './emailTemplates.js';

export interface NotificationIdentity { accountType: AccountType; accountId: string; mutedTypes?: string[] }
export interface NotificationInput {
  audience: 'individual' | 'customers' | 'all';
  recipient?: string;
  recipientAccount?: AccountType;
  title: string;
  message: string;
  type?: string;
  link?: string;
  createdBy?: string;
}

// Only root-relative storefront routes; never credentials, external redirects or script URLs.
export function notificationLink(value = '') {
  if (!value) return '';
  if (value.length > 500 || !/^\/(?!\/)/.test(value) || /[\\\s\u0000-\u001f]/.test(value))
    throw new HttpError(400, 'Use a local page path for the notification link');
  let url: URL;
  try { url = new URL(value, 'https://greenfarm.invalid'); } catch { throw new HttpError(400, 'The notification link must be a page on this site, such as /products'); }
  if (url.origin !== 'https://greenfarm.invalid' || [...url.searchParams.keys()].some((key) => /(?:token|password|secret|otp|reference|credential|code)/i.test(key)))
    throw new HttpError(400, 'Notification links cannot contain credentials or private codes');
  return value;
}

export async function createNotification(input: NotificationInput, session?: ClientSession): Promise<InstanceType<typeof Notification>> {
  const link = notificationLink(input.link);
  const write = async (active: ClientSession) => {
    const counter = await NotificationCounter.findOneAndUpdate({ _id: 'feed' }, { $inc: { value: 1 } }, { session: active, returnDocument: 'after' });
    if (!counter) throw new Error('Notification counter has not been initialized');
    const [notification] = await Notification.create([{ ...input, link, sequence: counter.value }], { session: active });
    return notification!;
  };
  return session ? write(session) : mongoose.connection.transaction(write);
}

export function visibleNotifications(identity: NotificationIdentity): QueryFilter<NotificationDocument> {
  return {
    expiresAt: { $gt: new Date() },
    ...(identity.mutedTypes?.length && { type: { $nin: identity.mutedTypes } }),
    $or: [
      { audience: 'individual', recipientAccount: identity.accountType, recipient: identity.accountId },
      { audience: { $in: identity.accountType === 'customer' ? ['customers', 'all'] : ['all'] } },
    ],
  };
}
export function receiptLookup(identity: NotificationIdentity): PipelineStage[] {
  return [
    { $lookup: {
      from: NotificationReceipt.collection.name,
      let: { notificationId: '$_id' },
      pipeline: [{ $match: { accountType: identity.accountType, accountId: identity.accountId, $expr: { $eq: ['$notification', '$$notificationId'] } } }],
      as: 'receipt',
    } },
    { $set: { readAt: { $ifNull: [{ $first: '$receipt.readAt' }, null] }, dismissedAt: { $ifNull: [{ $first: '$receipt.dismissedAt' }, null] } } },
  ];
}
export async function unreadCount(identity: NotificationIdentity) {
  const [result] = await Notification.aggregate<{ count: number }>([
    { $match: visibleNotifications(identity) }, ...receiptLookup(identity),
    { $match: { readAt: null, dismissedAt: null } }, { $count: 'count' },
  ]);
  return result?.count ?? 0;
}

/**
 * The admin notices that have their own switch in Settings → Preferences → Notifications, by preference key.
 * A switched-off type is hidden from the admin's bell and unread count (never deleted), so switching it back on
 * shows what arrived in the meantime. Other admin notices (type "order", "account", broadcasts) are always shown.
 */
export const ADMIN_ALERTS: Record<AdminAlertKey, string> = {
  newOrders: 'new-order',
  lowStock: 'low-stock',
  deliveryApplications: 'delivery-application',
  failedDeliveries: 'delivery-failed',
  systemAlerts: 'system-alert',
};

export function mutedAdminTypes(preferences?: Partial<Record<AdminAlertKey, boolean>> | null) {
  return ADMIN_ALERT_KEYS.filter((key) => preferences?.[key] === false).map((key) => ADMIN_ALERTS[key]);
}

/** A private notice for the admin. Pass the business transaction's session so a rollback leaves no notice behind. */
export function notifyAdmin(alert: AdminAlertKey | 'order', notice: { title: string; message: string; link?: string }, session?: ClientSession) {
  return createNotification({
    audience: 'individual', recipient: 'admin', recipientAccount: 'admin',
    type: alert === 'order' ? 'order' : ADMIN_ALERTS[alert], ...notice,
  }, session);
}

/** What the customer's notification says about `status`; `details` name the rider, or carry GreenFarm's note. */
function customerNotice(order: OrderDocument, status: string, details: OrderUpdateDetails) {
  const number = `#${order.number}`;
  if (status === 'Order Placed') return { title: 'Order received', message: `Your order ${number} has been received.` };
  if (status === 'Declined' || status === 'Failed Delivery') return { title: 'Delivery needs attention', message: `GreenFarm is arranging another delivery attempt for order ${number}.` };
  if (status === 'Assigned') return {
    title: 'Rider assigned',
    message: `${details.rider || 'A GreenFarm rider'}${details.transport ? ` (${details.transport})` : ''} will deliver your order ${number}. You can call them from your order page.`,
  };
  if (status === 'No Rider') return {
    title: 'No rider free yet',
    message: [`No GreenFarm rider is free to deliver your order ${number} right now.`, details.note ? `GreenFarm says: ${details.note}` : '',
      'You can wait for one, or send your own rider to collect it from your order page.'].filter(Boolean).join(' '),
  };
  if (status === 'Delivered' && order.fulfilment === 'pickup') return { title: 'Order collected', message: `${details.collector || 'Your rider'} collected your order ${number}.` };
  return { title: `Order ${status.toLowerCase()}`, message: `Your order ${number} is now ${status.toLowerCase()}.` };
}

/**
 * Tells the customer about an order's new status and, with `admin`, the admin too. "automatic" marks a change
 * nobody made by hand (an unconfirmed order cancelled by the server), which the admin sees as a system alert.
 * Besides order and delivery statuses, `status` can be "No Rider": GreenFarm telling the customer none is free yet.
 * The customer's email about it (services/orderEmails.ts) goes out once the transaction has committed.
 */
export async function notifyOrder(order: OrderDocument, status: string, session: ClientSession, admin: boolean | 'automatic' = false, details: OrderUpdateDetails = {}) {
  queueOrderEmail(order, status, session, details);
  await createNotification({
    audience: 'individual', recipient: String(order.user), recipientAccount: 'customer', type: 'order',
    ...customerNotice(order, status, details),
    link: `/my-orders/${order._id}`,
  }, session);
  if (!admin) return;
  const link = `/admin/orders?q=${encodeURIComponent(String(order.number))}`;
  const [alert, title, message]: [AdminAlertKey | 'order', string, string] =
    status === 'Order Placed' ? ['newOrders', 'New customer order', `Order #${order.number}: order placed.`]
    : status === 'Failed Delivery' ? ['failedDeliveries', 'Delivery failed', `Order #${order.number}: the delivery attempt failed. Arrange another attempt.`]
    : status === 'Declined' ? ['failedDeliveries', 'Delivery declined', `Order #${order.number}: the delivery partner declined this delivery. Assign another partner.`]
    : admin === 'automatic' ? ['systemAlerts', 'Order cancelled automatically', `Order #${order.number} was not confirmed in time, so it was cancelled and its stock is back on sale.`]
    : ['order', `Order ${status.toLowerCase()}`, `Order #${order.number}: ${status.toLowerCase()}.`];
  await notifyAdmin(alert, { title, message, link }, session);
}

/**
 * After an order takes `quantity` units of a product, tells the admin when it has just run out, or has just
 * dropped below their low-stock limit. Only the order that crosses the line sends a notice, not every order after.
 */
export async function notifyStockChange(product: { _id: unknown; name: string }, before: number, after: number, session: ClientSession) {
  const out = after <= 0 && before > 0;
  const threshold = out ? 0 : await lowStockThreshold(session);
  if (!out && !(before >= threshold && after < threshold)) return;
  await notifyAdmin('lowStock', {
    title: out ? 'Out of stock' : 'Low stock',
    message: out ? `${product.name} has sold out.` : `${product.name} is running low: ${after} left.`,
    link: `/admin/inventory/low-stock?q=${encodeURIComponent(product.name.slice(0, 200))}`,
  }, session);
}

// The admin's low-stock limit. There is one admin; if ADMIN_EMAIL ever changed, the most recent sign-in wins.
export async function lowStockThreshold(session?: ClientSession) {
  const settings = await AdminSettings.findOne({ managed: { $exists: false } }).sort({ lastLoginAt: -1 }).select('preferences.lowStockThreshold').session(session ?? null).lean();
  return settings?.preferences?.lowStockThreshold ?? DEFAULT_LOW_STOCK;
}
