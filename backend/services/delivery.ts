/**
 * Reuses dispatch transitions and projects customer contact only for a partner's current work.
 * Phase 11: an independent seller's order is collected from that seller, so a partner's current delivery (and the
 * admin's order view) carries the seller's private pickup location (pickupPoints). It comes from the seller's
 * registry record, is read only for the orders being shown, and is never sent for finished or reassigned work.
 * Phase 12: the order's status follows the rider's progress through setStatus with the 'rider' actor (and 'admin'
 * when staff assign), so ORDER_TRANSITIONS (models/Order.ts) checks every move; a failed or declined delivery goes
 * back to Packed for staff to assign again.
 * Trips (since 2026-12-22, services/trips.ts): the parts of one checkout collected in the same region go to one rider
 * together. Assigning any part assigns every part still on its way, once every seller has confirmed theirs; the rider
 * is told once, and the customer once (by the trip's lead part). The rider's view of a part carries the whole trip.
 */
import type { ClientSession, Types } from "mongoose";
import Vendor from "../models/Vendor.js";
import { GREENFARM_VENDOR_ID } from "../config/vendorOwnership.js";
import DeliveryAssignment, { OPEN_DELIVERY_STATUSES, type AssignmentDocument, type DeliveryStatus } from "../models/DeliveryAssignment.js";
import DeliveryPartner, { type DeliveryPartnerDocument } from "../models/DeliveryPartner.js";
import Order, { FINAL_STATUSES, READY_FOR_DELIVERY, type OrderDocument, type OrderStatus } from "../models/Order.js";
import { HttpError } from "../middleware/errors.js";
import { paystackOn, type doorRequestFor } from "./paystack.js";
import { setStatus } from "./orders.js";
import { createNotification, notifyOrder } from "./notifications.js";
import { riderAtCashLimit, type MobileMoney } from "./riderPayments.js";
import { openParts, renewCode, type TripSummary } from "./trips.js";

type Actor = "management" | "partner";
// The rider has the goods from here on, and may already know the customer's code.
const CARRYING: DeliveryStatus[] = ["Picked Up", "On The Way"];

// What the customer sees on their order while a partner works through the delivery.
const ORDER_STATUS_FOR: Partial<Record<DeliveryStatus, OrderStatus>> = {
  Assigned: "Assigned", Accepted: "Assigned", "Picked Up": "Out for Delivery", "On The Way": "Out for Delivery", Delivered: "Delivered",
};
// A partner moves a delivery forward one step at a time.
export const NEXT_STEP: Partial<Record<DeliveryStatus, DeliveryStatus>> = { Assigned: "Accepted", Accepted: "Picked Up", "Picked Up": "On The Way" };

export function record(assignment: AssignmentDocument, status: DeliveryStatus, by: Actor, note = "") {
  assignment.status = status;
  assignment.history.push({ status, by, note, at: new Date() });
  if (!OPEN_DELIVERY_STATUSES.includes(status)) {
    assignment.active = false;
    assignment.completedAt = new Date();
  }
}

/**
 * Paid on the order page after the rider checked the customer's code at the door: the delivery finishes by itself, so the
 * rider doesn't tap again. Runs in the payment's transaction (services/paystack.ts). Nothing happens when the code wasn't
 * checked yet, or the rider who checked it no longer has the order.
 * `quiet`: one of a trip's other parts, whose customer is told by the trip's lead (their receipt email still goes).
 * @returns whether the delivery finished.
 */
export async function finishPaidDelivery(order: OrderDocument, session: ClientSession, quiet = false) {
  if (!order.assignment || !order.deliveryPartner) return false;
  const assignment = await DeliveryAssignment.findById(order.assignment).session(session);
  if (!assignment?.active || assignment.status !== "On The Way" || !assignment.codeCheckedAt || !assignment.deliveryPartner.equals(order.deliveryPartner))
    return false;
  order.set("payment.itemsChecked", true);
  record(assignment, "Delivered", "partner", "Paid by mobile money after the customer's code was checked");
  syncOrder(order, assignment, "Delivered: the customer gave their code and paid by mobile money");
  await assignment.save({ session });
  await order.save({ session });
  await notifyOrder(order, "Delivered", session, true, {}, quiet ? { customer: false, customerEmail: true } : {});
  return true;
}

