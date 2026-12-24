/**
 * Mobile money at the customer's door, through Paystack (services/paystack.ts). Module: delivery.
 * Routes, the rider (routes/deliveryRoutes.ts): POST /api/delivery/deliveries/:id/momo (send the request to the
 * customer's number), /momo/code (the one-time code some networks send), /momo/check and /momo/cancel.
 * The customer (routes/orderRoutes.ts): POST /api/orders/:id/momo/check only reads. Paying and cancelling on the order
 * page (POST /api/orders/:id/momo and /momo/cancel) are refused with 410 since 2026-12-22: customers pay at the door.
 * Paystack: POST /api/payments/paystack/webhook (app.ts).
 * Security: customers reach only their own orders and riders only their current delivery (others look missing). The
 * amount always comes from the order. Paystack's notices are believed only with a valid signature, and even then the
 * payment is read back from Paystack.
 */
import type { Request, Response } from 'express';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import Order from '../models/Order.js';
import * as validate from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import { securityLog } from '../services/securityLog.js';
import { BOOST_REFERENCE, settleBoostPayment } from '../services/boosts.js';
import { BRAND_REFERENCE, settleBrandPayment } from '../services/brandPay.js';
import { settleTransfer } from '../services/paystackTransfers.js';
import { cancelDoorRequest, chargeAtDoor, isMomoNetwork, momoPhone, settleOpenPayment, settlePayment, signedByPaystack, submitDoorCode } from '../services/paystack.js';
import type { AppConfig } from '../types.js';

const ownOrder = async (req: Request) => {
  const order = await Order.findOne({ _id: validate.id(req.params.id, 'Order ID'), user: req.user._id });
  if (!order) throw new HttpError(404, 'Order not found');
  return order;
};

/** Customers pay their rider at the door; nothing is paid on the order page. */
export const PAY_AT_DOOR = 'Pay your rider at your door, in cash or by mobile money: the rider sends a request to your phone and you approve it with your PIN.';
/** The rider's own delivery that is still open, with its order. Another rider's looks missing. */
async function ownDelivery(req: Request) {
  const assignment = await DeliveryAssignment.findOne({ _id: validate.id(req.params.id, 'Delivery ID'), deliveryPartner: req.deliveryPartner._id, active: true });
  if (!assignment) throw new HttpError(404, 'Delivery not found');
  const order = await Order.findById(assignment.order);
  if (!order) throw new HttpError(404, 'Order not found');
  return { assignment, order };
}

/** What the customer is told after a check. */
const STATE_MESSAGE: Record<string, string> = {
  paid: 'Payment received. Your receipt is ready.',
  pending: "The payment isn't finished yet. Approve it on your phone, then check again.",
  failed: "The payment didn't go through. Your rider can send a new request, or you can pay in cash.",
  cancelled: 'The mobile money request was cancelled. Pay your rider in cash, or ask them to send a new request.',
  'paid-twice': 'This order was already paid. GreenFarm will refund the mobile money payment.',
  problem: 'GreenFarm is checking this payment and will contact you.',
};

