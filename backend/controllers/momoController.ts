/**
 * Mobile money on the customer's order page, through Paystack (services/paystack.ts). Module: delivery.
 * Routes: POST /api/orders/:id/momo, /momo/check and /momo/cancel (the customer, routes/orderRoutes.ts);
 * POST /api/delivery/deliveries/:id/momo/check (the rider, routes/deliveryRoutes.ts);
 * POST /api/payments/paystack/webhook (Paystack, app.ts).
 * Security: customers reach only their own orders and riders only their current delivery (others look missing).
 * Paystack's notices are believed only with a valid signature, and even then the payment is read back from Paystack.
 */
import type { Request, Response } from 'express';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import Order from '../models/Order.js';
import * as validate from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import { securityLog } from '../services/securityLog.js';
import { cancelOpenPayment, settleOpenPayment, settlePayment, signedByPaystack, startPayment } from '../services/paystack.js';
import type { AppConfig } from '../types.js';

const ownOrder = async (req: Request) => {
  const order = await Order.findOne({ _id: validate.id(req.params.id, 'Order ID'), user: req.user._id });
  if (!order) throw new HttpError(404, 'Order not found');
  return order;
};

/** What the customer and the rider are told after a check. */
const STATE_MESSAGE: Record<string, string> = {
  paid: 'Payment received. Your receipt is ready.',
  pending: "The payment isn't finished yet. Approve it on your phone, then check again.",
  failed: "The payment didn't go through. You can try again or pay the rider in cash.",
  cancelled: 'Mobile money payment cancelled. Pay the rider in cash.',
  'paid-twice': 'This order was already paid. GreenFarm will refund the mobile money payment.',
  problem: 'GreenFarm is checking this payment and will contact you.',
};

export function momoController(config: AppConfig) {
  return {
    /** POST /api/orders/:id/momo: opens Paystack's page for this order (or the one already open). */
    pay: async (req: Request, res: Response) => {
      const attempt = await startPayment(await ownOrder(req), config.siteUrl);
      res.json({ authorizationUrl: attempt.authorizationUrl, reference: attempt.reference });
    },
    /** POST /api/orders/:id/momo/check: asks Paystack about the open payment (after coming back from Paystack's page). */
    check: async (req: Request, res: Response) => {
      const order = await ownOrder(req);
      const state = order.isPaid ? 'paid' : await settleOpenPayment(order._id) ?? 'none';
      res.json({ state, message: STATE_MESSAGE[state] ?? '' });
    },
    /** POST /api/orders/:id/momo/cancel: the customer pays cash instead. Paid already: says so and keeps the payment. */
    cancel: async (req: Request, res: Response) => {
      const order = await ownOrder(req);
      const state = order.isPaid ? 'paid' : await cancelOpenPayment(order) ?? 'none';
      res.json({ state, message: STATE_MESSAGE[state] ?? '' });
    },
    /** POST /api/delivery/deliveries/:id/momo/check: the rider asks whether the customer's payment arrived. */
    riderCheck: async (req: Request, res: Response) => {
      // The rider's own delivery: still open, or just finished by the payment itself (then it says so).
      const assignment = await DeliveryAssignment.findOne({ _id: validate.id(req.params.id, 'Delivery ID'), deliveryPartner: req.deliveryPartner._id }).select('order active status');
      if (!assignment || (!assignment.active && assignment.status !== 'Delivered')) throw new HttpError(404, 'Delivery not found');
      const order = await Order.findById(assignment.order).select('isPaid payment.provider');
      if (!order) throw new HttpError(404, 'Order not found');
      const state = order.isPaid ? 'paid' : assignment.active ? await settleOpenPayment(order._id) ?? 'none' : 'none';
      const delivered = state === 'paid' && (assignment.status === 'Delivered' || (await DeliveryAssignment.findById(assignment._id).select('status'))?.status === 'Delivered');
      const message = state === 'paid' ? (order.isPaid && order.payment?.provider !== 'paystack' ? 'This order is already paid.'
        : delivered ? 'Paid by mobile money and delivered. Do not take cash: hand over the items.' : 'Paid by mobile money. Do not take cash: check the delivery code, then hand over the items.')
        : state === 'pending' ? "Not paid yet. The customer is still paying on their phone." : 'No mobile money payment. Take cash, or let the customer pay again.';
      res.json({ state, message });
    },
  };
}

/**
 * POST /api/payments/paystack/webhook: Paystack's notice that something happened to a payment. Only charge.success is
 * acted on, and only after reading the payment back from Paystack. Answers 200 once handled (also for references that
 * aren't GreenFarm's, so Paystack stops sending them), 401 for a bad signature, 500 when it couldn't be recorded (Paystack
 * then sends it again).
 */
export async function paystackWebhook(req: Request, res: Response) {
  const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!signedByPaystack(body, req.get('x-paystack-signature'))) {
    securityLog(req, 'forbidden', { reason: 'paystack-signature' });
    throw new HttpError(401, 'Invalid signature');
  }
  let event: { event?: unknown; data?: { reference?: unknown } };
  try { event = JSON.parse(body.toString('utf8')); } catch { throw new HttpError(400, 'Invalid body'); }
  const reference = event?.data?.reference;
  if (event?.event === 'charge.success' && typeof reference === 'string' && /^GF-[A-Z0-9]{1,20}-[A-F0-9]{10}$/.test(reference)) await settlePayment(reference);
  res.sendStatus(200);
}
