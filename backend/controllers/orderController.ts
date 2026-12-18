/** Customer ordering. The existing checkout uses the GreenFarm seller and catalogue. */
import type { Request, Response } from "express";
import { GREENFARM_VENDOR_ID, greenFarmOwnership } from "../config/vendorOwnership.js";
import type { ClientSession, Types } from "mongoose";
import Order, { BEFORE_RIDER, type OrderStatus } from "../models/Order.js";
import DeliveryAssignment from "../models/DeliveryAssignment.js";
import Address from "../models/Address.js";
import Cart from "../models/Cart.js";
import * as validate from "../middleware/validate.js";
import { HttpError } from "../middleware/errors.js";
import { pricing } from "../config/pricing.js";
import { orderLimits } from "../config/orderLimits.js";
import { notifyAdmin, notifyOrder } from "../services/notifications.js";
import { sharedCache } from "../middleware/cache.js";
import { newDeliveryOtp, present, quoteCart, reserveStock, restoreStock, setStatus, transaction, withPartner } from "../services/orders.js";

// Customers can cancel until someone has been sent to pack or deliver the order.
const CUSTOMER_CANCELLABLE: OrderStatus[] = ["Order Placed", "Confirmed"];

/**
 * The customer's own order, read inside a transaction, while it can still change how it reaches them: not finished,
 * and no GreenFarm rider has it yet.
 */
async function beforeRider(req: Request, session: ClientSession) {
  const order = await Order.findOne({ _id: validate.id(req.params.id, "Order ID"), user: req.user._id }).session(session);
  if (!order) throw new HttpError(404, "Order not found");
  if (order.status === "Cancelled") throw new HttpError(409, "This order was cancelled");
  if (order.status === "Delivered") throw new HttpError(409, order.fulfilment === "pickup" ? "This order was already collected" : "This order was already delivered");
  if (!BEFORE_RIDER.includes(order.status as OrderStatus) || await DeliveryAssignment.exists({ order: order._id, active: true }).session(session))
    throw new HttpError(409, "A GreenFarm rider already has this order, so it can't change now. Contact GreenFarm if you need help.");
  return order;
}
const adminLink = (order: { number?: string | null }) => `/admin/orders?q=${encodeURIComponent(String(order.number))}`;
/** The order as its customer sees it, with the rider's details and the code. */
const ownOrder = (id: unknown, userId: Types.ObjectId) => withPartner(Order.findOne({ _id: id, user: userId }).select("+deliveryOtp"));

// The order an earlier send of the same checkout created, if there is one.
const placedWith = (userId: Types.ObjectId, checkoutKey: string | null) =>
  checkoutKey ? withPartner(Order.findOne({ user: userId, checkoutKey, ...greenFarmOwnership }).select("+deliveryOtp")) : null;

