/**
 * Seller-owned fulfilment, order detail and analytics. Dispatch, delivery proof and customer records stay with
 * platform workflows. Every query is built with the vendor scope from vendorAuth (data.where), so an order ID from the
 * address can only find this business's own order.
 *
 * Customer data (Phase 9, decision 2a): GreenFarm riders deliver, so a seller sees only the customer's first name and
 * delivery area (city and region). Never the full name, phone, email, street address or delivery code.
 * Status-history notes are left out too, because platform staff write free text there. Of the rider they see the first
 * name, and the phone number only while the rider has the order (services/sellerOrder.ts, since 2026-12-24).
 *
 * Phase 12: a seller's status changes are checked against ORDER_TRANSITIONS (models/Order.ts) for the 'seller' actor,
 * a repeated change returns the order unchanged, and a cancel puts stock back exactly once (services/orders.ts).
 * Order details carry paymentStatus (unpaid, paid or void).
 * Pre-orders: the seller can cancel one with a reason the customer reads; only recorded goods confirm it (services/
 * preorderFulfilment.ts). Sales figures leave them out until then (NOT_SALES); `preorders` counts the ones waiting.
 *
 * Phase 16: analytics reads the period through the { vendorId, createdAt } index, in one pass for the series and totals.
 */
import type { Request, Response } from 'express';
import { authorizedVendor } from '../middleware/vendorAuth.js';
import { bodyObject, id } from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import SellerAdjustment from '../models/SellerAdjustment.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import Order, { NOT_SALES, canTransition, paymentStatus } from '../models/Order.js';
import { isPreorderCancelReason, preorderCancelReasons } from '../config/preorderPolicy.js';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import { lockApprovedVendor } from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import { notifyOrder } from '../services/notifications.js';
import { restoreStock, setStatus, transaction } from '../services/orders.js';
import { firstName, payoutOf, riderOf, stockOf } from '../services/sellerOrder.js';
import { roundMoney } from '../config/pricing.js';

// What the seller workspace can do to an order (each still checked against ORDER_TRANSITIONS).
const SELLER_ACTIONS = ['Confirmed', 'Packed', 'Cancelled'] as const;

