/**
 * The office's side of payment at the door (/api/admin). Module: delivery administration.
 * - cash, riderCash, handIn, handIns: what each rider still holds, counting what they bring in, and the history.
 * - shortages, settleShortage: cash missing from hand-ins, until it is repaid or let go.
 * - mobileMoney, checkMobileMoney: payments riders recorded, checked against GreenFarm's mobile money statement.
 * - saveSettings: the cash limit and GreenFarm's mobile money account.
 * - complete: finishing a delivery without the customer's code, after phoning them, with a reason.
 * Routes: routes/adminRoutes.ts. Cash and mobile money are Finance's (finance:read to look, finance:write to change),
 * completing a delivery is Delivery's (delivery:write), and the settings the Super Admin's alone: customers send money to
 * that number. Rules: services/riderPayments.ts.
 * Riders have separate accounts and no route here, and staff who also ride can't count their own cash.
 * Every change is written to the platform operations log (or the seller's log for a seller's order) with who made it.
 */
import mongoose, { Types } from 'mongoose';
import type { Request, Response } from 'express';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import { HISTORY_KEPT } from '../models/DeliveryRate.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import Order, { MOMO_CHECKS, type MomoCheck } from '../models/Order.js';
import { recordOperation } from '../models/PlatformOperation.js';
import RiderHandIn from '../models/RiderHandIn.js';
import RiderShortage from '../models/RiderShortage.js';
import RiderPaymentSettings, { MAX_CASH_LIMIT, MOMO_NETWORKS, type MomoNetwork } from '../models/RiderPaymentSettings.js';
import { auditPlatformOrder } from '../models/VendorActivity.js';
import { roundMoney } from '../config/pricing.js';
import * as validate from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import { record } from '../services/delivery.js';
import { createNotification, notifyOrder } from '../services/notifications.js';
import { setStatus, transaction } from '../services/orders.js';
import { cashHeld, handIn, heldOrders, notifyPayment, readDoorPayment, recordPayment, rethrowUsedReference, riderPayments, settleShortage, shortagesLeft } from '../services/riderPayments.js';
import { adminOrderView } from './adminOrderController.js';
import { forStaff } from '../services/staffOrders.js';
import { momoPending, momoPendingError } from '../services/paystack.js';
import { paymentReference, riderTrip, tripNumber } from '../services/trips.js';

const PAGE = 20;
/** The most orders one hand-in can cover; the rest stay held for the next count. */
const MAX_ORDERS = 200;
const RIDER = 'fullName phone region';
const cedis = (value: number) => `GH₵${value.toFixed(2)}`;
const pageOf = (req: Request) => Math.max(1, Number.parseInt(String(req.query.page ?? ''), 10) || 1);
const pagination = (page: number, total: number) => ({ page, limit: PAGE, total, totalPages: Math.max(1, Math.ceil(total / PAGE)) });

/** An amount in cedis with at most two decimals. @throws 400 */
function amount(value: unknown, max: number, what: string) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max || roundMoney(value) !== value)
    throw new HttpError(400, `Enter ${what} from 0 to ${max} cedis, with at most two decimals`);
  return value;
}
async function riderOf(req: Request) {
  const partner = await DeliveryPartner.findById(validate.id(req.params.partnerId, 'Delivery partner'));
  if (!partner) throw new HttpError(404, 'Delivery partner not found');
  return partner;
}
const changedMeanwhile = () => new HttpError(409, 'Someone else changed these settings just now. Reload the page and try again.');
/** The settings as staff see them, with who last changed them and the recent history, newest first. */
async function shownSettings() {
  const [current, saved] = await Promise.all([riderPayments(), RiderPaymentSettings.findById('rider-payments').lean()]);
  return {
    cashLimit: current.cashLimit, momoNetwork: saved?.momoNetwork ?? '', momoNumber: saved?.momoNumber ?? '', momoName: saved?.momoName ?? '',
    networks: Object.entries(MOMO_NETWORKS).map(([key, label]) => ({ key, label })),
    version: saved?.__v ?? null, updatedBy: saved?.updatedBy ?? null, updatedAt: saved?.updatedAt ?? null, history: [...(saved?.history ?? [])].reverse(),
  };
}