/** Brings the order in line with its assignment after the partner (or management) changes it. */
export function syncOrder(order: OrderDocument, assignment: AssignmentDocument, note: string) {
  const status = assignment.status as DeliveryStatus;
  order.deliveryStatus = status;
  const target = ORDER_STATUS_FOR[status];
  // The rider's progress drives the order; ORDER_TRANSITIONS allows each of these moves for a rider.
  if (target && order.status !== target) setStatus(order, target, note, "rider");
  if (status === "Failed Delivery" || status === "Declined") {
    // Back with management, ready for another partner. deliveryStatus keeps the flag until then.
    backToOffice(order, note);
  }
}

/** The order has no rider any more and waits for the next one. */
function backToOffice(order: OrderDocument, note: string) {
  order.deliveryPartner = null;
  order.assignment = null;
  order.riderArrivedAt = null;
  order.set("liveLocation", undefined);
  setStatus(order, "Packed", note, "rider");
}

/**
 * Takes every open delivery from a rider who was suspended (they can't sign in, so nobody could finish them). Runs inside
 * the caller's transaction. Not collected yet: the order simply needs a rider again. Collected: it counts as a failed
 * attempt, so it shows under "Failed / Issues" with what to do first, and the customer gets a new code. A trip is one
 * delivery: one collected part makes all of it an issue, and the customer hears once.
 * The customer reads only that another rider is coming, never why.
 * @returns how many orders came back, by whether the rider had the goods.
 */
export async function takeBackDeliveries(partner: Pick<DeliveryPartnerDocument, "_id" | "fullName">, session: ClientSession) {
  const open = await DeliveryAssignment.find({ deliveryPartner: partner._id, active: true }).sort({ _id: 1 }).session(session);
  const orders = new Map((await Order.find({ _id: { $in: open.map((assignment) => assignment.order) } }).session(session)).map((order) => [String(order._id), order]));
  const together = new Map<string, { order: OrderDocument; assignment: AssignmentDocument }[]>();
  for (const assignment of open) {
    const order = orders.get(String(assignment.order));
    if (!order?.assignment?.equals(assignment._id)) continue;
    const key = String(order.trip ?? order._id);
    together.set(key, [...(together.get(key) ?? []), { order, assignment }]);
  }
  const returned = { waiting: 0, carried: 0 };
  for (const parts of together.values()) {
    const carried = parts.some(({ assignment }) => CARRYING.includes(assignment.status as DeliveryStatus));
    for (const [index, { order, assignment }] of parts.entries()) {
      if (carried) {
        assignment.failureReason = `${partner.fullName} was suspended. Get the goods back from them, then choose another rider.`;
        record(assignment, "Failed Delivery", "management", assignment.failureReason);
        syncOrder(order, assignment, "The delivery could not be finished. GreenFarm will arrange another attempt.");
      } else {
        record(assignment, "Reassigned", "management", `${partner.fullName} was suspended before collecting this order`);
        backToOffice(order, "GreenFarm is choosing another rider for this order.");
        order.deliveryStatus = null;
      }
      await assignment.save({ session });
      await order.save({ session });
      if (carried) await notifyOrder(order, "Failed Delivery", session, index === 0, {}, { customer: index === 0 });
      returned[carried ? "carried" : "waiting"] += 1;
    }
    if (carried) await renewCode(parts[0]!.order, session);
  }
  return returned;
}

/** Why staff may give a rider at the cash limit another order: they must write it (security audit GF-07). */
export const CASH_LIMIT_CODE = "cash-limit";

/**
 * Assigns or reassigns an order. Runs inside the caller's transaction. An order in a trip takes the whole trip with it:
 * every part still on its way goes to the same rider at once, and only once every seller has confirmed their part
 * (a rider can't leave a part behind). Returns the asked-for order's result, and whether the rider was at the cash limit.
 * A rider at the cash limit gets it only with `cashLimitReason`, which the caller writes in the audit log (GF-07).
 */
