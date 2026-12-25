/**
 * Partner requests resolve assigned work from the session, including conditional tracking updates.
 * Module: delivery (rider API). Dependencies: services/delivery.ts (record, syncOrder), services/orders.ts
 * (transaction), models/DeliveryAssignment.ts, models/Order.ts.
 *
 * Phase 12: each delivery change runs in one transaction with its order (changeDelivery), and the order's status
 * follows ORDER_TRANSITIONS for the 'rider' actor (services/delivery.ts syncOrder). Sending the same step again (a
 * double tap, a retry after a lost response) returns the delivery unchanged instead of an error.
 * Payment at the door: a delivery is completed with the customer's code together with how they paid (cash or mobile
 * money, services/riderPayments.ts), so an order is never Delivered without a recorded payment. The summary says how
 * much cash the rider still has to hand in.
 * At the door, in this order: the customer checks the items, the rider enters the customer's code (checkCode: checked at
 * once, so nobody pays the wrong rider or with a wrong code), then the customer pays. Cash: the rider finishes (deliver,
 * no code needed again). Mobile money (services/paystack.ts, controllers/momoController.ts): only after the code, the
 * rider sends a request to the customer's number, the customer approves it on their phone with their PIN, and the
 * delivery finishes by itself once Paystack confirms the money (services/delivery.ts finishPaidDelivery). Customers
 * never pay on their order page. While a request is open the rider can't record cash. The goods are handed over only
 * once it is paid. Older pages that send the code with the payment still work.
 * Trips (since 2026-12-22, services/trips.ts): parts of one checkout from several sellers travel together. Accepting,
 * declining, setting off, reporting a failure, the code check and the payment apply to every part of the rider's trip at
 * once (changeTrip); "Picked Up" is confirmed seller by seller. The rider can't set off, check the code or finish while
 * a part is still to be collected or isn't with them. One payment covers the whole trip: each part records its own
 * amount (services/trips.ts paymentReference for a typed transaction ID).
 * Security: a partner only ever finds their own assignments (ownAssignment); another partner's looks missing.
 * Phase 16: the dashboard summary and the history page are read through the partner's own indexes
 * (backend/DATABASE_INDEXES.md).
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import type { Request, Response } from "express";
import type { ClientSession } from "mongoose";
import DeliveryPartner from "../models/DeliveryPartner.js";
import DeliveryAssignment, { FAILURE_REASONS, type AssignmentDocument, type DeliveryStatus } from "../models/DeliveryAssignment.js";
import Order, { type OrderDocument } from "../models/Order.js";
import * as validate from "../middleware/validate.js";
import { HttpError } from "../middleware/errors.js";
import { transaction } from "../services/orders.js";
import { notifyAdmin, notifyOrder } from "../services/notifications.js";
import { NEXT_STEP, deliveryForPartner, ownApplication, pickupFor, pickupPoints, record, syncOrder } from "../services/delivery.js";
import { cashHeld, notifyPayment, readDoorPayment, recordPayment, rethrowUsedReference, riderPayments, shortagesLeft, type DoorPayment } from "../services/riderPayments.js";
import { createNotification } from "../services/notifications.js";
import { doorRequestFor, momoPending, momoPendingError, momoPendingFor } from "../services/paystack.js";
import { paymentReference, renewCode, riderTrip, tripNumber, tripSummaries, type TripPart } from "../services/trips.js";
import { endAllSessions, endSession, partnerBlock, restorePartner, signOutEverywhere, startSession } from "../middleware/auth.js";
import { failureLock, signInGuard, signInLock } from "../middleware/rateLimit.js";
import { revokeResetTokens } from "../services/passwordReset.js";
import type { AppConfig } from "../types.js";
import { securityLog } from "../services/securityLog.js";
import { fieldName } from "../middleware/fieldName.js";
import { roundMoney } from "../config/pricing.js";
import { riderBadges } from "../services/navBadges.js";
import { listQuery, riderActions } from "../services/actionCenter.js";
import { riderChanges } from "../services/liveChanges.js";
import { riderDay } from "../services/riderDay.js";
import { phonePattern } from "../services/orderList.js";
import { finishedStatuses, historyTotals, type Period } from "../services/riderHistory.js";

// Compared against when the email has no password set, so every failed sign-in takes as long as a wrong password.
const NO_ACCOUNT_HASH = bcrypt.hashSync("greenfarm-no-account", 12);
// Wrong delivery codes allowed per code every 15 minutes, however many devices try.
const CODE_ATTEMPTS = 5;

const ORDER_FIELDS = "number shippingAddress deliveryInstructions total deliveryFee tax paymentMethod isPaid payment items status assignment deliveryPartner vendorId riderArrivedAt trip parentOrderId riderShare";
const HISTORY_PAGE = 20;
const IN_PROGRESS: DeliveryStatus[] = ["Accepted", "Picked Up", "On The Way"];
const dayStart = (date: Date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
const param = (req: Request, key: string) => (typeof req.query[key] === "string" ? (req.query[key] as string).trim() : "");
/** The days asked for with ?from= and ?to= (dates such as 2026-05-01; "to" includes the whole day). */
function periodOf(req: Request): Period {
  const period: Period = {};
  for (const key of ["from", "to"] as const) {
    const value = param(req, key);
    if (!value) continue;
    const day = new Date(`${value}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(day.getTime())) throw new HttpError(400, `${fieldName(key)} must be a date such as 2026-05-01`);
    if (key === "from") period.$gte = day;
    else period.$lt = new Date(day.getTime() + 86_400_000);
  }
  return period;
}
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// What goes on the customer's order timeline for each step.
const ORDER_NOTE: Partial<Record<DeliveryStatus, (name: string) => string>> = {
  Accepted: (name) => `${name} accepted the delivery`,
  "Picked Up": (name) => `Picked up by ${name}`,
  "On The Way": (name) => `${name} is on the way`,
};

// Another partner's delivery looks exactly like one that doesn't exist.
async function ownAssignment(req: Request, session: ClientSession | null = null) {
  const assignment = await DeliveryAssignment.findOne({ _id: validate.id(req.params.id, "Delivery ID"), deliveryPartner: req.deliveryPartner._id }).session(session);
  if (!assignment) throw new HttpError(404, "Delivery not found");
  return assignment;
}

/**
 * What wrong codes are counted against: the order the code belongs to, or its trip, whose parts share one code. Another
 * attempt at the same order keeps the count, because the code stays the same.
 */
async function codeKey(req: Request) {
  const { order: id } = await ownAssignment(req);
  const order = await Order.findById(id).select("trip").lean();
  return String(order?.trip ?? id);
}

/** What a step changed: the note for the orders' timelines, the parts it moved, and for a trip's payment its total. */
interface TripChange { note: string; parts: TripPart[]; paid?: { amount: number; number: string } | undefined }

/**
 * Applies a partner's change in one transaction, to the delivery asked for and, for a trip, to the other parts it
 * names (services/trips.ts riderTrip gives them). `work` returns what changed, or null when the delivery is already in
 * the requested state: then nothing is written or sent. An order travelling alone is a trip of one part, so it works
 * exactly as before. The trip's lead part tells the customer and the office; every seller hears about its own part.
 */
async function changeTrip(req: Request, work: (assignment: AssignmentDocument, order: OrderDocument, trip: Awaited<ReturnType<typeof riderTrip>>, session: ClientSession) => TripChange | null | Promise<TripChange | null>) {
  const { assignment, order } = await transaction(async (session) => {
    const assignment = await ownAssignment(req, session);
    const order = await Order.findById(assignment.order).select("+deliveryOtp").session(session);
    if (!order) throw new HttpError(404, "Order not found");
    if (assignment.active && (!order.assignment?.equals(assignment._id) || !order.deliveryPartner?.equals(assignment.deliveryPartner)))
      throw new HttpError(409, "This delivery assignment changed");
    const trip = await riderTrip(order, assignment, session);
    const change = await work(assignment, order, trip, session);
    if (!change) return { assignment, order };
    const lead = trip.parts[0]?.order._id ?? order._id;
    for (const part of change.parts) await saveChange(part.assignment, part.order, change.note, session, { quiet: !part.order._id.equals(lead), paid: change.paid });
    return { assignment, order };
  });
  return forPartner(assignment, order);
}
/**
 * Saves a delivery step with its order, and tells the customer, the seller and (when it ends) the office. `quiet`: one of
 * a trip's other parts, which only tells its seller (and sends its payment receipt); `paid`: the whole trip's payment,
 * for the customer's one notice about it.
 */
async function saveChange(assignment: AssignmentDocument, order: OrderDocument, note: string, session: ClientSession,
  trip: { quiet: boolean; paid?: { amount: number; number: string } | undefined } = { quiet: false }) {
  syncOrder(order, assignment, note);
  await assignment.save({ session });
  await order.save({ session });
  const ends = ["Delivered", "Failed Delivery", "Declined"].includes(assignment.status);
  await notifyOrder(order, assignment.status, session, ends && !trip.quiet, {}, trip.quiet ? { customer: false, customerEmail: assignment.status === "Delivered" } : {});
  // Paid on the order page: the customer already has the receipt.
  if (assignment.status === "Delivered" && order.payment?.provider !== "paystack" && !trip.quiet) await notifyPayment(order, session, "recorded", trip.paid);
}

/** The delivery as the partner's pages show it, with the mobile money request waiting, if any, and its trip. */
async function forPartner(assignment: AssignmentDocument, order: OrderDocument | null) {
  const [points, { mobileMoney }, door, trips] = await Promise.all([pickupPoints(order ? [order] : []), riderPayments(),
    order && assignment.active && !order.isPaid ? doorRequestFor(order._id, order.trip) : null, tripSummaries(order ? [order] : [])]);
  return deliveryForPartner(assignment, order, pickupFor(points, order), mobileMoney, door?.pending ?? false, door, (order?.trip && trips.get(String(order.trip))) || null);
}
/** A step for the whole trip can't leave a part behind. */
const notWithYou = (part: OrderDocument) =>
  new HttpError(409, `${part.vendorSnapshot?.name ?? "One seller"}'s part of this order (#${part.number}) isn't with you. Call GreenFarm before you go on.`);
/** Every part must be collected and on its way before the code or the payment. */
function requireAllOnTheWay(parts: TripPart[]) {
  const behind = parts.find((part) => part.assignment.status !== "On The Way");
  if (behind) throw new HttpError(409, `Collect ${behind.order.vendorSnapshot?.name ?? "every seller"}'s part (#${behind.order.number}) and start the delivery first.`);
}

function requireStatus(assignment: AssignmentDocument, allowed: DeliveryStatus[], message: string) {
  if (!allowed.includes(assignment.status as DeliveryStatus)) throw new HttpError(409, assignment.active ? message : "This delivery is closed and can't be updated");
}

/** A one-time reference like GF-7KQ2-M9XD, shown to the applicant once. Only its hash is stored. */
export function newReference() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(8);
  const chars = [...bytes].map((byte) => alphabet[byte % alphabet.length]).join("");
  return `GF-${chars.slice(0, 4)}-${chars.slice(4)}`;
}
export const hashReference = (reference: string) => createHash("sha256").update(reference.trim().toUpperCase()).digest("hex");

/** Finds an application by email and reference code. Wrong email and wrong code look the same. */
async function byReference(body: unknown) {
  validate.bodyObject(body);
  const email = validate.email(body);
  const reference = validate.text(body, "reference", { required: true, max: 20 });
  const partner = await DeliveryPartner.findOne({ email, replaced: false }).select("+referenceHash +tokenVersion");
  const expected = Buffer.from(partner?.referenceHash ?? "0".repeat(64), "hex");
  const matches = timingSafeEqual(Buffer.from(hashReference(reference), "hex"), expected);
  if (!partner || !matches) throw new HttpError(404, "We couldn't find an application with that email and reference code");
  return partner;
}

/** Whether another rider (or a waiting applicant) already has this phone number, however it was typed. `own`: the application to leave out. */
const phoneTaken = (phone: string, own?: unknown) =>
  DeliveryPartner.exists({ phone: phonePattern(phone, true) ?? phone, applicationStatus: { $ne: "Rejected" }, ...(own ? { _id: { $ne: own } } : {}) });

export function deliveryController(config: AppConfig) {
  // Failed sign-ins per partner account, and wrong delivery codes per delivery.
  const attempts = signInGuard("sign-in", config.loginLockout, config.accountLockout);
  const wrongPasswords = signInLock("partner-password", config.loginLockout);
  const wrongCodes = failureLock("delivery-code", CODE_ATTEMPTS, (minutes) => `Too many wrong codes for this delivery. Try again in ${minutes} minute${minutes === 1 ? "" : "s"} or contact GreenFarm.`);
  return {
    // ---------- Public: applying, checking status, activating ----------
    // No customer account is involved; the application is the partner's own record.
    apply: async (req: Request, res: Response) => {
      const fields = validate.deliveryApplication(req.body);
      const existing = await DeliveryPartner.findOne({ email: fields.email, replaced: false });
      if (existing && existing.applicationStatus !== "Rejected") {
        throw new HttpError(409, existing.applicationStatus === "Pending"
          ? "An application with this email is already under review. Use your reference code to check its status."
          : "This email already belongs to a GreenFarm delivery partner. Sign in to the delivery partner dashboard instead.");
      }
      if (await phoneTaken(fields.phone, existing?._id)) throw new HttpError(409, "This phone number is already used by another delivery partner application");

      const reference = newReference();
      const history = { status: "Pending" as const, by: "applicant", at: new Date() };
      // A rejected applicant may apply again. That is a new application: the rejected one stays exactly as it was
      // reviewed (marked replaced), so nobody who knows the email can rewrite someone else's application.
      const application = await transaction(async (session) => {
        if (existing) await DeliveryPartner.updateOne({ _id: existing._id, replaced: false }, { replaced: true }, { session });
        const [created] = await DeliveryPartner.create([{
          ...fields, referenceHash: hashReference(reference), previousApplication: existing?._id ?? null,
          statusHistory: [{ ...history, note: existing ? "Applied again after an earlier application was not approved" : "Application submitted" }],
        }], { session });
        await notifyAdmin("deliveryApplications", {
          title: "Delivery partner application", message: "A new delivery partner application is ready for review.",
          link: "/admin/delivery/applications",
        }, session);
        return created!;
      });
      res.status(201).json({ message: "Application submitted", application: ownApplication(application), reference });
    },
    status: async (req: Request, res: Response) => {
      res.json({ application: ownApplication(await byReference(req.body)) });
    },
    // Approved applicants choose their password and are signed straight in.
    activate: async (req: Request, res: Response) => {
      const password = validate.password(req.body ?? {});
      const partner = await byReference(req.body);
      if (partner.applicationStatus !== "Approved") throw new HttpError(409, partnerBlock(partner) ?? "This application can't be activated");
      if (partner.accountActivated) throw new HttpError(409, "This account is already activated. Sign in with your email and password.");
      partner.password = password;
      partner.accountActivated = true;
      partner.isActive = true;
      partner.tokenVersion += 1;
      await partner.save();
      await startSession(res, config, "partner", partner._id, partner.tokenVersion);
      res.json({ message: "Account activated", partner: ownApplication(partner) });
    },
    login: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const email = validate.email(req.body);
      const password = validate.password(req.body, "password", false);
      const key = `partner:${email}`;
      await attempts.check(req, res, key);
      const partner = await DeliveryPartner.findOne({ email, replaced: false }).select("+password +tokenVersion");
      const matches = await bcrypt.compare(password, partner?.password || NO_ACCOUNT_HASH);
      // Same answer for an unknown email, a wrong password and an account that never set one.
      if (!partner?.password || !matches) {
        await attempts.fail(req, key);
        throw new HttpError(401, "Email or password is incorrect");
      }
      await attempts.clear(req, key);
      const blocked = partnerBlock(partner);
      if (blocked) throw new HttpError(403, blocked);
      await startSession(res, config, "partner", partner._id, partner.tokenVersion);
      res.json({ message: "Signed in", partner: ownApplication(partner) });
    },
    logout: async (req: Request, res: Response) => {
      await endSession(req, res, config, "partner");
      res.json({ message: "Signed out" });
    },
    /** POST /logout-everywhere: every phone and computer, this one included. */
    logoutEverywhere: (req: Request, res: Response) => signOutEverywhere(res, config, "partner", req.deliveryPartner._id),
    // Restores the partner after a refresh; null when this browser has no delivery partner sign-in.
    me: async (req: Request, res: Response) => {
      const partner = await restorePartner(req, res, config);
      res.json({ partner: partner ? ownApplication(partner) : null });
    },

    // ---------- Approved partners ----------
    profile: async (req: Request, res: Response) => {
      res.json({ partner: ownApplication(req.deliveryPartner) });
    },
    /** PATCH /profile: only the details sent are changed; the emergency contact's name and phone go together. */
    updateProfile: async (req: Request, res: Response) => {
      const fields = validate.partnerProfile(req.body);
      if (typeof fields.phone === "string" && await phoneTaken(fields.phone, req.deliveryPartner._id))
        throw new HttpError(409, "This phone number is already used by another delivery partner");
      Object.assign(req.deliveryPartner, fields);
      if (fields.phone || fields.emergencyContact) validate.contactIsSomeoneElse(req.deliveryPartner.phone, req.deliveryPartner.emergencyContact!.phone);
      await req.deliveryPartner.save();
      res.json({ message: "Profile updated", partner: ownApplication(req.deliveryPartner) });
    },
    /** PATCH /password { currentPassword, newPassword }: signs out the partner's other phones; this one stays signed in. */
    changePassword: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const current = validate.password(req.body, "currentPassword", false), next = validate.password(req.body, "newPassword");
      const id = req.deliveryPartner._id;
      await wrongPasswords.check(res, String(id));
      const partner = await DeliveryPartner.findById(id).select("+password +tokenVersion");
      if (!partner?.password || !(await bcrypt.compare(current, partner.password))) {
        await wrongPasswords.fail(String(id));
        throw new HttpError(400, "Current password is incorrect");
      }
      await wrongPasswords.clear(String(id));
      if (current === next) throw new HttpError(400, "Choose a different new password");
      partner.password = next;
      partner.tokenVersion += 1;
      await partner.save();
      await Promise.all([endAllSessions("partner", id), revokeResetTokens("partner", id)]);
      await startSession(res, config, "partner", id, partner.tokenVersion);
      res.json({ message: "Password changed. Your other phones and computers have been signed out." });
    },
    /** GET /badges: the signed-in rider's own deliveries waiting to be accepted (the sidebar badge). */
    badges: async (req: Request, res: Response) => {
      res.set("Cache-Control", "private, no-store");
      res.json({ badges: await riderBadges(req.deliveryPartner._id) });
    },
    /** GET /changes: when the rider's own deliveries last changed (services/liveChanges.ts). One time, no data. */
    changes: async (req: Request, res: Response) => {
      res.set("Cache-Control", "private, no-store");
      res.json({ changes: await riderChanges(req.deliveryPartner._id) });
    },
    /**
     * GET /attention?status=pending|in-progress|resolved&limit=1-50: the rider's own "Needs Your Attention" list
     * (services/actionCenter.ts): deliveries to accept and on the road, finished ones, and their own missing hand-in
     * cash. Errors: 400 for an unknown status or limit. Reads only.
     */
    attention: async (req: Request, res: Response) => {
      const { status, limit } = listQuery(req.query);
      res.set("Cache-Control", "private, no-store");
      res.json(await riderActions(req.deliveryPartner._id, status, limit));
    },
    /**
     * GET /summary: the rider's open and finished counts, today's money and the cash to hand in. `day` is what they
     * finished today, counted as stops (services/riderDay.ts); the other counts are single deliveries.
     */
    summary: async (req: Request, res: Response) => {
      const mine = { deliveryPartner: req.deliveryPartner._id };
      const start = dayStart(new Date());
      const end = new Date(start.getTime() + 86_400_000);
      const todayRange = { $gte: start, $lt: end };
      const [completed, held, missing, { cashLimit }, day, dashboardRows] = await Promise.all([
        DeliveryAssignment.countDocuments({ ...mine, status: "Delivered" }),
        cashHeld([req.deliveryPartner._id]),
        shortagesLeft([req.deliveryPartner._id]),
        riderPayments(),
        riderDay(req.deliveryPartner._id, start, end),
        // The partner is named in every branch so each one is read from a partner index (Phase 16): delivered today
        // through { deliveryPartner, status, completedAt }, not every partner's deliveries through the status index.
        DeliveryAssignment.find({ $or: [
          { ...mine, assignedAt: todayRange },
          { ...mine, status: "Delivered", completedAt: todayRange },
          { ...mine, active: true },
        ] }).select("order status assignedAt completedAt active").lean(),
      ]);
      const isToday = (date: Date | null | undefined) => !!date && date >= start && date < end;
      const assignedToday = dashboardRows.filter((row) => isToday(row.assignedAt));
      const deliveredToday = dashboardRows.filter((row) => row.status === "Delivered" && isToday(row.completedAt));
      const open = dashboardRows.filter((row) => row.active);
      const assigned = open.filter((row) => row.status === "Assigned").length;
      const inProgress = open.filter((row) => IN_PROGRESS.includes(row.status)).length;
      const [earnedOrders, cashOrders] = await Promise.all([
        Order.find({ _id: { $in: deliveredToday.map((row) => row.order) } }).select("number riderShare").lean(),
        Order.find({
          paymentMethod: "cash",
          $or: [
            { _id: { $in: deliveredToday.map((row) => row.order) }, isPaid: true, paidAt: todayRange },
            { _id: { $in: open.map((row) => row.order) }, isPaid: false },
          ],
        }).select("total isPaid payment.method").lean(),
      ]);
      const earnings = {
        total: roundMoney(earnedOrders.reduce((sum, order) => sum + (order.riderShare ?? 0), 0)),
        orders: earnedOrders.map((order) => ({ number: order.number, amount: order.riderShare ?? 0 })),
      };
      const cash = cashOrders.reduce((totals, order) => ({
        collected: roundMoney(totals.collected + (order.isPaid && order.payment?.method !== "mobile-money" ? order.total : 0)),
        mobileMoney: roundMoney(totals.mobileMoney + (order.payment?.method === "mobile-money" ? order.total : 0)),
        expected: roundMoney(totals.expected + order.total),
      }), { collected: 0, mobileMoney: 0, expected: 0 });
      // Every cash order still to hand in, not only today's.
      const toHandIn = held.get(String(req.deliveryPartner._id));
      const activity = {
        total: new Set([...assignedToday, ...deliveredToday, ...open].map((row) => String(row._id))).size,
        completed: deliveredToday.length,
        inProgress,
      };
      res.json({ summary: { assigned, inProgress, completed, today: assignedToday.length, activity, day, earnings, cash: { ...cash, held: toHandIn?.amount ?? 0, heldOrders: toHandIn?.orders ?? 0, limit: cashLimit, missing: missing.get(String(req.deliveryPartner._id)) ?? 0 } } });
    },
    // GET /history-totals: what the rider's finished deliveries add up to, for ?from= and ?to= or for always.
    historyTotals: async (req: Request, res: Response) => {
      res.json({ totals: await historyTotals(req.deliveryPartner._id, periodOf(req)) });
    },
    // view=active: everything the partner currently holds. view=history: finished deliveries, the latest first,
    // by status, by the day they ended (?from=, ?to=) and by order number (?q=), 20 on a page.
    deliveries: async (req: Request, res: Response) => {
      const history = param(req, "view") === "history";
      const filter: Record<string, unknown> = { deliveryPartner: req.deliveryPartner._id };
      let page = 1;
      if (history) {
        const statuses = finishedStatuses(param(req, "status"));
        if (!statuses) throw new HttpError(400, "Choose a valid status");
        filter.status = { $in: statuses };
        const period = periodOf(req);
        if (Object.keys(period).length) filter.completedAt = period;
        const search = param(req, "q").replace(/^#/, "").trim().slice(0, 100);
        if (search) {
          const pattern = new RegExp(escapeRegex(search), "i");
          const ownedOrders = await DeliveryAssignment.distinct("order", filter);
          filter.order = { $in: await Order.distinct("_id", {
            _id: { $in: ownedOrders },
            number: pattern,
          }) };
        }
        page = Math.max(1, Number.parseInt(param(req, "page"), 10) || 1);
      } else {
        filter.active = true;
      }
      const query = DeliveryAssignment.find(filter).sort(history ? { completedAt: -1, _id: -1 } : { assignedAt: 1 });
      const [assignments, total] = await Promise.all([
        history ? query.skip((page - 1) * HISTORY_PAGE).limit(HISTORY_PAGE) : query.limit(100),
        DeliveryAssignment.countDocuments(filter),
      ]);
      const orders = await Order.find({ _id: { $in: assignments.map((assignment) => assignment.order) } }).select(ORDER_FIELDS);
      const byId = new Map(orders.map((order) => [String(order._id), order]));
      const unpaid = orders.filter((order) => !order.isPaid && (order.riderArrivedAt || order.trip));
      const [points, { mobileMoney }, pending, trips] = await Promise.all([pickupPoints(history ? [] : orders), riderPayments(),
        history ? new Set<string>() : momoPendingFor(unpaid.map((order) => order._id), unpaid.flatMap((order) => order.trip ? [order.trip] : [])),
        history ? new Map() : tripSummaries(orders)]);
      res.json({
        deliveries: assignments.map((assignment) => {
          const order = byId.get(String(assignment.order)) ?? null;
          const waiting = pending.has(String(order?._id)) || Boolean(order?.trip && pending.has(String(order.trip)));
          return deliveryForPartner(assignment, order, pickupFor(points, order), mobileMoney, waiting, null, (order?.trip && trips.get(String(order.trip))) || null);
        }),
        pagination: { page, limit: history ? HISTORY_PAGE : 100, total, totalPages: Math.max(1, Math.ceil(total / (history ? HISTORY_PAGE : 100))) },
      });
    },
    // One of the partner's own deliveries, for the delivery details page.
    delivery: async (req: Request, res: Response) => {
      const assignment = await ownAssignment(req);
      res.json({ delivery: await forPartner(assignment, await Order.findById(assignment.order).select(ORDER_FIELDS)) });
    },
    /**
     * POST: the rider is at the customer's door (sent by rider pages from before 2026-12-22; the mobile money request
     * now records the arrival itself). The customer is told how to pay at the door. Only while On The Way and once the
     * code was checked; sending it again changes nothing.
     */
    arrived: async (req: Request, res: Response) => {
      const { assignment, order } = await transaction(async (session) => {
        const assignment = await ownAssignment(req, session);
        requireStatus(assignment, ["On The Way"], "Start the delivery before saying you have arrived");
        if (!assignment.codeCheckedAt) throw new HttpError(409, "Check the customer's delivery code first, then ask for mobile money.");
        const order = await Order.findById(assignment.order).select(`${ORDER_FIELDS} user`).session(session);
        if (!order || !order.assignment?.equals(assignment._id) || !order.deliveryPartner?.equals(assignment.deliveryPartner))
          throw new HttpError(409, "This delivery assignment changed");
        if (order.riderArrivedAt) return { assignment, order };
        order.riderArrivedAt = new Date();
        await order.save({ session });
        await createNotification({
          audience: "individual", recipient: String(order.user), recipientAccount: "customer", type: "order",
          title: "Your rider has arrived",
          message: order.isPaid ? `Your rider is at your door with order #${order.number}. Check your items, then give them your delivery code.`
            : `Your rider is at your door with order #${order.number}. Pay them in cash, or they will send a mobile money request to your phone for you to approve with your PIN.`,
          link: `/my-orders/${order._id}`,
        }, session);
        return { assignment, order };
      });
      res.json({ message: "The customer knows you have arrived", delivery: await forPartner(assignment, order) });
    },
    // Assigned → Accepted → Picked Up → On The Way, one step at a time. In a trip, accepting and setting off move every
    // part; "Picked Up" is each seller's own, and setting off needs every part collected.
    advance: async (req: Request, res: Response) => {
      const requested = req.body?.status;
      const delivery = await changeTrip(req, (assignment, _order, { parts, missing }) => {
        const replay = assignment.status === requested && Object.values(NEXT_STEP).includes(requested);
        const next = NEXT_STEP[assignment.status as DeliveryStatus];
        if (!replay && (!next || requested !== next)) throw new HttpError(409, next ? `This delivery can only move to ${next} next` : "This delivery can't move forward from here");
        const step = requested as DeliveryStatus;
        if (step === "On The Way") {
          if (missing[0]) throw notWithYou(missing[0]);
          const left = parts.find((part) => !["Picked Up", "On The Way"].includes(part.assignment.status));
          if (left) throw new HttpError(409, `Collect ${left.order.vendorSnapshot?.name ?? "the other seller"}'s part (#${left.order.number}) first, then start the delivery.`);
        }
        const moving = step === "Picked Up" ? parts.filter((part) => part.assignment._id.equals(assignment._id)) : parts;
        const changed = moving.filter((part) => NEXT_STEP[part.assignment.status as DeliveryStatus] === step);
        if (!changed.length) return null;
        for (const part of changed) record(part.assignment, step, "partner");
        return { note: ORDER_NOTE[step]!(req.deliveryPartner.fullName), parts: changed };
      });
      res.json({ message: `Delivery marked ${delivery.status}`, delivery });
    },
    // Turning down a new assignment hands it back to management.
    decline: async (req: Request, res: Response) => {
      const reason = validate.text(req.body ?? {}, "reason", { max: 300 });
      const delivery = await changeTrip(req, (assignment, _order, { parts }) => {
        if (assignment.status === "Declined") return null;
        requireStatus(assignment, ["Assigned"], "Only a delivery you haven't accepted yet can be declined");
        // A trip is declined as a whole: GreenFarm gives every part to another rider.
        const changed = parts.filter((part) => part.assignment.status === "Assigned");
        for (const part of changed) {
          part.assignment.failureReason = reason;
          record(part.assignment, "Declined", "partner", reason);
        }
        return { note: `${req.deliveryPartner.fullName} declined the delivery. Waiting for a new delivery partner.`, parts: changed };
      });
      res.json({ message: "Delivery declined", delivery });
    },
    fail: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const reason = req.body.reason as (typeof FAILURE_REASONS)[number];
      if (!FAILURE_REASONS.includes(reason)) throw new HttpError(400, "Choose what went wrong");
      const details = validate.text(req.body, "note", { required: reason === "Other", max: 300 });
      const summary = details ? `${reason}: ${details}` : reason;
      const delivery = await changeTrip(req, async (assignment, order, { parts }, session) => {
        if (assignment.status === "Failed Delivery") return null;
        requireStatus(assignment, IN_PROGRESS, "Accept the delivery before reporting a problem");
        // A trip fails as a whole: the customer gets every part, or none, on the next attempt.
        const changed = parts.filter((part) => IN_PROGRESS.includes(part.assignment.status as DeliveryStatus));
        for (const part of changed) {
          part.assignment.failureReason = summary;
          record(part.assignment, "Failed Delivery", "partner", summary);
        }
        // The rider may have heard the code at the door: the next attempt needs a new one.
        await renewCode(order, session);
        // The customer can read this note. What the rider typed is only in the delivery's own history, for the office.
        return { note: `Delivery attempt failed (${reason}). GreenFarm will arrange another attempt.`, parts: changed };
      });
      res.json({ message: "Failed delivery reported", delivery });
    },
    /**
     * POST /deliveries/:id/code: the customer checked the items and gave their code. Body: { otp, itemsChecked: true }.
     * A right code is remembered on this delivery (codeCheckedAt), so payment comes next and the code isn't asked again.
     * Wrong codes count towards the same limit as before (5, then a wait), so a code can't be guessed. An order already
     * paid on the order page is delivered at once. Sending it again after a right code changes nothing.
     */
    checkCode: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      if (req.body.itemsChecked !== true) throw new HttpError(400, "Let the customer check the items first.");
      const otp = Buffer.from(typeof req.body.otp === "string" ? req.body.otp.trim() : "");
      const key = await codeKey(req);
      await wrongCodes.check(res, key);
      const mismatch = new HttpError(400, "That code doesn't match. Ask the customer to check their order page.");
      const { assignment, order } = await transaction(async (session) => {
        const assignment = await ownAssignment(req, session);
        const order = await Order.findById(assignment.order).select("+deliveryOtp").session(session);
        if (!order) throw new HttpError(404, "Order not found");
        requireStatus(assignment, ["On The Way"], "Start the delivery before checking the code");
        if (!order.assignment?.equals(assignment._id) || !order.deliveryPartner?.equals(assignment.deliveryPartner))
          throw new HttpError(409, "This delivery assignment changed");
        if (assignment.codeCheckedAt) return { assignment, order };
        // A trip's parts share one code: it is checked once, for all of them, once every part is with the rider.
        const { parts, missing } = await riderTrip(order, assignment, session);
        if (missing[0]) throw notWithYou(missing[0]);
        requireAllOnTheWay(parts);
        const expected = Buffer.from(order.deliveryOtp);
        if (otp.length !== expected.length || !timingSafeEqual(otp, expected)) throw mismatch;
        const checkedAt = new Date();
        for (const part of parts) part.assignment.codeCheckedAt = checkedAt;
        // Paid by mobile money already: nothing to collect, so every part is delivered now.
        if (parts.every((part) => part.order.payment?.provider === "paystack")) {
          for (const [index, part] of parts.entries()) {
            part.order.set("payment.itemsChecked", true);
            record(part.assignment, "Delivered", "partner");
            await saveChange(part.assignment, part.order, `Delivered by ${req.deliveryPartner.fullName}`, session, { quiet: index > 0 });
          }
        } else for (const part of parts) await part.assignment.save({ session });
        return { assignment, order };
      }).catch(async (error: unknown) => {
        if (error === mismatch) {
          securityLog(req, "delivery-code-failed", { account: "partner" });
          await wrongCodes.fail(key);
        }
        throw error;
      });
      await wrongCodes.clear(key);
      res.json({ message: assignment.status === "Delivered" ? "Right customer. Already paid by mobile money: hand over the items." : "Right customer. Now take the payment.",
        delivery: await forPartner(assignment, order) });
    },
    /**
     * Completes a delivery. Body: { itemsChecked: true, payment: { method: "cash" | "mobile-money", reference } }, and
     * the code (otp) unless it was already checked (checkCode). Older pages send all of it together.
     * The customer checks the items, pays, and only then reads the code from their order page, so a matching code says
     * all three happened. Delivered, paid and who holds the cash are written together. A delivery the customer won't
     * take or pay for goes to fail instead.
     */
    deliver: async (req: Request, res: Response) => {
      // Paid by mobile money through Paystack already: the rider sends only the checked items and the code (no payment).
      validate.bodyObject(req.body);
      const paid: DoorPayment | null = req.body.payment === undefined && req.body.itemsChecked === true ? null : await readDoorPayment(req.body);
      const otp = Buffer.from(typeof req.body?.otp === "string" ? req.body.otp.trim() : "");
      const key = await codeKey(req);
      await wrongCodes.check(res, key);
      const mismatch = new HttpError(400, "That code doesn't match. Ask the customer to check their order page.");
      const delivery = await changeTrip(req, async (assignment, order, { parts, missing }, session) => {
        if (assignment.status === "Delivered") return null;
        requireStatus(assignment, ["On The Way"], "Start the delivery before marking it delivered");
        // A trip is handed over and paid as a whole.
        if (missing[0]) throw notWithYou(missing[0]);
        requireAllOnTheWay(parts);
        // The code was checked at the door already (checkCode); older pages send it here.
        if (!assignment.codeCheckedAt) {
          const expected = Buffer.from(order.deliveryOtp);
          if (otp.length !== expected.length || !timingSafeEqual(otp, expected)) throw mismatch;
        }
        // Paystack has the money: nothing is collected, whatever an old page sent. Otherwise the rider records it for
        // every part (one payment, each part its own amount), unless the customer is in the middle of paying by mobile money.
        const due = parts.filter((part) => part.order.payment?.provider !== "paystack");
        if (due.length && !paid) throw new HttpError(400, "This order isn't paid on the order page yet. Record how the customer paid.");
        if (due.length && await momoPending(order._id, session, order.trip)) throw momoPendingError();
        for (const [index, part] of due.entries())
          await recordPayment(part.order, paid!.reference ? { ...paid!, reference: paymentReference(paid!.reference, index) } : paid!, req.deliveryPartner._id, session);
        for (const part of parts) {
          if (part.order.payment?.provider === "paystack") part.order.set("payment.itemsChecked", true);
          record(part.assignment, "Delivered", "partner");
        }
        const amount = roundMoney(due.reduce((total, part) => total + Math.round(part.order.total * 100), 0) / 100);
        return { note: `Delivered by ${req.deliveryPartner.fullName}`, parts, paid: order.trip && due.length > 1 ? { amount, number: tripNumber(order.parentOrderId) } : undefined };
      }).catch(async (error: unknown) => {
        if (error === mismatch) {
          securityLog(req, "delivery-code-failed", { account: "partner" });
          await wrongCodes.fail(key);
        }
        rethrowUsedReference(error);
      });
      await wrongCodes.clear(key);
      res.json({ message: delivery?.order?.payment?.provider === "paystack" ? "Delivery completed. The customer paid by mobile money: no cash to collect." : "Delivery completed", delivery });
    },
    // Shown on the customer's tracking map while the partner carries the order.
    location: async (req: Request, res: Response) => {
      const { lat, lng } = validate.location(req.body);
      const assignment = await ownAssignment(req);
      requireStatus(assignment, ["Picked Up", "On The Way"], "Location is only shared once you have picked up the order");
      // A reassignment after the read must prevent the previous partner's location from overwriting the new one.
      const updated = await Order.updateOne({
        _id: assignment.order, assignment: assignment._id, deliveryPartner: req.deliveryPartner._id,
        deliveryStatus: { $in: ["Picked Up", "On The Way"] },
      }, { liveLocation: { lat, lng, updatedAt: new Date() } });
      if (!updated.matchedCount) throw new HttpError(409, "This delivery assignment changed");
      res.json({ message: "Location updated" });
    },
  };
}
