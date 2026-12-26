/**
 * Sends scoped account notifications and reads the super admin's platform stock-alert preferences.
 * Phase 9 adds seller-team notices (audience "vendor"): notifyVendor, and the order, stock and listing-review notices
 * built on it. Pre-orders use notifyOrder too, with the order status "Pre-ordered" and the events "Stock Ready" (the
 * goods came and the order is confirmed) and "New Date". vendorFeed is the only filter that reads them, and it requires the business's ID (resolved from the
 * member's verified membership by vendorAuth, never from the request) and the member's permissions.
 */
import mongoose, { type ClientSession, type PipelineStage, type QueryFilter } from 'mongoose';
import Notification, { NotificationCounter, type NotificationDocument } from '../models/Notification.js';
import NotificationReceipt from '../models/NotificationReceipt.js';
import AdminSettings, { ADMIN_ALERT_KEYS, DEFAULT_LOW_STOCK, type AdminAlertKey, type AdminSettingsDocument } from '../models/AdminSettings.js';
import type { AccountType } from '../models/Session.js';
import type { OrderDocument } from '../models/Order.js';
import Vendor from '../models/Vendor.js';
import type { VendorPermission } from '../models/VendorMembership.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import { expectedText } from '../models/preorderOptions.js';
import { queueOrderEmail } from './orderEmails.js';
import type { OrderUpdateDetails } from './emailTemplates.js';
import { pushWhenSaved } from './pushDelivery.js';