export function momoController(config: AppConfig) {
  return {
    /** POST /api/orders/:id/momo and /momo/cancel: no longer offered (an older open page may still call them). */
    payAtDoor: async (req: Request, res: Response) => {
      await ownOrder(req);
      throw new HttpError(410, PAY_AT_DOOR);
    },
    /** POST /api/orders/:id/momo/check: asks Paystack about the open request or payment. Only reads; never pays. */
    check: async (req: Request, res: Response) => {
      const order = await ownOrder(req);
      const state = order.isPaid ? 'paid' : await settleOpenPayment(order._id, order.trip) ?? 'none';
      res.json({ state, message: STATE_MESSAGE[state] ?? '' });
    },
    /**
     * POST /api/delivery/deliveries/:id/momo: the rider asks for mobile money. Body: { phone, network } (mtn, vod for
     * Telecel, atl for AirtelTigo). Paystack charges that number for the order's total; the customer approves on
     * their phone. Answers { state: pending | code | paid | failed | problem, message, delivery }.
     */
    riderCharge: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const phone = momoPhone(req.body.phone);
      if (!phone) throw new HttpError(400, "Type the customer's mobile money number: 10 digits, like 024 123 4567.");
      if (!isMomoNetwork(req.body.network)) throw new HttpError(400, 'Choose the network: MTN, Telecel or AirtelTigo.');
      const { assignment, order } = await ownDelivery(req);
      res.json(await chargeAtDoor(order, assignment, phone, req.body.network));
    },
    /** POST /api/delivery/deliveries/:id/momo/code: the one-time code the customer's network sent. Body: { code }. */
    riderCode: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const code = typeof req.body.code === 'string' ? req.body.code.replace(/\s/g, '') : '';
      const { order } = await ownDelivery(req);
      res.json(await submitDoorCode(order, code));
    },
    /** POST /api/delivery/deliveries/:id/momo/cancel: the rider stops the waiting request (to take cash or try again). */
    riderCancel: async (req: Request, res: Response) => {
      const { order } = await ownDelivery(req);
      const state = order.isPaid ? 'paid' : await cancelDoorRequest(order);
      const message = state === 'paid' ? 'Already paid by mobile money. Do not take cash.'
        : state === 'cancelled' ? 'Request cancelled. Take cash, or send a new request.' : 'No request was waiting. Take cash, or send a new request.';
      res.json({ state, message });
    },
    /** POST /api/delivery/deliveries/:id/momo/check: the rider asks whether the customer's payment arrived. */
    riderCheck: async (req: Request, res: Response) => {
      // The rider's own delivery: still open, or just finished by the payment itself (then it says so).
      const assignment = await DeliveryAssignment.findOne({ _id: validate.id(req.params.id, 'Delivery ID'), deliveryPartner: req.deliveryPartner._id }).select('order active status');
      if (!assignment || (!assignment.active && assignment.status !== 'Delivered')) throw new HttpError(404, 'Delivery not found');
      const order = await Order.findById(assignment.order).select('isPaid payment.provider trip');
      if (!order) throw new HttpError(404, 'Order not found');
      const state = order.isPaid ? 'paid' : assignment.active ? await settleOpenPayment(order._id, order.trip) ?? 'none' : 'none';
      const delivered = state === 'paid' && (assignment.status === 'Delivered' || (await DeliveryAssignment.findById(assignment._id).select('status'))?.status === 'Delivered');
      const message = state === 'paid' ? (order.isPaid && order.payment?.provider !== 'paystack' ? 'This order is already paid.'
        : delivered ? 'Paid by mobile money and delivered. Do not take cash: hand over the items.' : 'Paid by mobile money. Do not take cash: check the delivery code, then hand over the items.')
        : state === 'pending' ? "Not paid yet. The customer hasn't approved it on their phone." : 'No mobile money payment. Take cash, or send a new request.';
      res.json({ state, message });
    },
  };
}

/**
 * POST /api/payments/paystack/webhook: Paystack's notice that something happened to a payment. Only charge.success
 * and transfer.success, .failed and .reversed (a seller's money, services/paystackTransfers.ts) are acted on, and only
 * after reading the payment back from Paystack. Answers 200 once handled (also for references that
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
  // GF-BST…: a seller's Product Boost. GF-BRD…: a brand's advert. Every other GF- reference: an order.
  if (event?.event === 'charge.success' && typeof reference === 'string' && /^GF-[A-Z0-9]{1,20}-[A-F0-9]{10}$/.test(reference))
    await (BOOST_REFERENCE.test(reference) ? settleBoostPayment(reference) : BRAND_REFERENCE.test(reference) ? settleBrandPayment(reference) : settlePayment(reference));
  if (typeof event?.event === 'string' && event.event.startsWith('transfer.') && typeof reference === 'string') await settleTransfer(reference);
  res.sendStatus(200);
}
