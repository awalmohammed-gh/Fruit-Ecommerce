/**
 * Customer ordering: pricing, the cart quote, the older place-order endpoint, the customer's own orders, cancelling,
 * and sending their own rider.
 *
 * Module: orders (customer API, /api/orders). Dependencies: services/checkout.ts, services/orders.ts,
 * services/notifications.ts, models/Order.ts, models/CustomerOrder.ts.
 * Vendor checkout: the storefront places orders through /api/checkout/:vendorSlug/orders (controllers/
 * checkoutController.ts), one seller at a time. POST /api/orders stays for storefronts already open in a browser: it
 * now takes one seller's lines only (409 otherwise) and places that seller's order the same way. Receipts written by
 * Phase 11's combined checkout (CustomerOrder) stay readable and cancellable through /api/orders/checkouts/:id.
 *
 * Phase 12: cancelling checks ORDER_TRANSITIONS (models/Order.ts) through setStatus, puts stock back exactly once
 * (restoreStock), and is idempotent: cancelling an order (or receipt) that is already cancelled returns it with 200 and
 * changes nothing. Receipts carry an overall status worked out from their seller orders (services/orders.ts).
 *
 * Security: the customer comes from the session (customerAuth), and every order read or changed here is filtered by
 * that customer. The request body names product IDs and quantities only: prices, totals, stock and each line's seller
 * are read from the database (services/checkout.ts), and any price, total or vendor ID sent is ignored.
 *
 * Phase 16: My Orders comes a page at a time (newest first, "Show older orders" asks for the next page by cursor), with
 * the tab counts and totals worked out by MongoDB, so a long order history is never sent all at once.
 */
import type { Request, Response } from "express";
import { GREENFARM_VENDOR_ID } from "../config/vendorOwnership.js";
import { Types, type ClientSession } from "mongoose";
import Order, { BEFORE_RIDER, NOT_SALES, OTP_VISIBLE_STATUSES, statusesAllowing, type OrderStatus } from "../models/Order.js";
import DeliveryAssignment from "../models/DeliveryAssignment.js";
import CustomerOrder from "../models/CustomerOrder.js";
import * as validate from "../middleware/validate.js";
import { HttpError } from "../middleware/errors.js";
import { pricing } from "../config/pricing.js";
import { orderLimits } from "../config/orderLimits.js";
import { deliveryCharges } from "../services/deliveryFees.js";
import { notifyAdmin, notifyOrder } from "../services/notifications.js";
import { sharedCache } from "../middleware/cache.js";
import { riderPayments } from "../services/riderPayments.js";
import { doorRequestFor, paystackOn } from "../services/paystack.js";
import { presentOneCheckout } from "../services/oneCheckout.js";
import { tripSummaries } from "../services/trips.js";
import { newDeliveryOtp, present, restoreStock, setStatus, transaction, withPartner } from "../services/orders.js";
import { bySeller, checkWaitingLimit, customerAddress, placeSellerOrder, placedWith, presentCheckout, publicQuote, quoteCheckout } from "../services/checkout.js";
import Vendor from "../models/Vendor.js";

// Customers can cancel until the order is packed (ORDER_TRANSITIONS: Pre-ordered, Order Placed and Confirmed).
const CUSTOMER_CANCELLABLE: OrderStatus[] = statusesAllowing("Cancelled", "customer");
// My Orders: the tabs a customer can page through (the same groups as frontend/src/pages/MyOrders.tsx).
const MY_ORDER_TABS: Record<string, OrderStatus[]> = {
  preorders: ["Pre-ordered"],
  processing: ["Order Placed", "Confirmed", "Packed", "Assigned"],
  out: ["Out for Delivery"],
  delivered: ["Delivered"],
  cancelled: ["Cancelled"],
};
const MY_ORDERS_PAGE = 20;
const MY_ORDERS_MAX_PAGE = 50;

/**
 * Reads My Orders' "before" cursor: the creation time (milliseconds) and ID of the last order already shown.
 * @throws 400 for anything else, so a bad link can't turn into an unbounded or odd query.
 */
function ordersBefore(raw: unknown) {
  if (raw === undefined || raw === "") return null;
  const match = typeof raw === "string" ? /^(\d{1,15})_([0-9a-f]{24})$/.exec(raw) : null;
  if (!match) throw new HttpError(400, "That page of orders isn't available. Reload My Orders.");
  return { createdAt: new Date(Number(match[1])), _id: new Types.ObjectId(match[2]) };
}