export async function assignOrder(orderId: string, partnerId: string, notes: string, assignedBy: string, session: ClientSession, cashLimitReason = "") {
  const partner = await DeliveryPartner.findOne({ _id: partnerId, applicationStatus: "Approved", accountActivated: true, isActive: true }).session(session);
  if (!partner) throw new HttpError(400, "Choose an approved partner who has activated their account");
  // How much they hold is Finance's: delivery staff are only told that they must hand it in.
  const overCashLimit = await riderAtCashLimit(partner._id);
  if (overCashLimit && !cashLimitReason)
    throw new HttpError(409, `${partner.fullName} must hand in the cash they hold before taking another order. To give it to them anyway, write why.`, { code: CASH_LIMIT_CODE });
  const order = await Order.findById(orderId).session(session);
  if (!order) throw new HttpError(404, "Order not found");
  if (FINAL_STATUSES.includes(order.status as OrderStatus)) throw new HttpError(409, `This order is already ${order.status.toLowerCase()}`);
  if (!READY_FOR_DELIVERY.includes(order.status as OrderStatus)) throw new HttpError(409, "Confirm the order before assigning a delivery partner");
  if (order.fulfilment === "pickup")
    throw new HttpError(409, `The customer's own rider${order.pickup?.riderName ? `, ${order.pickup.riderName},` : ""} is collecting this order. Ask the customer to switch back to delivery first.`);
  if (!order.trip) {
    const leaving = await outWithRider([order], session);
    const done = await assignPart(order, partner, notes, assignedBy, session);
    if (leaving) await renewCode(order, session);
    return { ...done, overCashLimit };
  }

  const parts = (await openParts(order.trip, session)).map((part) => part._id.equals(order._id) ? order : part);
  const waiting = parts.find((part) => !READY_FOR_DELIVERY.includes(part.status as OrderStatus));
  if (waiting) throw new HttpError(409, `${waiting.vendorSnapshot?.name ?? "A seller"} hasn't confirmed their part of this order (#${waiting.number}) yet. One rider collects every part, so assign the rider once every seller has confirmed.`);
  // Parts already with this rider stay as they are; the rest join them.
  const mine = new Set((await DeliveryAssignment.find({ order: { $in: parts.map((part) => part._id) }, active: true, deliveryPartner: partner._id }).select("order").session(session).lean()).map((open) => String(open.order)));
  const moving = parts.filter((part) => !mine.has(String(part._id)));
  if (!moving.length) throw new HttpError(409, `This delivery is already assigned to ${partner.fullName}`);
  const leaving = await outWithRider(moving, session);
  let result: Awaited<ReturnType<typeof assignPart>> | null = null;
  for (const [index, part] of moving.entries()) {
    const done = await assignPart(part, partner, notes, assignedBy, session, { lead: index === 0, parts: parts.length });
    if (part._id.equals(order._id)) result = done;
  }
  if (leaving) await renewCode(order, session);
  return { ...(result ?? { order, assignment: (await DeliveryAssignment.findOne({ order: order._id, active: true }).session(session))!, partner }), overCashLimit };
}

/** Whether a rider already has the goods of one of these orders. */
const outWithRider = async (orders: OrderDocument[], session: ClientSession) =>
  !!(await DeliveryAssignment.exists({ order: { $in: orders.map((order) => order._id) }, active: true, status: { $in: CARRYING } }).session(session));

/**
 * Gives one order to `partner`, closing any current assignment, and tells the customer and the rider. For a trip's part,
 * `lead` says whether this is the part that tells the customer and the rider (once for the whole trip of `parts`).
 */
async function assignPart(order: OrderDocument, partner: DeliveryPartnerDocument, notes: string, assignedBy: string, session: ClientSession,
  trip: { lead: boolean; parts: number } | null = null) {
  const current = await DeliveryAssignment.findOne({ order: order._id, active: true }).session(session);
  if (current && String(current.deliveryPartner) === String(partner._id)) throw new HttpError(409, `This delivery is already assigned to ${partner.fullName}`);
  if (current) {
    record(current, "Reassigned", "management", `Reassigned to ${partner.fullName}`);
    await current.save({ session });
  }
  const [assignment] = await DeliveryAssignment.create([{
    order: order._id, deliveryPartner: partner._id, assignedBy, notes,
    history: [{ status: "Assigned", by: "management", note: notes || (current ? "Reassigned by management" : "Assigned by management"), at: new Date() }],
  }], { session });

  order.deliveryPartner = partner._id;
  order.assignment = assignment!._id;
  order.deliveryStatus = "Assigned";
  // The customer no longer needs the "no rider free yet" message.
  order.riderNotice = null;
  // The new rider hasn't arrived anywhere yet, and the map must not show the last one.
  order.riderArrivedAt = null;
  order.set("liveLocation", undefined);
  const note = `${current ? "Reassigned" : "Assigned"} to ${partner.fullName}`;
  if (order.status === "Assigned") order.statusHistory.push({ status: "Assigned", note, timestamp: new Date() });
  else setStatus(order, "Assigned", note, "admin");
  await order.save({ session });
  const tell = !trip || trip.lead;
  await notifyOrder(order, "Assigned", session, false, { rider: partner.fullName, transport: transportWords(partner.transportType) }, { customer: tell });
  if (tell) await createNotification({
    audience: "individual", recipient: String(partner._id), recipientAccount: "partner", type: "order",
    title: "Delivery assigned",
    message: trip ? `You have been assigned order #${order.number} and its other parts: collect from ${trip.parts} sellers, then deliver them together.` : `You have been assigned order #${order.number}.`,
    link: `/delivery-partner/deliveries/${assignment!._id}`,
  }, session);
  if (current) await createNotification({
    audience: "individual", recipient: String(current.deliveryPartner), recipientAccount: "partner", type: "order",
    title: "Delivery reassigned", message: `Order #${order.number} has been reassigned to another delivery partner.`,
    link: "/delivery-partner/history",
  }, session);
  return { order, assignment: assignment!, partner };
}

