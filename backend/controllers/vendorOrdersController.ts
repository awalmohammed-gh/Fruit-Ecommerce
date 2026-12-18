/** Seller-owned fulfilment and analytics. Dispatch, delivery proof and customer records stay with platform workflows. */
import type { Request, Response } from 'express';
import { authorizedVendor } from '../middleware/vendorAuth.js';
import { bodyObject, id } from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import Order, { type OrderStatus } from '../models/Order.js';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import { lockApprovedVendor } from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import { notifyOrder } from '../services/notifications.js';
import { restoreStock, setStatus, transaction } from '../services/orders.js';
import { roundMoney } from '../config/pricing.js';

const transitions: Partial<Record<OrderStatus, readonly OrderStatus[]>> = {
  'Order Placed': ['Confirmed', 'Cancelled'],
  Confirmed: ['Packed', 'Cancelled'],
  Packed: ['Cancelled'],
};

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
      if (!transitions[found.status]?.includes(status) ||
        await DeliveryAssignment.exists({ order: found._id, active: true }).session(session))
        throw new HttpError(409, 'This order can no longer be changed from the seller workspace');
      const note = status === 'Cancelled' ? 'Cancelled by vendor' : `Order ${status.toLowerCase()} by vendor`;
      setStatus(found, status, note);
      if (status === 'Cancelled') found.cancelReason = note;
      found.$where = data.where({});
      await found.save({ session });
      if (status === 'Cancelled') await restoreStock(found, session);
      await VendorActivity.create([data.insert({ actor: String(req.user._id), action: 'order-updated', targetOrderId: found._id })], { session });
      await notifyOrder(found, status, session);
      return found;
    });
    res.json({ order: { _id: order._id, number: order.number, status: order.status } });
  },

  /** Puts the vendor predicate before aggregation. Results contain no buyer or unrelated business data. */
  analytics: async (req: Request, res: Response) => {
    const { data } = authorizedVendor(req);
    const [totals] = await Order.aggregate<{ orders: number; delivered: number; cancelled: number; paidProductSubtotal: number }>([
      { $match: data.where({}) },
      { $group: {
        _id: null, orders: { $sum: 1 },
        delivered: { $sum: { $cond: [{ $eq: ['$status', 'Delivered'] }, 1, 0] } },
        cancelled: { $sum: { $cond: [{ $eq: ['$status', 'Cancelled'] }, 1, 0] } },
        paidProductSubtotal: { $sum: { $cond: [{ $and: ['$isPaid', { $eq: ['$status', 'Delivered'] }] }, '$subtotal', 0] } },
      } },
    ]);
    res.json({ orders: totals?.orders ?? 0, delivered: totals?.delivered ?? 0,
      cancelled: totals?.cancelled ?? 0, paidProductSubtotal: roundMoney(totals?.paidProductSubtotal ?? 0) });
  },
};