/**
 * The customer's own order, read inside a transaction, while it can still change how it reaches them: not finished,
 * and no GreenFarm rider has it yet.
 */
async function beforeRider(req: Request, session: ClientSession) {
  const order = await Order.findOne({ _id: validate.id(req.params.id, "Order ID"), user: req.user._id }).session(session);
  if (!order) throw new HttpError(404, "Order not found");
  if (order.status === "Cancelled") throw new HttpError(409, "This order was cancelled");
  if (order.status === "Delivered") throw new HttpError(409, order.fulfilment === "pickup" ? "This order was already collected" : "This order was already delivered");
  if (order.status === "Pre-ordered") throw new HttpError(409, "You can choose this once your pre-order has arrived");
  if (!BEFORE_RIDER.includes(order.status as OrderStatus) || await DeliveryAssignment.exists({ order: order._id, active: true }).session(session))
    throw new HttpError(409, "A GreenFarm rider already has this order, so it can't change now. Contact GreenFarm if you need help.");
  return order;
}
const adminLink = (order: { number?: string | null }) => `/admin/orders?q=${encodeURIComponent(String(order.number))}`;
/** The order as its customer sees it, with the rider's details and the code. */
const ownOrder = (id: unknown, userId: Types.ObjectId) => withPartner(Order.findOne({ _id: id, user: userId }).select("+deliveryOtp"));