/** How the customer reads the partner's transport: "motorbike", "bicycle"; nothing for "other". */
const transportWords = (transport: string) => (transport && transport !== "other" ? transport : "");

/** Closes the open assignment when management cancels the order. */
export async function closeForCancelledOrder(order: OrderDocument, session: ClientSession) {
  const current = await DeliveryAssignment.findOne({ order: order._id, active: true }).session(session);
  if (!current) return;
  record(current, "Cancelled", "management", "Order cancelled by management");
  await current.save({ session });
  order.deliveryStatus = "Cancelled";
  await createNotification({
    audience: "individual", recipient: String(current.deliveryPartner), recipientAccount: "partner", type: "order",
    title: "Delivery cancelled", message: `Order #${order.number} has been cancelled.`,
    link: "/delivery-partner/history",
  }, session);
}

// ---------- Shapes ----------

/** The application as its owner sees it: no reviewer details, and never the password or reference hashes. */
export function ownApplication(partner: DeliveryPartnerDocument) {
  const { approvedBy: _by, statusHistory: _history, password: _password, referenceHash: _reference, tokenVersion: _token, __v: _v, ...fields } = partner.toObject();
  return fields;
}

/** Summary row for management lists. */
export function applicationRow(partner: DeliveryPartnerDocument) {
  return {
    _id: partner._id, fullName: partner.fullName, email: partner.email, phone: partner.phone, region: partner.region, city: partner.city,
    transportType: partner.transportType, vehicleType: partner.vehicleType, applicationStatus: partner.applicationStatus,
    accountActivated: partner.accountActivated, isActive: partner.isActive, createdAt: partner.createdAt, approvedAt: partner.approvedAt,
  };
}

/** Where a rider collects an independent seller's order: the business and its private pickup location. */
export interface PickupPoint { name: string; logo: string; /** GreenFarm checked this seller. */ verified: boolean; phone: string; address: string; city: string; region: string; digitalAddress: string; directions: string }

/**
 * The pickup locations of the independent sellers behind these orders, keyed by vendor ID. GreenFarm's own orders
 * leave the GreenFarm store as before and have none.
 * Reads: Vendor (name, logo, whether it is verified and the location fields of its private registry record) for the orders' sellers only.
 */
export async function pickupPoints(orders: ({ vendorId?: Types.ObjectId | null } | null | undefined)[]) {
  const ids = [...new Set(orders.flatMap((order) => order?.vendorId && !order.vendorId.equals(GREENFARM_VENDOR_ID) ? [String(order.vendorId)] : []))];
  const vendors = ids.length ? await Vendor.find({ _id: { $in: ids } })
    .select("name logo administration.verificationStatus administration.phone administration.address administration.city administration.region administration.digitalAddress administration.pickupNotes").lean() : [];
  return new Map(vendors.map((vendor): [string, PickupPoint] => [String(vendor._id), {
    name: vendor.name, logo: vendor.logo ?? "", verified: vendor.administration?.verificationStatus === "verified", phone: vendor.administration?.phone ?? "", address: vendor.administration?.address ?? "",
    city: vendor.administration?.city ?? "", region: vendor.administration?.region ?? "",
    digitalAddress: vendor.administration?.digitalAddress ?? "", directions: vendor.administration?.pickupNotes ?? "",
  }]));
}
/** The pickup location for one order from pickupPoints, or null for GreenFarm's own orders. */
export const pickupFor = (points: Map<string, PickupPoint>, order: { vendorId?: Types.ObjectId | null } | null | undefined) =>
  (order?.vendorId && points.get(String(order.vendorId))) || null;

