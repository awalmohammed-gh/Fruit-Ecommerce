/**
 * Delivers order status emails after commit, including seller-originated cancellations. Each seller order has its
 * own receipt, naming the seller when it isn't GreenFarm (vendor checkout). A pre-order's receipt says when it is expected.
 */
import type { ClientSession, Types } from 'mongoose';
import User from '../models/User.js';
import type { OrderDocument } from '../models/Order.js';
import { orderLimits } from '../config/orderLimits.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { inBackground } from './background.js';
import { expectedText } from '../models/preorderOptions.js';
import { riderPayments } from './riderPayments.js';
import { paystackOn } from './paystack.js';
import { sendEmail, storefrontLink, type EmailSettings } from './email.js';
import { orderPlacedEmail, orderUpdateEmail, paymentReceiptEmail, type OrderUpdate, type OrderUpdateDetails, type PaymentReceiptEvent } from './emailTemplates.js';
import { receiptOf } from './receipts.js';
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
 * The order receipt is always sent, and so is the payment receipt: with the delivery (or collection) when the order was paid
 * in cash, and for mobile money once the office has confirmed it. Until then the delivered email says it is being
 * checked. Updates follow the customer's "Order updates" switch in their settings.
 */
interface Settings { email: EmailSettings | null; siteUrl: string; production: boolean }
let settings: Settings = { email: null, siteUrl: '', production: false };

/** Called by createApp: where emails go out from, and the storefront address their links point at. */
export function useOrderEmails(config: Pick<AppConfig, 'email' | 'siteUrl' | 'secureCookies'>) {
  settings = { email: config.email, siteUrl: config.siteUrl, production: config.secureCookies };
}

// `path`: where the email's link goes, when not the order's own page (a checkout's receipt page).
type Queued = { order: OrderDocument; status: string; details?: OrderUpdateDetails; path?: string };
const queues = new WeakMap<ClientSession, Queued[]>();

/** A fresh queue for each attempt of a transaction. */
export const startOrderEmails = (session: ClientSession) => { queues.set(session, []); };

/**
 * Queues the email for `status` (the order status, the delivery step, or "No Rider"), if that change has one.
 * `details` are copied now, so the email names the rider assigned in this transaction.
 */
export function queueOrderEmail(order: OrderDocument, status: string, session: ClientSession, details?: OrderUpdateDetails) {
  if (!settings.email || (!RECEIPTS.includes(status) && !UPDATES[status] && !Object.hasOwn(PAID, status))) return;
  queues.get(session)?.push({ order, status, ...(details && { details: { ...details } }) });
}

/**
 * One checkout's order email (services/oneCheckout.ts): one receipt for every seller's part placed under `receipt`,
 * instead of one email per seller. It lists every item, the receipt's totals and number, and links to the checkout's
 * page. A pre-order receipt says when the last of its goods is expected.
 */
export function queueCheckoutEmail(receipt: { _id: Types.ObjectId; kind?: string | null; subtotal: number; deliveryFee: number; tax: number; total: number },
  orders: OrderDocument[], session: ClientSession) {
  const first = orders[0];
  if (!settings.email || !first) return;
  const latest = orders.map((order) => order.preorder).filter((terms) => !!terms)
    .sort((a, b) => (b!.expectedTo ?? b!.expectedFrom).getTime() - (a!.expectedTo ?? a!.expectedFrom).getTime())[0];
  // Only what send() reads for a receipt.
  const combined = {
    _id: receipt._id, number: String(receipt._id).slice(-8).toUpperCase(), customer: first.customer, shippingAddress: first.shippingAddress,
    items: orders.flatMap((order) => order.items), subtotal: receipt.subtotal, deliveryFee: receipt.deliveryFee, tax: receipt.tax, total: receipt.total,
    ...(latest && { preorder: latest }),
  } as unknown as OrderDocument;
  queues.get(session)?.push({ order: combined, status: receipt.kind === 'preorder' ? 'Pre-ordered' : 'Order Placed', path: `/my-orders/checkout/${receipt._id}` });
}

/** After the commit: sends what the transaction queued. */
export function sendOrderEmails(session: ClientSession) {
  const queued = queues.get(session) ?? [];
  queues.delete(session);
  const email = settings.email;
  if (!email) return;
  for (const item of queued) inBackground(`Order email (${item.status})`, () => send(email, item.order, item.status, item.details, item.path));
}