export const orderController = {
  pricing: async (_req: Request, res: Response) => {
    // Fixed in config/pricing.ts; it only changes with a deployment.
    sharedCache(res, 3600);
    res.json({ pricing, limits: { maxPerProduct: orderLimits.maxPerProduct } });
  },
  // Current prices and stock for a cart, before the customer commits.
  quote: async (req: Request, res: Response) => {
    res.json({ quote: await quoteCart(GREENFARM_VENDOR_ID, validate.cartItems(req.body)) });
  },
  create: async (req: Request, res: Response) => {
    const input = validate.newOrder(req.body);
    const checkoutKey = validate.checkoutKey(req.get("Idempotency-Key"));
    const user = req.user;
    // The same checkout sent again (a double click, a retry after a dropped connection) gets the first order back.
    const earlier = await placedWith(user._id, checkoutKey);
    if (earlier) return void res.json({ message: "Order placed", order: present(earlier, "customer") });
    const order = await transaction(async (session) => {
      const waiting = await Order.countDocuments({ user: user._id, status: "Order Placed" }).session(session);
      if (waiting >= orderLimits.maxAwaitingConfirmation)
        throw new HttpError(409, `You have ${waiting} orders waiting for GreenFarm to confirm. You can place another once one of them is confirmed.`);
      const address = await Address.findOne({ _id: input.addressId, user: user._id }).session(session);
      if (!address) throw new HttpError(404, "Choose one of your saved delivery addresses");
      const quote = await quoteCart(GREENFARM_VENDOR_ID, input.items, session);
      if (quote.problems.length) {
        const problem = quote.problems[0]!;
        throw new HttpError(409, problem.reason === "unavailable"
          ? "A product in your cart is no longer available. Remove it and try again."
          : `Only ${problem.available} of ${problem.name} left. Update your cart and try again.`);
      }
      await reserveStock(GREENFARM_VENDOR_ID, input.items, session);
      const { user: _owner, _id: _addressId, createdAt: _c, updatedAt: _u, __v: _v, ...shippingAddress } = address.toObject();
      const created = new Order({
        vendorId: GREENFARM_VENDOR_ID,
        user: user._id,
        customer: { name: user.fullName, email: user.email, phone: user.phone },
        items: quote.items.map(({ product, name, image, unit, price, quantity }) => ({ product, name, image, unit, price, quantity })),
        shippingAddress,
        paymentMethod: input.paymentMethod,
        deliveryInstructions: input.deliveryInstructions,
        subtotal: quote.subtotal, deliveryFee: quote.deliveryFee, tax: quote.tax, total: quote.total,
        deliveryOtp: newDeliveryOtp(),
        statusHistory: [{ status: "Order Placed", note: "Order placed", timestamp: new Date() }],
        ...(checkoutKey && { checkoutKey }),
      });
      await created.save({ session });
      // The purchased cart is cleared atomically with stock reservation and order creation.
      await Cart.updateOne({ user: user._id }, { $set: { items: [] }, $inc: { __v: 1 } }, { session });
      await notifyOrder(created, "Order Placed", session, true);
      return created;
    }).catch(async (error: unknown) => {
      // Both sends ran at once and the other one won: answer with its order.
      const duplicate = (error as { code?: number; keyPattern?: Record<string, unknown> }).code === 11000 && await placedWith(user._id, checkoutKey);
      if (duplicate) return duplicate;
      throw error;
    });
    res.status(201).json({ message: "Order placed", order: present(order, "customer") });
  },
  mine: async (req: Request, res: Response) => {
    const orders = await withPartner(Order.find({ user: req.user._id }).sort({ createdAt: -1 }).select("+deliveryOtp"));
    res.json({ orders: orders.map((order) => present(order, "customer")) });
  },
  get: async (req: Request, res: Response) => {
    const id = validate.id(req.params.id, "Order ID");
    const order = await withPartner(Order.findOne({ _id: id, user: req.user._id }).select("+deliveryOtp"));
    if (!order) throw new HttpError(404, "Order not found");
    res.json({ order: present(order, "customer") });
  },
  cancel: async (req: Request, res: Response) => {
    const id = validate.id(req.params.id, "Order ID");
    const order = await transaction(async (session) => {
      const found = await Order.findOne({ _id: id, user: req.user._id }).session(session);
      if (!found) throw new HttpError(404, "Order not found");
      if (!CUSTOMER_CANCELLABLE.includes(found.status as OrderStatus))
        throw new HttpError(409, "This order is already being prepared or delivered, so it can't be cancelled here");
      setStatus(found, "Cancelled", "Cancelled by customer");
      found.cancelReason = "Cancelled by customer";
      await found.save({ session });
      await restoreStock(found, session);
      await notifyOrder(found, "Cancelled", session, true);
      return found;
    });
    res.json({ message: "Order cancelled", order: present(order, "customer") });
  },
  /**
   * The customer sends their own rider to collect the order (or changes who is coming). The rider gives the order
   * number and the pickup code at the store; GreenFarm checks the code when handing the order over.
   */
  choosePickup: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const riderName = validate.text(req.body, "riderName", { required: true, max: 80 });
    const riderPhone = validate.phone(req.body, true, "riderPhone");
    const changed = await transaction(async (session) => {
      const order = await beforeRider(req, session);
      const was = order.fulfilment === "pickup" ? order.pickup : null;
      if (was && was.riderName === riderName && was.riderPhone === riderPhone) return false;
      order.fulfilment = "pickup";
      order.pickup = { riderName, riderPhone, requestedAt: new Date() };
      order.riderNotice = null;
      await order.save({ session });
      await notifyAdmin("order", {
        title: was ? "Customer changed their rider" : "Customer's own rider will collect",
        message: `Order #${order.number}: ${riderName} (${riderPhone}) will collect it for ${order.customer?.name ?? "the customer"}. Check the pickup code before handing it over.`,
        link: adminLink(order),
      }, session);
      return true;
    });
    const order = await ownOrder(req.params.id, req.user._id);
    res.json({ message: changed ? "GreenFarm has been told your rider is coming" : "Nothing changed", order: present(order!, "customer") });
  },
  /** Back to delivery by a GreenFarm rider, before the customer's own rider has collected it. */
  cancelPickup: async (req: Request, res: Response) => {
    const changed = await transaction(async (session) => {
      const order = await beforeRider(req, session);
      if (order.fulfilment !== "pickup") return false;
      const rider = order.pickup?.riderName ?? "The customer's rider";
      order.fulfilment = "delivery";
      order.pickup = null;
      await order.save({ session });
      await notifyAdmin("order", {
        title: "Customer wants delivery again",
        message: `Order #${order.number}: ${rider} is no longer collecting it. Assign a GreenFarm rider to deliver it.`,
        link: adminLink(order),
      }, session);
      return true;
    });
    const order = await ownOrder(req.params.id, req.user._id);
    res.json({ message: changed ? "GreenFarm will deliver your order" : "Nothing changed", order: present(order!, "customer") });
  },
};