/**
 * The answer to a placed order: `order` is the order (the first one of a combined-checkout receipt), and `checkout`
 * the receipt with every seller order when the key belonged to Phase 11's combined checkout; null otherwise.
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
    // Estimates only (the server prices every order), so a minute-old copy after an administrator's change is fine.
    const [charges, { mobileMoney }] = await Promise.all([deliveryCharges(), riderPayments()]);
    sharedCache(res, 60);
    // The charge for each extra seller is shown in the checkout quote (services/oneCheckout.ts), not here.
    const { extraPickupFee: _extra, ...shownCharges } = charges;
    res.json({ pricing: { ...pricing, ...shownCharges, deliveryFee: charges.feeEnabled ? charges.deliveryFee : 0 }, limits: { maxPerProduct: orderLimits.maxPerProduct },
      // Whether riders take mobile money too: a request to the customer's phone (Paystack), or GreenFarm's own number.
      payments: { mobileMoney: !!mobileMoney || paystackOn() } });
  },
  /**
   * Current prices and stock for a cart, before the customer commits: the flat totals the storefront always read,
   * plus `groups`, one per seller with its own items, problems, delivery fee, tax and total (Phase 11). Delivery is
   * the default fee here, since a cart has no address; the seller's checkout quote has the real rate.
   * Public (the cart can show totals before sign-in); rate limited per address.
   */
  quote: async (req: Request, res: Response) => {
    res.json({ quote: publicQuote(await quoteCheckout(validate.cartItems(req.body))) });
  },
  /**
   * The older place-order endpoint, for storefronts already open in a browser. The lines come from the request, but
   * only as product IDs and quantities, and must all be one seller's (decided from the database): several sellers
   * get 409, since each seller is checked out separately now. Then it is the vendor checkout's placeSellerOrder.
   * The same Idempotency-Key again returns the first order (or the combined-checkout receipt it placed).
   */
  create: async (req: Request, res: Response) => {
    const input = validate.newOrder(req.body);
    const checkoutKey = validate.checkoutKey(req.get("Idempotency-Key"));
    const user = req.user;
    // The same checkout sent again (a double click, a retry after a dropped connection) gets the first order back.
    const earlier = await placedWith(user._id, checkoutKey);
    if (earlier) return void res.json(placedAnswer(earlier));
    const placed = await transaction(async (session) => {
      await checkWaitingLimit(user._id, session);
      const { region, shippingAddress } = await customerAddress(user._id, input.addressId, session);
      const { groups, missing } = await bySeller(input.items, session);
      if (missing.length) throw new HttpError(409, "A product in your cart is no longer available. Remove it and try again.");
      if (groups.length !== 1) throw new HttpError(409, "Each seller is checked out separately. Go back to your basket and check out one seller at a time.");
      const vendor = await Vendor.findById(groups[0]!.vendorId).select("name slug logo").session(session).lean();
      if (!vendor) throw new HttpError(409, "A seller in your cart is no longer available");
      const order = await placeSellerOrder({
        user, seller: { _id: vendor._id, name: vendor.name, slug: vendor.slug, logo: vendor.logo ?? "" }, lines: groups[0]!.lines,
        toRegion: region, shippingAddress, deliveryInstructions: input.deliveryInstructions, checkoutKey,
      }, session);
      return { parent: null, orders: [order] };
    }).catch(async (error: unknown) => {
      // Both sends ran at once and the other one won: answer with its order. The losing send may fail on the order's
      // unique key, or earlier, on stock the winner has just taken, so any failure checks for the winner.
      const winner = await placedWith(user._id, checkoutKey);
      if (winner) return winner;
      throw error;
    });
    res.status(201).json(placedAnswer(placed));
  },
  /**
   * One of the customer's receipts, with every seller order in it: from the one checkout for several sellers (since
   * 2026-12-22, services/oneCheckout.ts) or from Phase 11's combined checkout. `checkout` is the receipt asked for;
   * `now` and `preorder` are the in-stock and pre-order receipts of the same checkout (one may be null). Another
   * customer's receipt looks like one that doesn't exist.
   */
  checkout: async (req: Request, res: Response) => {
    const found = await presentOneCheckout(req.user._id, validate.id(req.params.id, "Checkout ID"));
    if (!found) throw new HttpError(404, "Order not found");
    res.json(found);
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
      const children = await Order.find({ parentOrderId: parent._id, user: req.user._id }).sort({ _id: 1 }).session(session);
      const open = children.filter(order => CUSTOMER_CANCELLABLE.includes(order.status as OrderStatus));
      // Sent again after everything was cancelled: nothing to do, and not an error.
      if (!open.length && children.every(order => order.status === "Cancelled")) return 0;
      if (!open.length) throw new HttpError(409, "Every part of this order is already being prepared, delivered or cancelled, so nothing can be cancelled here");
      for (const order of open) {
        setStatus(order, "Cancelled", "Cancelled by customer", "customer");
        order.cancelReason = "Cancelled by customer";
        order.cancelCode = "customer";
        await order.save({ session });
        await restoreStock(order, session);
        await notifyOrder(order, "Cancelled", session, true);
      }
      return open.length;
    });
    const parent = await CustomerOrder.findById(id);
    const orders = await withPartner(Order.find({ parentOrderId: id, user: req.user._id }).sort({ _id: 1 }).select("+deliveryOtp"));
    const message = !cancelled ? "This order is already cancelled" : cancelled === 1 ? "1 order cancelled" : `${cancelled} orders cancelled`;
    res.json({ message, checkout: presentCheckout(parent!, orders) });
  },
  /**
   * GET /api/orders: the signed-in customer's orders, newest first, one page at a time.
   * @param req.query.status optional tab: preorders, processing, out, delivered or cancelled.
   * @param req.query.limit orders per page, 1 to 50 (default 20).
   * @param req.query.before the previous page's `next` cursor, for the next (older) page.
   * @returns { orders, next: cursor for the next page or null, summary (first page only): { orders, byStatus, spent } }.
   *   spent leaves out cancelled orders and pre-orders still waiting. Reads Order through { user, createdAt, _id } (Phase 16), keyset paging so a new
   *   order arriving meanwhile can't repeat or skip one. Errors: 400 unknown tab, bad limit or bad cursor.
   */
  mine: async (req: Request, res: Response) => {
    const mine = { user: req.user._id };
    const tab = typeof req.query.status === "string" ? req.query.status : "";
    if (tab && !Object.hasOwn(MY_ORDER_TABS, tab)) throw new HttpError(400, "Choose a valid order tab");
    const limit = req.query.limit === undefined ? MY_ORDERS_PAGE : Number(req.query.limit);
    if (!Number.isInteger(limit) || limit < 1) throw new HttpError(400, "Limit must be a whole number of 1 or more");
    const size = Math.min(limit, MY_ORDERS_MAX_PAGE);
    const before = ordersBefore(req.query.before);
    const filter = {
      ...mine,
      ...(tab && { status: { $in: MY_ORDER_TABS[tab]! } }),
      ...(before && { $or: [{ createdAt: { $lt: before.createdAt } }, { createdAt: before.createdAt, _id: { $lt: before._id } }] }),
    };
    const [rows, statusRows] = await Promise.all([
      // One extra row says whether an older page exists.
      withPartner(Order.find(filter).sort({ createdAt: -1, _id: -1 }).limit(size + 1).select("+deliveryOtp")),
      before ? null : Order.aggregate<{ _id: OrderStatus; orders: number; total: number }>([
        { $match: mine },
        { $group: { _id: "$status", orders: { $sum: 1 }, total: { $sum: "$total" } } },
      ]),
    ]);
    const page = rows.slice(0, size);
    const last = page.at(-1);
    res.json({
      orders: page.map((order) => present(order, "customer")),
      next: rows.length > size && last ? `${last.createdAt.getTime()}_${last._id}` : null,
      ...(statusRows && { summary: {
        orders: statusRows.reduce((sum, row) => sum + row.orders, 0),
        byStatus: Object.fromEntries(statusRows.map((row) => [row._id, row.orders])),
        spent: Math.round(statusRows.filter((row) => !NOT_SALES.includes(row._id)).reduce((sum, row) => sum + row.total, 0) * 100) / 100,
      } }),
    });
  },
  get: async (req: Request, res: Response) => {
    const id = validate.id(req.params.id, "Order ID");
    const order = await withPartner(Order.findOne({ _id: id, user: req.user._id }).select("+deliveryOtp"));
    if (!order) throw new HttpError(404, "Order not found");
    // GreenFarm's mobile money number, while a rider has the order: customers pay this number, never the rider's own.
    const unpaid = order.fulfilment !== "pickup" && !order.isPaid && OTP_VISIBLE_STATUSES.includes(order.status as OrderStatus);
    // An order in a trip (services/trips.ts): the other sellers' parts travelling with it, and what is due for all.
    const [payTo, door, trips] = await Promise.all([unpaid ? riderPayments().then((settings) => settings.mobileMoney) : null,
      unpaid ? doorRequestFor(order._id, order.trip) : null, tripSummaries([order], req.user._id)]);
    const trip = order.trip ? trips.get(String(order.trip)) ?? null : null;
    // Mobile money at the door (services/paystack.ts): nothing is paid on this page. `online` says the rider can send a
    // request to the customer's phone; `request` is the one waiting for their approval (masked number and network).
    const momo = unpaid && door ? { online: paystackOn(), pending: door.pending,
      request: door.request && { phone: door.request.phone, network: door.request.network, needsCode: door.request.needsCode } } : null;
    res.json({ order: { ...present(order, "customer"), ...(payTo && { payTo }), ...(momo && { momo }), ...(trip && { tripSummary: trip }) } });
  },
  /**
   * POST /api/orders/:id/cancel: the customer cancels their own order while it is Order Placed or Confirmed. In one
   * transaction: the status change (checked against ORDER_TRANSITIONS), stock put back once, and the notices.
   * Idempotent: an order that is already cancelled (by anyone) is returned with 200 and nothing changes.
   * Errors: 404 not this customer's order, 409 already packed, on its way or delivered.
   */
  cancel: async (req: Request, res: Response) => {
    const id = validate.id(req.params.id, "Order ID");
    let already = false;
    const order = await transaction(async (session) => {
      already = false;
      const found = await Order.findOne({ _id: id, user: req.user._id }).session(session);
      if (!found) throw new HttpError(404, "Order not found");
      if (found.status === "Cancelled") { already = true; return found; }
      if (!CUSTOMER_CANCELLABLE.includes(found.status as OrderStatus))
        throw new HttpError(409, "This order is already being prepared or delivered, so it can't be cancelled here");
      setStatus(found, "Cancelled", "Cancelled by customer", "customer");
      found.cancelReason = "Cancelled by customer";
      found.cancelCode = "customer";
      await found.save({ session });
      await restoreStock(found, session);
      await notifyOrder(found, "Cancelled", session, true);
      return found;
    });
    const fresh = already ? await withPartner(Order.findOne({ _id: id, user: req.user._id }).select("+deliveryOtp")) : order;
    res.json({ message: already ? "This order is already cancelled" : "Order cancelled", order: present(fresh ?? order, "customer") });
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
      // Their rider takes this order alone, so it leaves the trip: the GreenFarm rider brings the rest without it. It
      // also gets a code of its own, because the trip's code would let their rider finish that delivery too.
      if (order.trip) { order.set("trip", undefined); order.deliveryOtp = newDeliveryOtp(); }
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
  /**
   * Back to delivery by a GreenFarm rider, before the customer's own rider has collected it. An order that left its trip
   * stays out of it and is delivered on its own: the rest may already be on the way.
   */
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