// Delivery steps and order statuses that send an update. "Picked Up" is the moment an order goes out for delivery
// (the partner then marks "On The Way", which sends nothing more). "Assigned" is sent by management assigning a
// rider (a partner accepting changes nothing the customer sees), and "No Rider" when GreenFarm tells the customer
// none is free yet. An order the customer's own rider collected is Delivered too, with its own wording.
const RECEIPTS = ['Order Placed', 'Pre-ordered'];
const UPDATES: Record<string, (order: OrderDocument) => OrderUpdate> = {
  Confirmed: () => 'confirmed',
  // Pre-orders: the goods came (which confirms the order), or are expected on another date.
  'Stock Ready': () => 'preorder-arrived',
  'New Date': () => 'preorder-new-date',
  Assigned: () => 'rider-assigned',
  'No Rider': () => 'no-rider',
  'Picked Up': () => 'on-the-way',
  // Only while mobile money is being checked; otherwise the payment receipt goes out instead.
  Delivered: () => 'delivered',
  'Failed Delivery': () => 'delivery-failed',
  Refunded: () => 'refunded',
  // cancelCode says who cancelled; orders cancelled before it existed have only the sentence.
  Cancelled: (order) => order.cancelCode === 'customer' || order.cancelReason === 'Cancelled by customer' ? 'cancelled-by-customer'
    : order.cancelCode === 'seller' || order.cancelReason === 'Cancelled by vendor' ? (order.preorder ? 'preorder-not-supplied' : 'cancelled-by-vendor')
    : order.cancelCode === 'automatic' || order.cancelReason.startsWith('Cancelled automatically') ? 'cancelled-automatically' : 'cancelled-by-greenfarm',
};
// Events that send the payment receipt, and what it says happened.
const PAID: Record<string, (order: OrderDocument) => PaymentReceiptEvent> = {
  Delivered: (order) => order.fulfilment === 'pickup' ? 'collected' : 'delivered',
  'Payment Confirmed': () => 'confirmed',
  'Payment Corrected': () => 'corrected',
};

async function send(email: EmailSettings, order: OrderDocument, status: string, details?: OrderUpdateDetails, path?: string) {
  const customer = order.customer;
  if (!customer?.email) return;
  const name = customer.name.trim().split(/\s+/)[0] ?? '';
  const link = storefrontLink(settings.siteUrl, settings.production, path ?? `/my-orders/${order._id}`);
  const number = String(order.number);
  const bought = {
    items: order.items.map(({ name: item, unit, price, quantity }) => ({ name: item, unit, price, quantity })),
    subtotal: order.subtotal, deliveryFee: order.deliveryFee, tax: order.tax, total: order.total,
    ...(order.vendorId && !order.vendorId.equals(GREENFARM_VENDOR_ID) && order.vendorSnapshot?.name && { seller: order.vendorSnapshot.name }),
  };
  // The receipt reads nothing first, so it always leaves before any later email about the same order.
  if (RECEIPTS.includes(status)) {
    return sendEmail(email, orderPlacedEmail({
      to: customer.email, name, number, ...bought,
      ...(order.preorder && { expected: expectedText(order.preorder.expectedFrom, order.preorder.expectedTo) }),
      address: order.shippingAddress ?? {}, link, confirmWithinHours: orderLimits.confirmWithinHours,
    }));
  }
  const receipt = PAID[status] && receiptOf(order);
  if (receipt) {
    return sendEmail(email, paymentReceiptEmail({
      to: customer.email, name, number, ...bought, event: PAID[status]!(order), receipt, paidAt: order.paidAt ?? new Date(),
      reference: order.payment?.reference ?? '', collector: details?.collector ?? '', link: link && `${link}/receipt`,
    }));
  }
  if (!UPDATES[status]) return;
  const [user, { mobileMoney }] = await Promise.all([User.findById(order.user).select('isActive preferences.notifications.order').lean(), riderPayments()]);
  if (!user || !user.isActive || user.preferences?.notifications?.order === false) return;
  return sendEmail(email, orderUpdateEmail({
    to: customer.email, name, number, update: UPDATES[status]!(order), total: order.total, link, confirmWithinHours: orderLimits.confirmWithinHours,
    ownRider: !order.vendorId || order.vendorId.equals(GREENFARM_VENDOR_ID),
    details: { ...details, mobileMoney: !!mobileMoney || paystackOn(), momoRequest: paystackOn(), ...(status === 'Cancelled' && order.preorder && { note: order.cancelReason }) },
  }));
}
