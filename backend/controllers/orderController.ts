/**
 * Customer ordering: pricing, quotes, placing a checkout, the customer's own orders, cancelling, and sending their
 * own rider.
 *
 * Module: orders (customer API, /api/orders). Dependencies: services/checkout.ts (Phase 11 multi-seller quotes and
 * checkout), services/orders.ts, services/notifications.ts, models/Order.ts, models/Address.ts, models/Cart.ts.
 * Phase 11: a checkout may hold several sellers' listings (when marketplace checkout is on). It is placed in one
 * transaction as a CustomerOrder receipt with one Order per seller; the response keeps `order` (the first seller
 * order) for storefronts that expect one order, and adds `checkout` with all of them.
 *
 * Security: the customer comes from the session (customerAuth), and every order read or changed here is filtered by
 * that customer. The request body names product IDs and quantities only: prices, totals, stock and each line's seller
 * are read from the database (services/checkout.ts), and any price, total or vendor ID sent is ignored.
 */
import type { Request, Response } from "express";
import { GREENFARM_VENDOR_ID } from "../config/vendorOwnership.js";
import mongoose, { type ClientSession, type Types } from "mongoose";
import Order, { BEFORE_RIDER, type OrderStatus } from "../models/Order.js";
import DeliveryAssignment from "../models/DeliveryAssignment.js";
import Address from "../models/Address.js";
import Cart from "../models/Cart.js";
import CustomerOrder from "../models/CustomerOrder.js";
import * as validate from "../middleware/validate.js";
import { HttpError } from "../middleware/errors.js";
import { pricing } from "../config/pricing.js";
import { orderLimits } from "../config/orderLimits.js";
import { notifyAdmin, notifyCheckout, notifyOrder } from "../services/notifications.js";
import { sharedCache } from "../middleware/cache.js";
import { present, restoreStock, setStatus, transaction, withPartner } from "../services/orders.js";
import { checkoutNumber, checkoutsAwaitingConfirmation, placeCheckout, placedWith, presentCheckout, publicQuote, quoteCheckout } from "../services/checkout.js";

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

/**
 * The answer to a placed checkout: `order` is the first seller order (what storefronts before Phase 11 read), and
 * `checkout` the receipt with every seller order; null for an order placed before Phase 11, which has no receipt.
 */
function placedAnswer(placed: NonNullable<Awaited<ReturnType<typeof placedWith>>>) {
  return {
    message: "Order placed",
    order: present(placed.orders[0]!, "customer"),
    checkout: placed.parent ? presentCheckout(placed.parent, placed.orders) : null,
  };
}