type OrderForPartner = Pick<OrderDocument, "_id" | "number" | "shippingAddress" | "deliveryInstructions" | "total" | "deliveryFee" | "tax" | "paymentMethod" | "isPaid" | "payment" | "items" | "status" | "assignment" | "deliveryPartner" | "vendorId" | "riderArrivedAt" | "riderShare">;
/**
 * Only what the partner needs to complete the delivery: no email or account, and of who earns what only the rider's own
 * part (`earned`), once they delivered it. How the customer paid is left out of a delivery that ended without this rider
 * delivering it: the payment was then taken by someone else. The item
 * prices, delivery fee and tax are the ones on the customer's own receipt, so the rider can answer "what am I paying
 * for?" at the door; they add up to `total`. `pickup` (Phase 11)
 * is where to collect an independent seller's order, sent only while the delivery is the partner's current work.
 * `mobileMoney` is GreenFarm's account the customer may pay to; null when only cash is taken.
 */
export function deliveryForPartner(assignment: AssignmentDocument, order: OrderForPartner | null, pickup: PickupPoint | null = null, mobileMoney: MobileMoney | null = null,
  momoPending = false, door: Awaited<ReturnType<typeof doorRequestFor>> | null = null, trip: TripSummary | null = null) {
  const current = assignment.active && order?.assignment?.equals(assignment._id) && order.deliveryPartner?.equals(assignment.deliveryPartner);
  const address = current ? order?.shippingAddress : undefined;
  return {
    _id: assignment._id, status: assignment.status, assignedAt: assignment.assignedAt, completedAt: assignment.completedAt,
    notes: assignment.notes, failureReason: assignment.failureReason, history: assignment.history, updatedAt: assignment.updatedAt,
    order: order ? {
      _id: order._id, number: order.number, total: order.total, deliveryFee: order.deliveryFee ?? 0, tax: order.tax ?? 0, paymentMethod: order.paymentMethod, isPaid: order.isPaid,
      // provider "paystack": paid by mobile money through Paystack (at the door, or on the order page before
      // 2026-12-22), so there is nothing to collect.
      payment: order.payment && (assignment.active || assignment.status === "Delivered") ? { method: order.payment.method, reference: order.payment.reference ?? "", ...(order.payment.provider && { provider: order.payment.provider }) } : null,
      earned: assignment.status === "Delivered" ? order.riderShare ?? 0 : null,
      mobileMoney: current ? mobileMoney : null,
      // Whether the rider can send a mobile money request to the customer's phone (Paystack), when the rider arrived,
      // and whether a request is waiting for the customer right now.
      momoOnline: Boolean(current && paystackOn()),
      arrivedAt: current ? order.riderArrivedAt ?? null : null,
      // The customer's code was checked at the door: payment comes next.
      codeChecked: Boolean(current && assignment.codeCheckedAt),
      momoPending: Boolean(current && momoPending),
      // The waiting request (masked number, network, whether a one-time code is needed) and the requests left.
      momoRequest: current && door ? door.request : null,
      momoTriesLeft: current && door ? door.triesLeft : null,
      items: order.items.map((item) => ({ name: item.name, image: item.image, unit: item.unit, quantity: item.quantity, price: item.price })),
      deliveryInstructions: current ? order.deliveryInstructions ?? "" : "",
      recipient: { name: address?.fullName ?? "", phone: address?.phone ?? "" },
      address: {
        line1: address?.addressLine1 ?? "", line2: address?.addressLine2 ?? "", city: address?.city ?? "", region: address?.region ?? "",
        digitalAddress: address?.digitalAddress ?? "", landmark: address?.landmark ?? "",
      },
      pickup: current ? pickup : null,
      // A trip (services/trips.ts): every part the rider collects and delivers with this one, and what the customer
      // pays for all of them at once (`due`).
      trip: current && trip ? trip : null,
    } : null,
  };
}

/** What a rider who never had a delivery has done. */
export const NO_WORK = { activeDeliveries: 0, completedDeliveries: 0, failedDeliveries: 0, lastDeliveredAt: null as Date | null };
/** Per partner, keyed by partner ID: deliveries they have now, delivered and failed ones, and when they last delivered. */
export async function workloadFor(partnerIds: unknown[]) {
  const rows = await DeliveryAssignment.aggregate<{ _id: unknown; active: number; completed: number; failed: number; last: Date | null }>([
    { $match: { deliveryPartner: { $in: partnerIds } } },
    { $group: { _id: "$deliveryPartner", active: { $sum: { $cond: ["$active", 1, 0] } }, completed: { $sum: { $cond: [{ $eq: ["$status", "Delivered"] }, 1, 0] } },
      failed: { $sum: { $cond: [{ $eq: ["$status", "Failed Delivery"] }, 1, 0] } }, last: { $max: { $cond: [{ $eq: ["$status", "Delivered"] }, "$completedAt", null] } } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), { activeDeliveries: row.active, completedDeliveries: row.completed, failedDeliveries: row.failed, lastDeliveredAt: row.last }]));
}