export const riderPaymentController = {
  /** GET: every rider holding cash (most first), the total, how many mobile money payments wait for a check, and the settings. */
  cash: async (_req: Request, res: Response) => {
    const [held, missing, toCheck, problems, settings] = await Promise.all([
      cashHeld(), shortagesLeft(),
      Order.countDocuments({ 'payment.method': 'mobile-money', 'payment.check.state': 'pending' }),
      Order.countDocuments({ 'payment.method': 'mobile-money', 'payment.check.state': 'problem' }),
      shownSettings(),
    ]);
    const partners = await DeliveryPartner.find({ _id: { $in: [...held.keys()] } }).select(`${RIDER} applicationStatus`).lean();
    const riders = partners.map((partner) => ({ ...partner, ...held.get(String(partner._id))! })).sort((a, b) => b.amount - a.amount);
    res.json({ riders, total: roundMoney(riders.reduce((sum, entry) => sum + entry.amount, 0)), momo: { toCheck, problems },
      shortages: { riders: missing.size, left: roundMoney([...missing.values()].reduce((sum, left) => sum + left, 0)) }, settings });
  },
  /** GET: the delivered cash orders one rider still has to hand in (the oldest MAX_ORDERS). */
  riderCash: async (req: Request, res: Response) => {
    const partner = await riderOf(req);
    const [orders, held] = await Promise.all([heldOrders(partner._id, MAX_ORDERS), cashHeld([partner._id])]);
    res.json({
      rider: { _id: partner._id, fullName: partner.fullName, phone: partner.phone },
      orders: orders.map((order) => ({ _id: order._id, number: order.number, amount: order.payment!.amount, at: order.payment!.at })),
      held: held.get(String(partner._id)) ?? { amount: 0, orders: 0 },
    });
  },
  /**
   * POST: the office counted a rider's cash. Body: { orders: the order IDs on screen, counted, reason }.
   * @returns 201 { message, handIn }. 400 a difference without a reason; 403 counting your own; 409 already handed in.
   */
  handIn: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const partner = await riderOf(req);
    if (partner.email === req.admin.email.toLowerCase()) throw new HttpError(403, 'Someone else has to count your own cash');
    const { orders } = req.body;
    if (!Array.isArray(orders) || !orders.length || orders.length > MAX_ORDERS) throw new HttpError(400, 'Choose the orders this cash is for');
    const ids = [...new Set(orders.map((id) => validate.id(id, 'Order ID')))];
    const counted = amount(req.body.counted, 1_000_000, 'the cash you counted');
    const reason = validate.text(req.body, 'reason', { max: 300 });
    const saved = await transaction(async (session) => {
      const saved = await handIn(partner._id, ids, counted, reason, req.admin.email, session);
      await recordOperation(req.admin, 'rider-cash-hand-in', { kind: 'partner', id: String(partner._id), label: partner.fullName },
        `${cedis(saved.counted)} of ${cedis(saved.expected)}`, session, saved.reason);
      // The rider sees what was counted, so a wrong count is noticed while everyone still remembers it.
      await createNotification({
        audience: 'individual', recipient: String(partner._id), recipientAccount: 'partner', type: 'payment', title: 'Cash handed in',
        message: `GreenFarm counted ${cedis(saved.counted)} from you for ${saved.orders.length} ${saved.orders.length === 1 ? 'order' : 'orders'}${saved.difference ? `, expected ${cedis(saved.expected)}` : ''}.`,
        link: '/delivery-partner/dashboard',
      }, session);
      return saved;
    });
    res.status(201).json({ message: `${cedis(saved.counted)} received from ${partner.fullName}`, handIn: saved });
  },
  /** GET ?page: every hand-in, newest first. */
  handIns: async (req: Request, res: Response) => {
    const page = pageOf(req);
    const [rows, total] = await Promise.all([
      RiderHandIn.find().sort({ createdAt: -1, _id: -1 }).skip((page - 1) * PAGE).limit(PAGE).populate('partner', RIDER).lean(),
      RiderHandIn.estimatedDocumentCount(),
    ]);
    res.json({ handIns: rows, pagination: pagination(page, total) });
  },
  /** GET ?state=open|settled&page: cash missing from hand-ins, newest first. */
  shortages: async (req: Request, res: Response) => {
    const state = req.query.state ?? 'open';
    if (state !== 'open' && state !== 'settled') throw new HttpError(400, 'Choose missing or settled');
    const page = pageOf(req), filter = { left: state === 'open' ? { $gt: 0 } : 0 };
    const [shortages, total] = await Promise.all([
      RiderShortage.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * PAGE).limit(PAGE).populate('partner', RIDER).lean(), RiderShortage.countDocuments(filter),
    ]);
    res.json({ shortages, pagination: pagination(page, total) });
  },
  /**
   * POST: the rider repaid missing cash, or GreenFarm lets it go. Body: { kind: "repaid" | "let-go", amount, left, note }.
   * left: what was missing on screen. Letting money go needs a note. Nobody settles their own shortage.
   */
  settleShortage: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const kind = req.body.kind as 'repaid' | 'let-go';
    if (kind !== 'repaid' && kind !== 'let-go') throw new HttpError(400, 'Choose whether the rider repaid it or GreenFarm lets it go');
    const paid = amount(req.body.amount, 1_000_000, 'the amount');
    const note = validate.text(req.body, 'note', { required: kind === 'let-go', max: 300 });
    const { left } = req.body;
    if (typeof left !== 'number') throw new HttpError(400, 'Reload the page and try again');
    const id = validate.id(req.params.id, 'Shortage');
    const saved = await transaction(async (session) => {
      const saved = await settleShortage(id, kind, paid, left, note, req.admin.email, session);
      const partner = await DeliveryPartner.findById(saved.partner).select('fullName email').session(session).lean();
      if (partner?.email === req.admin.email.toLowerCase()) throw new HttpError(403, 'Someone else has to settle your own shortage');
      await recordOperation(req.admin, 'rider-shortage-settled', { kind: 'partner', id: String(saved.partner), label: partner?.fullName }, `${cedis(paid)} ${kind === 'repaid' ? 'repaid' : 'let go'}, ${cedis(saved.left)} left`, session, note);
      await createNotification({
        audience: 'individual', recipient: String(saved.partner), recipientAccount: 'partner', type: 'payment', title: kind === 'repaid' ? 'Missing cash repaid' : 'Missing cash let go',
        message: `GreenFarm recorded ${cedis(paid)} as ${kind === 'repaid' ? 'repaid by you' : 'no longer owed'}. ${saved.left ? `${cedis(saved.left)} is still missing.` : 'Nothing is missing from this hand-in now.'}`, link: '/delivery-partner/dashboard',
      }, session);
      return saved;
    }).catch((error: unknown) => {
      if (error instanceof mongoose.Error.VersionError) throw new HttpError(409, 'Someone else changed this shortage just now. Reload the page and try again.');
      throw error;
    });
    res.json({ message: saved.left ? `Saved. ${cedis(saved.left)} is still missing.` : 'Saved. This shortage is settled.', left: saved.left });
  },
  /** GET ?state&page: mobile money payments in one state (default: waiting for a check), oldest first while they wait. */
  mobileMoney: async (req: Request, res: Response) => {
    const state = (req.query.state ?? 'pending') as MomoCheck;
    if (!MOMO_CHECKS.includes(state)) throw new HttpError(400, 'Choose a valid payment state');
    const page = pageOf(req);
    const filter = { 'payment.method': 'mobile-money', 'payment.check.state': state } as const;
    const [rows, total] = await Promise.all([
      Order.find(filter).sort({ 'payment.at': state === 'pending' ? 1 : -1 }).skip((page - 1) * PAGE).limit(PAGE)
        .select('number customer.name payment').populate('payment.partner', RIDER).lean(),
      Order.countDocuments(filter),
    ]);
    res.json({
      payments: rows.map(({ _id, number, customer, payment }) => ({
        _id, number, customer: customer?.name ?? '', amount: payment!.amount, reference: payment!.reference, at: payment!.at, rider: payment!.partner, check: payment!.check,
      })),
      pagination: pagination(page, total),
    });
  },
  /**
   * PATCH: what the office found for one mobile money payment. Body: { result, note }.
   * confirmed: the money arrived. problem: it can't be found (note required). cash: the rider took cash instead, so the
   * amount moves to the cash they hold (note required) and the transaction ID is free again.
   */
  checkMobileMoney: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const result = req.body.result as 'confirmed' | 'problem' | 'cash';
    if (!['confirmed', 'problem', 'cash'].includes(result)) throw new HttpError(400, 'Choose what you found');
    const note = validate.text(req.body, 'note', { required: result !== 'confirmed', max: 300 });
    const id = validate.id(req.params.id, 'Order ID');
    const number = await transaction(async (session) => {
      const order = await Order.findById(id).session(session);
      if (!order) throw new HttpError(404, 'Order not found');
      const payment = order.payment;
      if (payment?.method !== 'mobile-money') throw new HttpError(409, "This order isn't recorded as paid by mobile money");
      // Paystack confirmed it and holds the money: there is nothing to find on the statement, and it never becomes cash.
      if (payment.provider === 'paystack') throw new HttpError(409, 'Paystack confirmed this payment, so it is not checked here');
      // Pressed twice: nothing to change.
      if (payment.check?.state === result && payment.check.note === note) return order.number;
      const toCash = result === 'cash';
      const before = payment.check?.state;
      order.set('payment.check', { state: toCash ? 'problem' : result, note: toCash ? `${note} (was ${payment.reference})` : note, by: req.admin.email, at: new Date() });
      if (toCash) {
        order.set('payment.method', 'cash');
        order.set('payment.reference', undefined);
        await createNotification({
          audience: 'individual', recipient: String(payment.partner), recipientAccount: 'partner', type: 'payment', title: 'Cash to hand in',
          message: `Order #${order.number} (${cedis(payment.amount)}) is now recorded as cash you hold. Contact GreenFarm if that's wrong.`, link: '/delivery-partner/dashboard',
        }, session);
      }
      await order.save({ session });
      // The customer hears only what changes for them: confirmed (with the receipt), cash after all, or checked again.
      if (toCash) await notifyPayment(order, session, 'cash');
      else if (result === 'confirmed' && before !== 'confirmed') await notifyPayment(order, session, 'confirmed');
      else if (result === 'problem' && before === 'confirmed') await notifyPayment(order, session, 'reopened');
      await recordOperation(req.admin, 'mobile-money-checked', { kind: 'order', id, label: `#${order.number}` },
        { confirmed: 'money received', problem: 'money not found', cash: 'recorded as cash' }[result], session, note);
      return order.number;
    });
    res.json({ message: { confirmed: `Payment for #${number} confirmed. The customer has the receipt.`, problem: `Payment for #${number} marked as not found`, cash: `#${number} is now cash the rider holds` }[result] });
  },
  /**
   * PUT: the cash limit and GreenFarm's mobile money account. Body: { cashLimit, momoNetwork, momoNumber, momoName, version }.
   * `version` is the one the page was given (null: never saved); another one means someone saved in between, and is refused.
   * An empty number switches mobile money off; with a number, the network and the account name are required.
   */
  saveSettings: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const momoNumber = validate.phone(req.body, false, 'momoNumber');
    const momoName = momoNumber ? validate.text(req.body, 'momoName', { max: 80 }) : '';
    const momoNetwork = (momoNumber ? validate.text(req.body, 'momoNetwork', { max: 20 }) : '') as MomoNetwork | '';
    if (momoNumber && !Object.hasOwn(MOMO_NETWORKS, momoNetwork)) throw new HttpError(400, 'Choose the mobile money network');
    if (momoNumber && !momoName) throw new HttpError(400, 'Enter the name customers see when they pay this number');
    const values = { cashLimit: amount(req.body.cashLimit, MAX_CASH_LIMIT, 'a cash limit'), momoNetwork, momoNumber, momoName };
    const saved = await RiderPaymentSettings.findById('rider-payments');
    if (req.body.version !== (saved?.__v ?? null)) throw changedMeanwhile();
    const current = await shownSettings();
    if ((Object.keys(values) as (keyof typeof values)[]).every((key) => current[key] === values[key])) return void res.json({ message: 'Nothing changed', settings: current });
    const by = req.admin.email;
    const settings = saved ?? new RiderPaymentSettings({ _id: 'rider-payments', ...values, updatedBy: by });
    settings.set({ ...values, updatedBy: by });
    settings.history.push({ ...values, by, at: new Date() });
    if (settings.history.length > HISTORY_KEPT) settings.history.splice(0, settings.history.length - HISTORY_KEPT);
    // The version check (or the _id, the first time) refuses a save over someone else's, so no change is lost.
    await settings.save().catch((error: unknown) => {
      if (error instanceof mongoose.Error.VersionError || (error as { code?: number }).code === 11000) throw changedMeanwhile();
      throw error;
    });
    await recordOperation(req.admin, 'rider-payment-settings-saved', { kind: 'rider-payments', id: 'rider-payments',
      label: `Cash limit ${cedis(values.cashLimit)}, ${momoNumber ? `mobile money ${momoNumber} (${momoName})` : 'no mobile money'}` });
    res.json({ message: 'Payment settings saved', settings: await shownSettings() });
  },
  /**
   * POST /orders/:id/complete: staff finish a delivery the rider can't, because the customer can't give the code (lost
   * phone, page won't open). Body: { reason, itemsChecked: true, payment: { method, reference } }. Staff phone the
   * customer first. Only while a rider is out with the order. Cash counts as held by that rider. Sent again: returns the
   * order unchanged.
   * An order in a trip (services/trips.ts) is finished with every other part, like at the door: the customer has all
   * the items and paid once. Refused while a part isn't out with the same rider. Without `payment` it can only finish
   * what Paystack already paid.
   */
  complete: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const paid = req.body.payment === undefined && req.body.itemsChecked === true ? null : await readDoorPayment(req.body);
    const reason = validate.text(req.body, 'reason', { required: true, max: 300 });
    const id = validate.id(req.params.id, 'Order ID');
    const order = await transaction(async (session) => {
      const order = await Order.findById(id).session(session);
      if (!order) throw new HttpError(404, 'Order not found');
      if (order.status === 'Delivered' && order.payment?.withoutCode) return order;
      const assignment = order.status === 'Out for Delivery' && order.assignment
        ? await DeliveryAssignment.findOne({ _id: order.assignment, order: order._id, active: true }).session(session) : null;
      if (!assignment) throw new HttpError(409, 'Only an order a rider is out delivering can be completed here');
      const partner = new Types.ObjectId(String(assignment.deliveryPartner));
      if (await DeliveryPartner.exists({ _id: partner, email: req.admin.email.toLowerCase() }).session(session))
        throw new HttpError(403, 'Someone else has to complete your own delivery');
      const { parts, missing } = await riderTrip(order, assignment, session);
      const behind = missing[0] ?? parts.find((part) => part.order.status !== 'Out for Delivery')?.order;
      if (behind) throw new HttpError(409, `${behind.vendorSnapshot?.name ?? "GreenFarm"}'s part of this order (#${behind.number}) isn't out with the rider yet. Finish every part together.`);

      // The money: what Paystack already has is only marked; the rest is one payment, each part its own amount.
      const withoutCode = { reason, by: req.admin.email };
      const due = parts.map((part) => part.order).filter((part) => part.payment?.provider !== 'paystack');
      if (due.length && !paid) throw new HttpError(400, 'Choose how the customer paid: cash or mobile money');
      if (due.length && await momoPending(order._id, session, order.trip)) throw momoPendingError();
      for (const [index, part] of due.entries())
        await recordPayment(part, paid!.reference ? { ...paid!, reference: paymentReference(paid!.reference, index) } : paid!, partner, session, withoutCode);

      // Every part is delivered. The first one tells the customer; the others only their seller (and email a receipt).
      for (const [index, part] of parts.entries()) {
        if (!due.includes(part.order)) part.order.set({ 'payment.itemsChecked': true, 'payment.withoutCode': withoutCode });
        record(part.assignment, 'Delivered', 'management', 'Completed by GreenFarm after phoning the customer');
        part.order.deliveryStatus = 'Delivered';
        setStatus(part.order, 'Delivered', 'Delivered. GreenFarm confirmed it with the customer by phone.', 'admin');
        await part.assignment.save({ session });
        await part.order.save({ session });
        await auditPlatformOrder(part.order, req.admin, 'platform-delivery-completed', session, 'Delivered', reason);
        await notifyOrder(part.order, 'Delivered', session, !index, {}, index ? { customer: false, customerEmail: true } : {});
      }
      const amount = roundMoney((due.length ? due : [order]).reduce((sum, part) => sum + Math.round(part.total * 100), 0) / 100);
      if (due[0]) await notifyPayment(due[0], session, 'recorded', due.length > 1 ? { amount, number: tripNumber(order.parentOrderId) } : undefined);
      await createNotification({
        audience: 'individual', recipient: String(partner), recipientAccount: 'partner', type: 'order', title: 'Delivery completed',
        message: `GreenFarm completed ${parts.length > 1 ? 'orders' : 'order'} ${parts.map((part) => `#${part.order.number}`).join(', ')} for you (${cedis(amount)}, ${!due.length ? 'paid by mobile money through Paystack' : paid!.method === 'cash' ? 'cash you now hold' : 'mobile money'}).`, link: '/delivery-partner/history',
      }, session);
      return order;
    }).catch(rethrowUsedReference);
    res.json({ message: `Order #${order.number} marked as delivered and paid`, order: forStaff(await adminOrderView(order), req.admin) });
  },
};
