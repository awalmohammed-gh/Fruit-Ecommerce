/**
 * Platform order management for the admin dashboard: order lists and detail, status changes, the
 * "no rider available" notice, handing an order to the customer's own rider (pickup-code check) and
 * the revenue summaries. Module: orders (platform side).
 * Reached through routes/adminRoutes.ts after adminAuth and a platform permission check
 * (orders:read/write, delivery:write or reports:read), so delegated admins only reach what they were granted.
 * Cross-vendor access is recorded: a list page that includes an independent seller's orders writes a
 * 'platform-records-read' security log entry, and opening, changing or handing over one such order adds an
 * event to that vendor's activity log (auditPlatformOrder), inside the same transaction for writes.
 * Stock, status history and customer notices go through services/orders.ts and services/notifications.ts.
 *
 * Phase 12: staff status changes follow ORDER_TRANSITIONS (models/Order.ts) for the 'admin' actor: forward one step at
 * a time (Order Placed → Confirmed → Packed), or cancel before delivery; never backwards. The order detail lists the
 * statuses staff may choose next (statusOptions), so the screen offers only those. A repeated change or hand-over
 * returns the order unchanged.
 *
 * Phase 14: the list takes an optional ?vendor filter (one seller's orders, for the admin's seller page). The value is
 * validated as an ObjectId and only narrows the list; GreenFarm's reserved ID also matches its older orders without an
 * owner. Filtering by an independent seller records "platform-vendor-orders-viewed" in that seller's activity log.
 *
 * Phase 16 (query performance): the list's tab counts also give its total (no separate count), and with no filter
 * or only a seller filter they are counted from an index. The summary and the revenue chart add up orders inside
 * MongoDB from the { status, createdAt, vendorId, total } index alone (no order is loaded into the server and no
 * order document is read). See backend/DATABASE_INDEXES.md.
 *
 * The Orders page: the filters and the figures above the list are in services/orderList.ts, and changing several orders
 * at once (changeStatuses) runs the same changeStatus as one order, so no rule, notice or audit record is skipped.
 * Placing an order for a customer is in controllers/adminNewOrderController.ts.
 */
import { timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import Order, { BEFORE_RIDER, FINAL_STATUSES, NOT_SALES, ORDER_STATUSES, READY_FOR_COLLECTION, STAGES, canTransition, type OrderDocument, type OrderStatus } from "../models/Order.js";
import DeliveryAssignment from "../models/DeliveryAssignment.js";
import * as validate from "../middleware/validate.js";
import { HttpError } from "../middleware/errors.js";
import { roundMoney } from "../config/pricing.js";
import { present, restoreStock, setStatus, transaction, withPartner } from "../services/orders.js";
import { pickupFor, pickupPoints } from "../services/delivery.js";
import { riderPayments } from "../services/riderPayments.js";
import { forStaff } from "../services/staffOrders.js";
import { tripSummaries } from "../services/trips.js";
import { closeForCancelledOrder } from "../services/delivery.js";
import { createNotification, notifyOrder } from "../services/notifications.js";
import { LIST_STAGES, orderFilter, ordersOverview } from "../services/orderList.js";
import { fieldName } from "../middleware/fieldName.js";
import { failureLock } from "../middleware/rateLimit.js";
import { securityLog } from "../services/securityLog.js";
import VendorActivity, { auditPlatformOrder } from "../models/VendorActivity.js";
import { GREENFARM_VENDOR_ID } from "../config/vendorOwnership.js";
import type { AdminProfile } from "../middleware/auth.js";
import Vendor from "../models/Vendor.js";
import { Types } from "mongoose";

const PAGE_SIZE = 15;
/** The most orders one request may change; the page sends a longer selection in several. */
const MOST_AT_ONCE = 20;
// Cancelled orders never count as revenue, and neither do pre-orders whose goods haven't come.
const counted = { status: { $nin: NOT_SALES } };
// Every order has a status from ORDER_STATUSES (required, validated). Naming them all selects every order and lets
// MongoDB answer from an index that starts with status instead of reading the collection.
const everyStatus = { status: { $in: [...ORDER_STATUSES] } };

/**
 * Orders per status for a list filter (the Orders page tabs). With no filter, or only a seller filter, the count
 * comes from the status or seller-and-status index without reading orders; a text search or payment filter has to
 * read each order. Reads Order (status only).
 */
function statusCountsFor(base: Record<string, unknown>) {
  const indexed = Object.keys(base).every((key) => key === "vendorId");
  return Order.aggregate<{ _id: OrderStatus; count: number }>([
    { $match: indexed ? { ...base, ...everyStatus } : base },
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);
}
// Assigned, Out for Delivery and Delivered come from the delivery partner's progress, never from a dropdown.
const MANAGEMENT_STATUSES: OrderStatus[] = ["Order Placed", "Confirmed", "Packed", "Cancelled"];
/** The statuses staff may pick for an order now: its current status, then each allowed next step (ORDER_TRANSITIONS). */
export const statusOptions = (status: OrderStatus) =>
  [status, ...MANAGEMENT_STATUSES.filter(next => next !== status && canTransition(status, next, "admin"))];

// Wrong pickup codes per order before handing it over is paused: whoever is at the counter can't guess the six digits.
const wrongPickupCodes = failureLock("pickup-code", 5, (minutes) => `Too many wrong codes for this order. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}, or call the customer.`);

const param = (req: Request, key: string) => (typeof req.query[key] === "string" ? (req.query[key] as string).trim() : "");
function pageNumber(req: Request, key: string, fallback: number, max = Infinity) {
  const value = Number(param(req, key) || fallback);
  if (!Number.isInteger(value) || value < 1) throw new HttpError(400, `${fieldName(key)} must be a whole number of 1 or more`);
  return Math.min(value, max);
}

// Calendar boundaries in UTC, which is Ghana's local time all year.
const DAY = 86_400_000;
const dayStart = (date: Date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
const weekStart = (date: Date) => new Date(dayStart(date).getTime() - ((date.getUTCDay() + 6) % 7) * DAY);
const monthStart = (date: Date, offset = 0) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1));

async function findOrder(id: unknown) {
  const order = await Order.findById(validate.id(id, "Order ID"));
  if (!order) throw new HttpError(404, "Order not found");
  return order;
}
/**
 * The admin view of an order: current partner plus every delivery attempt, oldest first, and (Phase 11) where a
 * rider collects it when an independent seller sold it (pickupFrom; null for GreenFarm's own orders). While a rider is
 * out with it, also GreenFarm's mobile money account, as the customer sees it: staff may have to record how they paid.
 */
export async function adminOrderView(order: OrderDocument) {
  await order.populate("deliveryPartner", "fullName phone transportType");
  const [assignments, points, payTo, trips] = await Promise.all([
    DeliveryAssignment.find({ order: order._id }).sort({ assignedAt: 1 }).populate("deliveryPartner", "fullName phone").lean(),
    pickupPoints([order]),
    order.status === "Out for Delivery" ? riderPayments().then((settings) => settings.mobileMoney) : null,
    // What the customer owes for every part the rider brings: finishing without the code finishes them all.
    order.status === "Out for Delivery" ? tripSummaries([order]) : null,
  ]);
  const tripSummary = order.trip && trips?.get(String(order.trip));
  return {
    ...present(order, "admin"), assignments: assignments.map(({ __v: _v, ...fields }) => fields), pickupFrom: pickupFor(points, order),
    statusOptions: statusOptions(order.status as OrderStatus), ...(payTo && { payTo }), ...(tripSummary && { tripSummary }),
  };
}
const respond = async (req: Request, res: Response, order: OrderDocument, message: string) => {
  res.json({ message, order: forStaff(await adminOrderView(order), req.admin) });
};

/** The status asked for, when staff may set it by hand. @throws 400 for anything else. */
function managementStatus(value: unknown): OrderStatus {
  const status = value as OrderStatus;
  if (!ORDER_STATUSES.includes(status)) throw new HttpError(400, "Choose a valid order status");
  if (!MANAGEMENT_STATUSES.includes(status)) throw new HttpError(400, `${status} is set by the delivery partner. Assign a partner to the order instead.`);
  return status;
}

/**
 * Moves one order to a status staff may set, in its own transaction: the rules, the stock of a cancelled order, the
 * audit record and the notices. An order that already has the status is returned as it is.
 * `why`: for a cancellation, the reason the customer reads in the notice and the email (cancelAsGreenFarm).
 */
function changeStatus(id: string, status: OrderStatus, admin: AdminProfile, why = "") {
  return transaction(async (session) => {
    const found = await Order.findById(id).session(session);
    if (!found) throw new HttpError(404, "Order not found");
    if (found.status === status) return found;
    if (FINAL_STATUSES.includes(found.status as OrderStatus)) throw new HttpError(409, `This order is already ${found.status.toLowerCase()} and can't change`);
    if (found.status === "Pre-ordered" && status !== "Cancelled")
      throw new HttpError(409, "This pre-order is waiting for goods. It is confirmed when their arrival is recorded on the Pre-orders page.");
    if (!canTransition(found.status, status, "admin"))
      throw new HttpError(409, ORDER_STATUSES.indexOf(status) < ORDER_STATUSES.indexOf(found.status as OrderStatus)
        ? `This order is already ${found.status} and can't go back to ${status}`
        : `Move this order one step at a time: from ${found.status} it can go to ${statusOptions(found.status as OrderStatus).slice(1).join(" or ")}`);
    if (status !== "Cancelled" && (await DeliveryAssignment.exists({ order: found._id, active: true }).session(session)))
      throw new HttpError(409, "A delivery partner has this order. Reassign the delivery or cancel the order instead.");
    if (status === "Cancelled") await closeForCancelledOrder(found, session);
    const cancelNote = why ? `Cancelled by GreenFarm: ${why}` : "Cancelled by GreenFarm";
    setStatus(found, status, status === "Cancelled" ? cancelNote : `Status updated to ${status}`, "admin");
    if (status === "Cancelled") { found.cancelReason = cancelNote; found.cancelCode = "greenfarm"; }
    await found.save({ session });
    if (status === "Cancelled") await restoreStock(found, session);
    await auditPlatformOrder(found, admin, 'platform-order-status', session, status);
    await notifyOrder(found, status, session, false, why ? { note: why } : {});
    return found;
  });
}

/**
 * GreenFarm cancels one order the way staff do on the Orders page, with a reason the customer reads: used for a
 * suspended seller's open orders (controllers/vendorController.ts status). Same rules, stock, rider and audit record.
 * @throws 409 when the order can't be cancelled any more (delivered, or paid and waiting for a refund).
 */
export const cancelAsGreenFarm = (id: string, admin: AdminProfile, why: string) => changeStatus(id, "Cancelled", admin, why);

export const adminOrderController = {
  /** GET /orders/overview: the cards, the "to confirm" strip and the seller filter of the Orders page (services/orderList.ts). */
  overview: async (_req: Request, res: Response) => res.json({ overview: await ordersOverview() }),
  /**
   * GET /orders?stage=&q=&payment=&delivery=&days=&vendor=&page=&limit= : one page of orders, newest first, with how
   * many the same filters find in every tab. Each row says which statuses this person may set next (statusOptions).
   */
  list: async (req: Request, res: Response) => {
    // Phase 14: one seller's orders. Validated here; never trusted as anything but a filter.
    const vendorParam = param(req, "vendor");
    const vendorId = vendorParam ? new Types.ObjectId(validate.id(vendorParam, "Vendor ID")) : null;
    if (vendorId && !vendorId.equals(GREENFARM_VENDOR_ID) && !await Vendor.exists({ _id: vendorId })) throw new HttpError(404, "Vendor not found");
    const stage = param(req, "stage");
    if (stage && !Object.hasOwn(LIST_STAGES, stage)) throw new HttpError(400, "Choose a valid order stage");
    const base = await orderFilter({ q: param(req, "q").slice(0, 100), payment: param(req, "payment"), delivery: param(req, "delivery"), days: param(req, "days"), vendorId });
    const filter = stage ? { ...base, status: { $in: LIST_STAGES[stage]! } } : base;
    const page = pageNumber(req, "page", 1);
    const limit = pageNumber(req, "limit", PAGE_SIZE, 100);
    const [orders, statusCounts] = await Promise.all([
      withPartner(Order.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit)),
      statusCountsFor(base),
    ]);
    // The filter is the tab filter plus the stage's statuses, so its total is those statuses' counts.
    const total = statusCounts.filter((row) => !stage || LIST_STAGES[stage]!.includes(row._id)).reduce((sum, row) => sum + row.count, 0);
    // Tab counts reflect every filter, but not the selected stage.
    const counts = Object.fromEntries(Object.entries(LIST_STAGES).map(([key, statuses]) => [key, statusCounts.filter((row) => statuses.includes(row._id)).reduce((sum, row) => sum + row.count, 0)]));
    if (orders.some(order => order.vendorId && !order.vendorId.equals(GREENFARM_VENDOR_ID)))
      securityLog(req, 'platform-records-read', { account: 'admin', subject: req.admin._id });
    if (vendorId && !vendorId.equals(GREENFARM_VENDOR_ID))
      await VendorActivity.create({ vendorId, actor: req.admin.email, platformActorId: req.admin._id, action: 'platform-vendor-orders-viewed' });
    res.json({
      orders: orders.map((order) => forStaff({ ...present(order, "admin"), statusOptions: statusOptions(order.status as OrderStatus) }, req.admin)),
      counts: { all: statusCounts.reduce((sum, row) => sum + row.count, 0), ...counts },
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  },
  get: async (req: Request, res: Response) => {
    const order = await findOrder(req.params.id);
    await auditPlatformOrder(order, req.admin, 'platform-order-inspected');
    await respond(req, res, order, "Order");
  },
  updateStatus: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const status = managementStatus(req.body.status);
    const order = await changeStatus(validate.id(req.params.id, "Order ID"), status, req.admin);
    await respond(req, res, order, `Order marked ${status}`);
  },
  /**
   * PATCH /orders/status { ids, status }: the same change for several orders, one after another. Each stands on its own:
   * one that can't change (already delivered, a step skipped) is reported and the others still go through.
   * @returns 200 { changed: [ids], refused: [{ id, reason }] }.
   */
  changeStatuses: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const status = managementStatus(req.body.status);
    const { ids: asked } = req.body;
    if (!Array.isArray(asked) || !asked.length || asked.length > MOST_AT_ONCE) throw new HttpError(400, `Choose 1 to ${MOST_AT_ONCE} orders`);
    const ids = [...new Set(asked.map((id) => validate.id(id, "Order ID")))];
    const changed: string[] = [], refused: { id: string; reason: string }[] = [];
    for (const id of ids) {
      try {
        await changeStatus(id, status, req.admin);
        changed.push(id);
      } catch (error) {
        // Only the rules' own answers are passed on; a real fault stops here and is answered like any other.
        if (!(error instanceof HttpError)) throw error;
        refused.push({ id, reason: error.message });
      }
    }
    res.json({ changed, refused });
  },
  /**
   * Tells the customer no GreenFarm rider is free for their order yet, with an optional note (sent again, it
   * replaces the note). Their order page then offers to wait or to send their own rider.
   */
  noRider: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const note = validate.text(req.body, "note", { max: 300 });
    const order = await transaction(async (session) => {
      const found = await Order.findById(validate.id(req.params.id, "Order ID")).session(session);
      if (!found) throw new HttpError(404, "Order not found");
      if (FINAL_STATUSES.includes(found.status as OrderStatus)) throw new HttpError(409, `This order is already ${found.status.toLowerCase()}`);
      if (found.status === "Pre-ordered") throw new HttpError(409, "This pre-order is still waiting for goods, so it doesn't need a rider yet");
      if (found.fulfilment === "pickup") throw new HttpError(409, "The customer's own rider is collecting this order, so it doesn't need a GreenFarm rider");
      if (!BEFORE_RIDER.includes(found.status as OrderStatus) || await DeliveryAssignment.exists({ order: found._id, active: true }).session(session))
        throw new HttpError(409, "A delivery partner already has this order");
      found.riderNotice = { note, at: new Date() };
      await found.save({ session });
      await auditPlatformOrder(found, req.admin, 'platform-order-rider-notice', session);
      await notifyOrder(found, "No Rider", session, false, { note });
      return found;
    });
    await respond(req, res, order, "The customer has been told no rider is free yet");
  },
  /**
   * Hands the order to the customer's own rider. The rider gives the order number and the pickup code from the
   * customer's order page; a matching code completes the order (cash is paid at the counter).
   */
  handOver: async (req: Request, res: Response) => {
    const id = validate.id(req.params.id, "Order ID");
    const code = Buffer.from(typeof req.body?.code === "string" ? req.body.code.replace(/\s/g, "") : "");
    if (!code.length) throw new HttpError(400, "Enter the pickup code the rider gives you");
    await wrongPickupCodes.check(res, id);
    const mismatch = new HttpError(400, "That code doesn't match this order. Ask the rider to check it with the customer.");
    const order = await transaction(async (session) => {
      const found = await Order.findById(id).select("+deliveryOtp").session(session);
      if (!found) throw new HttpError(404, "Order not found");
      if (found.fulfilment !== "pickup" || !found.pickup) throw new HttpError(409, "The customer hasn't chosen to send their own rider for this order");
      // Pressed twice: already handed over, so return it as it is.
      if (found.status === "Delivered") return found;
      if (FINAL_STATUSES.includes(found.status as OrderStatus)) throw new HttpError(409, `This order is already ${found.status.toLowerCase()}`);
      if (!READY_FOR_COLLECTION.includes(found.status as OrderStatus)) throw new HttpError(409, "Confirm the order before handing it over");
      const expected = Buffer.from(found.deliveryOtp);
      if (code.length !== expected.length || !timingSafeEqual(code, expected)) throw mismatch;
      const collector = found.pickup.riderName;
      setStatus(found, "Delivered", `Collected by ${collector}, the customer's rider`, "admin");
      await found.save({ session });
      await auditPlatformOrder(found, req.admin, 'platform-order-handover', session);
      await notifyOrder(found, "Delivered", session, false, { collector });
      await createNotification({
        audience: "individual", recipient: String(found.user), recipientAccount: "customer", type: "payment",
        title: "Payment received", message: `Cash payment for order #${found.number} has been recorded.`,
        link: `/my-orders/${found._id}`,
      }, session);
      return found;
    }).catch(async (error: unknown) => {
      if (error === mismatch) {
        securityLog(req, "pickup-code-failed", { account: "admin" });
        await wrongPickupCodes.fail(id);
      }
      throw error;
    });
    await wrongPickupCodes.clear(id);
    await respond(req, res, order, `Order #${order.number} handed over to ${order.pickup?.riderName ?? "the rider"}`);
  },
  // Headline figures: orders by status, all-time revenue and the current vs previous day, week and month.
  summary: async (_req: Request, res: Response) => {
    const now = new Date();
    const ranges = {
      today: [dayStart(now), new Date(dayStart(now).getTime() + DAY)],
      yesterday: [new Date(dayStart(now).getTime() - DAY), dayStart(now)],
      thisWeek: [weekStart(now), new Date(weekStart(now).getTime() + 7 * DAY)],
      lastWeek: [new Date(weekStart(now).getTime() - 7 * DAY), weekStart(now)],
      thisMonth: [monthStart(now), monthStart(now, 1)],
      lastMonth: [monthStart(now, -1), monthStart(now)],
    } as const;
    // Phase 16: two index-only passes instead of one pass over every order document. Orders and revenue per status
    // (all time), then one sum per period over the dates the periods cover.
    const periods = Object.entries(ranges);
    const starts = periods.flatMap(([, range]) => range);
    const inRange = (start: Date, end: Date) => ({ $and: [{ $gte: ["$createdAt", start] }, { $lt: ["$createdAt", end] }] });
    const [statusRows, [sums]] = await Promise.all([
      Order.aggregate<{ _id: OrderStatus; count: number; revenue: number }>([
        { $match: everyStatus },
        { $group: { _id: "$status", count: { $sum: 1 }, revenue: { $sum: "$total" } } },
      ]),
      Order.aggregate<Record<string, number>>([
        { $match: { ...counted, createdAt: { $gte: new Date(Math.min(...starts.map(Number))), $lt: new Date(Math.max(...starts.map(Number))) } } },
        { $group: { _id: null, ...Object.fromEntries(periods.flatMap(([name, [start, end]]) => [
          [`${name}Revenue`, { $sum: { $cond: [inRange(start, end), "$total", 0] } }],
          [`${name}Orders`, { $sum: { $cond: [inRange(start, end), 1, 0] } }],
        ])) } },
      ]),
    ]);
    const byStatus = Object.fromEntries(ORDER_STATUSES.map((status) => [status, 0])) as Record<OrderStatus, number>;
    for (const row of statusRows) byStatus[row._id] = row.count;
    const kept = statusRows.filter((row) => !NOT_SALES.includes(row._id));
    const allTime = { revenue: roundMoney(kept.reduce((sum, row) => sum + row.revenue, 0)), orders: kept.reduce((sum, row) => sum + row.count, 0) };
    const figure = (name: string) => ({ revenue: roundMoney(sums?.[`${name}Revenue`] ?? 0), orders: sums?.[`${name}Orders`] ?? 0 });
    res.json({
      summary: {
        orders: Object.values(byStatus).reduce((sum, count) => sum + count, 0),
        byStatus,
        stages: Object.fromEntries(Object.entries(STAGES).map(([stage, statuses]) => [stage, statuses.reduce((sum, status) => sum + byStatus[status], 0)])),
        allTime,
        periods: Object.fromEntries(Object.keys(ranges).map((name) => [name, figure(name)])),
      },
    });
  },
  // Revenue per day (last 14), week (last 12) or month (last 12), oldest first.
  revenue: async (req: Request, res: Response) => {
    const granularity = param(req, "granularity") || "daily";
    const now = new Date();
    let starts: Date[];
    if (granularity === "daily") starts = Array.from({ length: 15 }, (_, index) => new Date(dayStart(now).getTime() + (index - 13) * DAY));
    else if (granularity === "weekly") starts = Array.from({ length: 13 }, (_, index) => new Date(weekStart(now).getTime() + (index - 11) * 7 * DAY));
    else if (granularity === "monthly") starts = Array.from({ length: 13 }, (_, index) => monthStart(now, index - 11));
    else throw new HttpError(400, "Choose daily, weekly or monthly");
    // Phase 16: MongoDB adds up each period ($bucket on createdAt, read from the revenue index) instead of the server
    // loading every order of the last year. Periods with no orders come back as zeros.
    const rows = await Order.aggregate<{ _id: Date; revenue: number; orders: number }>([
      { $match: { ...counted, createdAt: { $gte: starts[0]!, $lt: starts[starts.length - 1]! } } },
      { $bucket: { groupBy: "$createdAt", boundaries: starts, output: { revenue: { $sum: "$total" }, orders: { $sum: 1 } } } },
    ]);
    const byStart = new Map(rows.map((row) => [row._id.getTime(), row]));
    const buckets = starts.slice(0, -1).map((start, index) => {
      const row = byStart.get(start.getTime());
      return { start, end: starts[index + 1]!, revenue: roundMoney(row?.revenue ?? 0), orders: row?.orders ?? 0 };
    });
    res.json({ granularity, buckets });
  },
  // Units and revenue per selling option (two sizes of a product are two rows), with the option's live stock when it
  // still exists. Orders from before options existed count towards the product's first option, which has its ID.
  productRevenue: async (_req: Request, res: Response) => {
    const rows = await Order.aggregate([
      { $match: counted },
      { $unwind: "$items" },
      { $group: { _id: { product: "$items.product", variant: { $ifNull: ["$items.variant", "$items.product"] } }, name: { $last: "$items.name" }, image: { $last: "$items.image" }, unit: { $last: "$items.unit" },
        units: { $sum: "$items.quantity" }, revenue: { $sum: { $multiply: ["$items.price", "$items.quantity"] } } } },
      { $lookup: { from: "products", localField: "_id.product", foreignField: "_id", as: "current", pipeline: [{ $project: { stock: 1, variants: 1 } }] } },
      { $set: { current: { $first: "$current" } } },
      { $project: { _id: 0, product: "$_id.product", variant: "$_id.variant", name: 1, image: 1, unit: 1, units: 1, revenue: { $round: ["$revenue", 2] },
        stock: { $ifNull: [{ $cond: [{ $gt: [{ $size: { $ifNull: ["$current.variants", []] } }, 0] },
          { $first: { $map: { input: { $filter: { input: "$current.variants", as: "option", cond: { $eq: ["$$option._id", "$_id.variant"] } } }, as: "option", in: "$$option.stock" } } },
          "$current.stock"] }, null] } } },
      { $sort: { revenue: -1 } },
    ]);
    res.json({ products: rows });
  },
};