export const vendorOrders = {
  /** Vendor staff may prepare or cancel only unassigned orders owned by the selected seller. */
  status: async (req: Request, res: Response) => {
    bodyObject(req.body);
    const status = req.body.status;
    if (status !== 'Confirmed' && status !== 'Packed' && status !== 'Cancelled') throw new HttpError(400, 'Choose a valid fulfilment action');
    const { id: vendorId, data } = authorizedVendor(req);
    const orderId = id(req.params.orderId, 'Order ID');
    const order = await transaction(async session => {
      const found = await Order.findOne(data.where({ _id: orderId })).session(session);
      if (!found) throw new HttpError(404, 'Order not found');
      if (found.status === status) return found;
      if (!await lockApprovedVendor(vendorId, session)) throw new HttpError(403, 'This vendor cannot update orders');
      const waiting = found.status === 'Pre-ordered';
      if (waiting && status !== 'Cancelled') throw new HttpError(409, 'This pre-order is confirmed when you record the goods on the Pre-orders page');
      const { reason }: { reason?: unknown } = req.body;
      const why = waiting && isPreorderCancelReason(reason) ? preorderCancelReasons[reason] : null;
      if (waiting && !why) throw new HttpError(400, "Choose why you can't supply this pre-order");
      if (!canTransition(found.status, status, 'seller') ||
        await DeliveryAssignment.exists({ order: found._id, active: true }).session(session))
        throw new HttpError(409, 'This order can no longer be changed from the seller workspace');
      const note = status === 'Cancelled' ? 'Cancelled by vendor' : `Order ${status.toLowerCase()} by vendor`;
      setStatus(found, status, note, 'seller');
      if (status === 'Cancelled') {
        found.cancelCode = 'seller';
        // Customers read the reason for a pre-order; other orders keep the sentence older records have.
        found.cancelReason = why ?? note;
      }
      found.$where = data.where({});
      await found.save({ session });
      if (status === 'Cancelled') await restoreStock(found, session);
      await VendorActivity.create([data.insert({ actor: String(req.user._id), action: 'order-updated', targetOrderId: found._id })], { session });
      // The seller made this change, so only the customer is told; the seller's team sees it on the order.
      await notifyOrder(found, status, session, false, {}, { seller: false });
      return found;
    });
    res.json({ order: { _id: order._id, number: order.number, status: order.status } });
  },

  /**
   * GET /api/vendors/:slug/history/:orderId (orders:read; also for a suspended business, like the history list).
   * @returns { order } with items, totals, the status timeline (status and time only), delivery stage, the
   *   customer's first name and delivery area, the rider (riderOf), and canUpdate (no active rider assignment and a
   *   status the seller may still change). Members who may see earnings also get the seller's part and where that money
   *   is (payoutOf); members who may see products get what is left of each item (stockOf).
   *   Errors: 400 malformed ID, 404 not this business's order. Writes nothing.
   */
  detail: async (req: Request, res: Response) => {
    const { id: vendorId, data, permissions, lowStockThreshold } = authorizedVendor(req);
    const orderId = id(req.params.orderId, 'Order ID');
    const order = await Order.findOne(data.where({ _id: orderId }))
      .select('number items status statusHistory fulfilment deliveryStatus subtotal commission refunded isPaid cancelReason createdAt preorder customer.name shippingAddress.city shippingAddress.region')
      .lean();
    if (!order) throw new HttpError(404, 'Order not found');
    const area = [order.shippingAddress?.city, order.shippingAddress?.region].filter(Boolean).join(', ');
    // What the business gets for this order. Only for members who may see earnings, and not for orders from before percentages.
    const seesMoney = permissions.includes('earnings:read') && !vendorId.equals(GREENFARM_VENDOR_ID) && typeof order.commission === 'number';
    const [rider, corrections, payout, stock] = await Promise.all([
      riderOf(order._id, permissions.includes('orders:write')),
      seesMoney && order.refunded ? SellerAdjustment.find({ vendorId, order: order._id }).select('amount').lean() : [],
      seesMoney ? payoutOf(vendorId, order._id) : null,
      permissions.includes('catalog:read') ? stockOf(data, order.items, lowStockThreshold) : null,
    ]);
    const riderAssigned = !!rider?.active;
    res.json({ order: {
      _id: order._id, number: order.number, status: order.status, subtotal: order.subtotal,
      items: order.items.map(({ commissionRate, commission: _part, commissionRule: _rule, ...item }) => ({
        ...item, ...(seesMoney && { commissionRate }), ...(stock && { stock: stock.get(String(item.variant ?? item.product)) ?? null }),
      })),
      ...(seesMoney && { earnings: { commission: order.commission, refunds: roundMoney(corrections.reduce((sum, entry) => sum + entry.amount, 0)),
        receive: roundMoney(order.subtotal - order.commission! + corrections.reduce((sum, entry) => sum + entry.amount, 0)) }, payout }),
      isPaid: order.isPaid, paymentStatus: paymentStatus(order), fulfilment: order.fulfilment, deliveryStatus: order.deliveryStatus ?? null,
      cancelReason: order.cancelReason || undefined, createdAt: order.createdAt,
      timeline: (order.statusHistory ?? []).map(entry => ({ status: entry.status, at: entry.timestamp })),
      customer: { firstName: firstName(order.customer?.name) },
      deliveryArea: order.fulfilment === 'pickup' ? null : area || null,
      ...(order.preorder && { preorder: {
        agreedFrom: order.preorder.agreedFrom, agreedTo: order.preorder.agreedTo, expectedFrom: order.preorder.expectedFrom, expectedTo: order.preorder.expectedTo,
        readyAt: order.preorder.readyAt, ready: order.preorder.lines.filter(line => line.readyAt).map(line => String(line.variant)),
      } }),
      riderAssigned, rider,
      canUpdate: !riderAssigned && SELLER_ACTIONS.some(next => canTransition(order.status, next, 'seller')),
    } });
  },

  /**
   * GET /api/vendors/:slug/analytics?days=7|30|90 (analytics:read). The vendor predicate is the first $match of
   * every pipeline, so nothing from another business is counted.
   * @returns all-time totals (orders, delivered, cancelled, paidProductSubtotal), and for the period (Phase 9):
   *   orders, grossSales (product value of orders not cancelled: before fees, not a payout), averageOrder,
   *   cancelled, a day-by-day series (days with no orders included as zeros, Ghana time) and the top 5 products
   *   by sales. No buyer data. Errors: 400 for another ?days value. Reads orders only.
   */
  analytics: async (req: Request, res: Response) => {
    const { data } = authorizedVendor(req);
    const days = req.query.days === undefined ? 30 : Number(req.query.days);
    if (![7, 30, 90].includes(days)) throw new HttpError(400, 'Choose 7, 30 or 90 days');
    // Ghana is on UTC all year, so UTC midnight is the start of a local day.
    const today = new Date(); today.setUTCHours(0, 0, 0, 0);
    const since = new Date(today.getTime() - (days - 1) * 86_400_000);
    const inPeriod = data.where({ createdAt: { $gte: since } });
    // Phase 16: one pass gives the day-by-day series and, added up, the period totals (cancelled orders counted
    // apart); the period is read through the { vendorId, createdAt } index.
    const cancelled = { $eq: ['$status', 'Cancelled'] };
    const noSale = { $in: ['$status', NOT_SALES] };
    const [series, top] = await Promise.all([
      Order.aggregate<{ _id: string; orders: number; cancelled: number; sales: number }>([
        { $match: inPeriod },
        { $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } },
          orders: { $sum: { $cond: [noSale, 0, 1] } },
          cancelled: { $sum: { $cond: [cancelled, 1, 0] } },
          sales: { $sum: { $cond: [noSale, 0, '$subtotal'] } },
        } },
      ]),
      Order.aggregate<{ _id: unknown; name: string; quantity: number; sales: number }>([
        { $match: { ...inPeriod, status: { $nin: NOT_SALES } } },
        { $unwind: '$items' },
        { $group: { _id: '$items.product', name: { $last: '$items.name' }, quantity: { $sum: '$items.quantity' }, sales: { $sum: { $multiply: ['$items.price', '$items.quantity'] } } } },
        { $sort: { sales: -1, _id: 1 } },
        { $limit: 5 },
      ]),
    ]);
    const byDay = new Map(series.map(day => [day._id, day]));
    const daily = Array.from({ length: days }, (_, index) => {
      const date = new Date(since.getTime() + index * 86_400_000).toISOString().slice(0, 10);
      const day = byDay.get(date);
      return { date, orders: day?.orders ?? 0, sales: roundMoney(day?.sales ?? 0) };
    });
    const summary = series.reduce((sum, day) => ({ orders: sum.orders + day.orders, cancelled: sum.cancelled + day.cancelled, grossSales: sum.grossSales + day.sales }), { orders: 0, cancelled: 0, grossSales: 0 });
    const [totals] = await Order.aggregate<{ orders: number; preorders: number; delivered: number; cancelled: number; paidProductSubtotal: number }>([
      { $match: data.where({}) },
      { $group: {
        _id: null, orders: { $sum: 1 },
        preorders: { $sum: { $cond: [{ $eq: ['$status', 'Pre-ordered'] }, 1, 0] } },
        delivered: { $sum: { $cond: [{ $eq: ['$status', 'Delivered'] }, 1, 0] } },
        cancelled: { $sum: { $cond: [{ $eq: ['$status', 'Cancelled'] }, 1, 0] } },
        paidProductSubtotal: { $sum: { $cond: [{ $and: ['$isPaid', { $eq: ['$status', 'Delivered'] }] }, '$subtotal', 0] } },
      } },
    ]);
    res.json({ orders: totals?.orders ?? 0, delivered: totals?.delivered ?? 0, preorders: totals?.preorders ?? 0,
      cancelled: totals?.cancelled ?? 0, paidProductSubtotal: roundMoney(totals?.paidProductSubtotal ?? 0),
      period: { days, orders: summary.orders, cancelled: summary.cancelled, grossSales: roundMoney(summary.grossSales),
        averageOrder: summary.orders ? roundMoney(summary.grossSales / summary.orders) : 0 },
      daily,
      topProducts: top.map(product => ({ productId: String(product._id), name: product.name, quantity: product.quantity, sales: roundMoney(product.sales) })),
    });
  },
};