export const orderController = {
  pricing: async (_req: Request, res: Response) => {
    // Fixed in config/pricing.ts; it only changes with a deployment.
    sharedCache(res, 3600);
    res.json({ pricing, limits: { maxPerProduct: orderLimits.maxPerProduct } });
  },
  /**
   * Current prices and stock for a cart, before the customer commits: the flat totals the storefront always read,
   * plus `groups`, one per seller with its own items, problems, delivery fee, tax and total (Phase 11).
   * Public (the cart can show totals before sign-in); rate limited per address.
   */
  quote: async (req: Request, res: Response) => {
    res.json({ quote: publicQuote(await quoteCheckout(validate.cartItems(req.body))) });
  },
  create: async (req: Request, res: Response) => {
    const input = validate.newOrder(req.body);
    const checkoutKey = validate.checkoutKey(req.get("Idempotency-Key"));
    const user = req.user;
    // The same checkout sent again (a double click, a retry after a dropped connection) gets the first order back.
    const earlier = await placedWith(user._id, checkoutKey);
    if (earlier) return void res.json(placedAnswer(earlier));
    /*
     * One transaction for the whole checkout (Phase 11): limits and address, then services/checkout.ts prices every
     * seller's part from the database, reserves stock, and writes the receipt and one order per seller. Any problem
     * rolls all of it back, so nothing is reserved or placed.
     */
    const placed = await transaction(async (session) => {
      const waiting = await checkoutsAwaitingConfirmation(user._id, session);
      if (waiting >= orderLimits.maxAwaitingConfirmation)
        throw new HttpError(409, `You have ${waiting} orders waiting to be confirmed. You can place another once one of them is confirmed.`);
      const address = await Address.findOne({ _id: input.addressId, user: user._id }).session(session);
      if (!address) throw new HttpError(404, "Choose one of your saved delivery addresses");
      const { user: _owner, _id: _addressId, createdAt: _c, updatedAt: _u, __v: _v, ...shippingAddress } = address.toObject();
      const { parent, orders } = await placeCheckout({
        user, lines: input.items, shippingAddress, paymentMethod: input.paymentMethod,
        deliveryInstructions: input.deliveryInstructions, checkoutKey,
      }, session);
      // The purchased lines leave the cart atomically with stock reservation and order creation. Only those: a
      // customer who checks out one seller's items keeps the other sellers' items in the cart.
      const bought = input.items.map((line) => new mongoose.Types.ObjectId(line.productId));
      await Cart.updateOne({ user: user._id }, { $pull: { items: { product: { $in: bought } } }, $inc: { __v: 1 } }, { session });
      await notifyCheckout({ number: checkoutNumber(parent._id), subtotal: parent.subtotal, deliveryFee: parent.deliveryFee, tax: parent.tax, total: parent.total },
        orders, session);
      return { parent, orders };
    }).catch(async (error: unknown) => {
      // Both sends ran at once and the other one won: answer with its checkout. The losing send may fail on the
      // receipt's unique key, or earlier, on stock the winner has just taken, so any failure checks for the winner.
      const earlier = await placedWith(user._id, checkoutKey);
      if (earlier) return earlier;
      throw error;
    });
    res.status(201).json(placedAnswer(placed));
  },
  /**
   * One of the customer's checkouts (Phase 11): the receipt and every seller order in it, for the confirmation
   * and checkout pages. Another customer's checkout looks like one that doesn't exist.
   */
  checkout: async (req: Request, res: Response) => {
    const parent = await CustomerOrder.findOne({ _id: validate.id(req.params.id, "Checkout ID"), user: req.user._id });
    if (!parent) throw new HttpError(404, "Order not found");
    const orders = await withPartner(Order.find({ parentOrderId: parent._id, user: req.user._id }).sort({ _id: 1 }).select("+deliveryOtp"));
    res.json({ checkout: presentCheckout(parent, orders) });
  },
  /**
   * Cancels every seller order in the customer's checkout that can still be cancelled (Order Placed or Confirmed),
   * in one transaction: each puts its stock back and tells its seller, the customer and the admin. Orders already
   * being packed or delivered are left as they are. 409 when none can be cancelled.
   */
  cancelCheckout: async (req: Request, res: Response) => {
    const id = validate.id(req.params.id, "Checkout ID");
    const cancelled = await transaction(async (session) => {
      const parent = await CustomerOrder.findOne({ _id: id, user: req.user._id }).session(session);
      if (!parent) throw new HttpError(404, "Order not found");
      const open = await Order.find({ parentOrderId: parent._id, user: req.user._id, status: { $in: CUSTOMER_CANCELLABLE } }).sort({ _id: 1 }).session(session);
      if (!open.length) throw new HttpError(409, "Every part of this order is already being prepared, delivered or cancelled, so nothing can be cancelled here");
      for (const order of open) {
        setStatus(order, "Cancelled", "Cancelled by customer");
        order.cancelReason = "Cancelled by customer";
        await order.save({ session });
        await restoreStock(order, session);
        await notifyOrder(order, "Cancelled", session, true);
      }
      return open.length;
    });
    const parent = await CustomerOrder.findById(id);
    const orders = await withPartner(Order.find({ parentOrderId: id, user: req.user._id }).sort({ _id: 1 }).select("+deliveryOtp"));
    res.json({ message: cancelled === 1 ? "1 order cancelled" : `${cancelled} orders cancelled`, checkout: presentCheckout(parent!, orders) });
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
      // Phase 11: only GreenFarm's own orders can be collected by the customer's rider, so an independent seller's
      // pickup location is never handed to an unknown rider. GreenFarm riders deliver sellers' orders.
      if (order.vendorId && !order.vendorId.equals(GREENFARM_VENDOR_ID))
        throw new HttpError(409, "Your own rider can collect GreenFarm orders only. A GreenFarm rider will deliver this seller's order.");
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