export interface NotificationIdentity { accountType: AccountType; accountId: string; mutedTypes?: string[] }
export interface NotificationInput {
  audience: 'individual' | 'customers' | 'all' | 'vendor';
  vendorId?: mongoose.Types.ObjectId;
  permission?: VendorPermission | null;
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

/** Notices waiting to be saved together, by the transaction that makes them (noticesTogether). */
const together = new WeakMap<ClientSession, InstanceType<typeof Notification>[]>();

/**
 * Runs `work`; the notices it makes with this transaction's `session` are saved together when it ends: one feed-counter
 * update and one insert for all of them, numbered in the order they were made, instead of two database calls each.
 * They are in the same transaction, so a rollback still leaves none behind, and web push still waits for the commit.
 * Only for code that never reads back a notice it just made: createNotification returns it before it is saved.
 */
export async function noticesTogether<T>(session: ClientSession, work: () => Promise<T>): Promise<T> {
  if (together.has(session)) return work();
  const waiting: InstanceType<typeof Notification>[] = [];
  together.set(session, waiting);
  let result: T;
  try { result = await work(); } finally { together.delete(session); }
  if (waiting.length) {
    const counter = await NotificationCounter.findOneAndUpdate({ _id: 'feed' }, { $inc: { value: waiting.length } }, { session, returnDocument: 'after' });
    if (!counter) throw new Error('Notification counter has not been initialized');
    waiting.forEach((notice, index) => { notice.sequence = counter.value - waiting.length + 1 + index; });
    await Notification.insertMany(waiting, { session });
    for (const notice of waiting) pushWhenSaved(notice._id, session);
  }
  return result;
}

export async function createNotification(input: NotificationInput, session?: ClientSession): Promise<InstanceType<typeof Notification>> {
  const link = notificationLink(input.link);
  const waiting = session && together.get(session);
  if (waiting) {
    const notice = new Notification({ ...input, link });
    waiting.push(notice);
    return notice;
  }
  const write = async (active: ClientSession) => {
    const counter = await NotificationCounter.findOneAndUpdate({ _id: 'feed' }, { $inc: { value: 1 } }, { session: active, returnDocument: 'after' });
    if (!counter) throw new Error('Notification counter has not been initialized');
    const [notification] = await Notification.create([{ ...input, link, sequence: counter.value }], { session: active });
    return notification!;
  };
  const notification = session ? await write(session) : await mongoose.connection.transaction(write);
  // Web push (services/pushDelivery.ts): sent to the recipients' devices once this notice is saved, never before, and
  // in the background, so it never decides whether the change that made the notice succeeds.
  pushWhenSaved(notification._id, session);
  return notification;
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
/**
 * The notices a seller-team member may see: this business's vendor notices that need no permission or one the member
 * holds. Customer, partner and admin feeds never match them (visibleNotifications has no "vendor" audience).
 * @param vendorId the business, from req.vendorAccess (a verified active membership)
 * @param permissions the member's effective permissions, from the same membership
 */
export function vendorFeed(vendorId: mongoose.Types.ObjectId, permissions: readonly VendorPermission[]): QueryFilter<NotificationDocument> {
  return {
    audience: 'vendor', vendorId, expiresAt: { $gt: new Date() },
    $or: [{ permission: null }, { permission: { $in: [...permissions] } }],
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
 * The admin notices that have their own switch in Settings → Notifications Settings, by preference key.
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

/**
 * Tells whose account was used about a finished admin sign-in, so one they didn't make is noticed. The super admin hears
 * about everybody's; another administrator only about their own.
 * @param device where from, e.g. "Chrome on Windows" (services/deviceLabel.ts)
 */
export async function notifyAdminSignIn(account: Pick<AdminSettingsDocument, '_id' | 'fullName' | 'managed'>, device: string) {
  const own = {
    title: 'New sign-in to your account', message: `Your management account was opened with ${device}. If this wasn't you, change your password now.`,
    link: '/admin/settings?section=security',
  };
  if (!account.managed) return void await notifyAdmin('systemAlerts', own);
  await createNotification({ audience: 'individual', recipient: String(account._id), recipientAccount: 'admin', type: ADMIN_ALERTS.systemAlerts, ...own });
  await notifyAdmin('systemAlerts', {
    title: 'An administrator signed in', message: `${account.fullName} signed in with ${device}. If this looks wrong, sign them out under Administrators.`,
    link: '/admin/administrators',
  });
}

/**
 * A notice for one seller business's team (Phase 9). Members see it in the seller workspace when they hold
 * `permission` (every active member when it is omitted). Nothing is sent for GreenFarm's own store, whose notices go
 * to the admin. Pass the business transaction's session so a rollback leaves no notice behind.
 * @param notice title, message, type ("vendor-order", "vendor-stock" or "vendor-listing") and a page under
 *   /seller/:slug/ (`page`, e.g. "orders/123"); the business's slug is looked up here.
 * Writes: one Notification (and the feed counter). Reads: the vendor's slug.
 */
export async function notifyVendor(vendorId: mongoose.Types.ObjectId | null | undefined,
  notice: { title: string; message: string; type: string; permission?: VendorPermission; page?: string }, session: ClientSession) {
  if (!vendorId || vendorId.equals(GREENFARM_VENDOR_ID)) return;
  const vendor = await Vendor.findById(vendorId).select('slug').session(session).lean();
  if (!vendor) return;
  await createNotification({
    audience: 'vendor', vendorId, permission: notice.permission ?? null, type: notice.type, title: notice.title, message: notice.message,
    link: `/seller/${vendor.slug}/${notice.page ?? 'overview'}`,
  }, session);
}

/** "Expected around 12 January 2027." for a pre-order. */
const expectedOf = (order: OrderDocument) => (order.preorder ? `Expected ${expectedText(order.preorder.expectedFrom, order.preorder.expectedTo)}.` : '');
/** Cancelled before its goods came: nothing goes back on sale. */
const neverSupplied = (order: OrderDocument) => !!order.preorder && !order.preorder.readyAt;

/**
 * Tells the seller's team about a new, cancelled or delivered order (orders:read). The order number and its own
 * products only: no customer details. Other statuses are ones the seller set or rider updates they follow on the page.
 */
export async function notifyVendorOrder(order: OrderDocument, status: string, session: ClientSession) {
  const number = `#${order.number}`;
  const items = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const notice = status === 'Pre-ordered' ? { title: 'New pre-order', message: `Pre-order ${number}: ${items} ${items === 1 ? 'item' : 'items'}. ${expectedOf(order)}` }
    : status === 'Cancelled' && neverSupplied(order) ? { title: 'Pre-order cancelled', message: `Pre-order ${number} was cancelled. Its place is free again.` }
    : status === 'Order Placed' ? { title: 'New order', message: `Order ${number}: ${items} ${items === 1 ? 'item' : 'items'} to confirm and pack.` }
    : status === 'Cancelled' ? { title: 'Order cancelled', message: `Order ${number} was cancelled. Its stock is back on sale.` }
    : status === 'Delivered' ? { title: 'Order delivered', message: `Order ${number} was delivered.` }
    : null;
  if (notice) await notifyVendor(order.vendorId, { ...notice, type: 'vendor-order', permission: 'orders:read', page: `orders/${order._id}` }, session);
}

/**
 * After an order takes stock from a seller's listing, tells the seller's team (catalog:read) when it has just run out
 * or dropped below the business's own low-stock level. Only the order that crosses the line sends a notice.
 */
export async function notifyVendorStock(vendorId: mongoose.Types.ObjectId, product: { _id: unknown; name: string }, before: number, after: number,
  threshold: number, session: ClientSession) {
  const out = after <= 0 && before > 0;
  if (!out && !(before >= threshold && after < threshold)) return;
  await notifyVendor(vendorId, {
    type: 'vendor-stock', permission: 'catalog:read', page: `products/${String(product._id)}`,
    title: out ? 'Out of stock' : 'Low stock',
    message: out ? `${product.name} has sold out.` : `${product.name} is running low: ${after} left.`,
  }, session);
}

/** What the customer's notification says about `status`; `details` name the rider, or carry GreenFarm's note. */
function customerNotice(order: OrderDocument, status: string, details: OrderUpdateDetails) {
  const number = `#${order.number}`;
  if (status === 'Pre-ordered') return { title: 'Pre-order received', message: `Your pre-order ${number} has been received. ${expectedOf(order)} We will tell you when it arrives.` };
  if (status === 'Stock Ready') return { title: 'Your pre-order has arrived', message: `The goods for order ${number} have arrived and are being prepared for delivery.` };
  if (status === 'New Date') return {
    title: 'New expected date',
    message: `Your pre-order ${number} is now expected ${details.expected}.${details.note ? ` The seller says: ${details.note}` : ''} If you'd rather not wait, you can cancel it free of charge from your order page.`,
  };
  if (status === 'Cancelled' && order.preorder && order.cancelCode !== 'customer') return { title: 'Pre-order cancelled', message: `${order.cancelCode === 'seller' ? `The seller cancelled your pre-order ${number}: ${order.cancelReason}.` : `GreenFarm had to cancel your pre-order ${number}.`} You haven't been charged.` };
  // GreenFarm cancelled it with a reason for the customer (a suspended seller's orders, cancelAsGreenFarm).
  if (status === 'Cancelled' && order.cancelCode === 'greenfarm' && details.note) return { title: 'Order cancelled', message: `We're sorry: GreenFarm had to cancel your order ${number} because ${details.note}. You haven't been charged.` };
  if (status === 'Order Placed') return { title: 'Order received', message: `Your order ${number} has been received.` };
  if (status === 'Declined') return { title: 'Delivery needs attention', message: `GreenFarm is arranging another delivery attempt for order ${number}.` };
  if (status === 'Failed Delivery') return { title: 'Delivery needs attention', message: `GreenFarm is arranging another delivery attempt for order ${number}. The old delivery code no longer works: a new one shows on your order page once the next rider has your order.` };
  if (status === 'Assigned') return {
    title: 'Rider assigned',
    message: `${details.rider || 'A GreenFarm rider'}${details.transport ? ` (${details.transport})` : ''} will deliver your order ${number}. You can call them from your order page.`,
  };
  if (status === 'No Rider') return {
    title: 'No rider free yet',
    message: [`No GreenFarm rider is free to deliver your order ${number} right now.`, details.note ? `GreenFarm says: ${details.note}` : '',
      // Only GreenFarm's own orders can be collected by the customer's rider (Phase 11).
      !order.vendorId || order.vendorId.equals(GREENFARM_VENDOR_ID) ? 'You can wait for one, or send your own rider to collect it from your order page.'
        : 'We will assign one as soon as one is free.'].filter(Boolean).join(' '),
  };
  if (status === 'Delivered' && order.fulfilment === 'pickup') return { title: 'Order collected', message: `${details.collector || 'Your rider'} collected your order ${number}.` };
  return { title: `Order ${status.toLowerCase()}`, message: `Your order ${number} is now ${status.toLowerCase()}.` };
}

/**
 * Tells the customer about an order's new status and, with `admin`, the admin too. "automatic" marks a change
 * nobody made by hand (an unconfirmed order cancelled by the server), which the admin sees as a system alert.
 * Besides order and delivery statuses, `status` can be "No Rider": GreenFarm telling the customer none is free yet.
 * The customer's email about it (services/orderEmails.ts) goes out once the transaction has committed.
 * For an independent seller's order the seller's team is told too (notifyVendorOrder), unless `seller` is false:
 * the seller made the change themselves.
 * `customer` false leaves out the customer's notice, and `customerEmail` false their email (it follows `customer`
 * unless given): one checkout tells the customer once per receipt, and a trip's other parts once for the whole trip
 * (services/oneCheckout.ts, services/trips.ts).
 */
export async function notifyOrder(order: OrderDocument, status: string, session: ClientSession, admin: boolean | 'automatic' = false,
  details: OrderUpdateDetails = {}, { seller = true, customer = true, customerEmail = customer }: { seller?: boolean; customer?: boolean; customerEmail?: boolean } = {}) {
  if (customerEmail) queueOrderEmail(order, status, session, details);
  if (seller) await notifyVendorOrder(order, status, session);
  if (customer) await createNotification({
    audience: 'individual', recipient: String(order.user), recipientAccount: 'customer', type: 'order',
    ...customerNotice(order, status, details),
    link: `/my-orders/${order._id}`,
  }, session);
  if (!admin) return;
  const link = `/admin/orders?q=${encodeURIComponent(String(order.number))}`;
  const [alert, title, message]: [AdminAlertKey | 'order', string, string] =
    status === 'Pre-ordered' ? ['newOrders', 'New pre-order', `Order #${order.number}: pre-order placed. ${expectedOf(order)}`]
    : status === 'Order Placed' ? ['newOrders', 'New customer order', `Order #${order.number}: order placed.`]
    : status === 'Failed Delivery' ? ['failedDeliveries', 'Delivery failed', `Order #${order.number}: the delivery attempt failed. Arrange another attempt.`]
    : status === 'Declined' ? ['failedDeliveries', 'Delivery declined', `Order #${order.number}: the delivery partner declined this delivery. Assign another partner.`]
    : admin === 'automatic' ? ['systemAlerts', 'Order cancelled automatically', `Order #${order.number} was not confirmed in time, so it was cancelled and its stock is back on sale.`]
    : ['order', `Order ${status.toLowerCase()}`, `Order #${order.number}: ${status.toLowerCase()}.`];
  await notifyAdmin(alert, { title, message, link }, session);
}

/**
 * After an order takes `quantity` units of a product, tells the admin when it has just run out, or has just
 * dropped below their low-stock limit. Only the order that crosses the line sends a notice, not every order after.
 * `product.name` may include the selling option ("Rice (5kg bag)"); `search` is the product's own name, for the link.
 */
export async function notifyStockChange(product: { _id: unknown; name: string }, before: number, after: number, session: ClientSession, search = product.name) {
  const out = after <= 0 && before > 0;
  const threshold = out ? 0 : await lowStockThreshold(session);
  if (!out && !(before >= threshold && after < threshold)) return;
  await notifyAdmin('lowStock', {
    title: out ? 'Out of stock' : 'Low stock',
    message: out ? `${product.name} has sold out.` : `${product.name} is running low: ${after} left.`,
    link: `/admin/inventory/low-stock?q=${encodeURIComponent(search.slice(0, 200))}`,
  }, session);
}

// The admin's low-stock limit. There is one admin; if ADMIN_EMAIL ever changed, the most recent sign-in wins.
export async function lowStockThreshold(session?: ClientSession) {
  const settings = await AdminSettings.findOne({ managed: { $exists: false } }).sort({ lastLoginAt: -1 }).select('preferences.lowStockThreshold').session(session ?? null).lean();
  return settings?.preferences?.lowStockThreshold ?? DEFAULT_LOW_STOCK;
}
