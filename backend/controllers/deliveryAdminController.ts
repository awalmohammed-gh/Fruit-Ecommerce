/**
 * Platform delivery management: delivery partner applications (review, approval, suspension and
 * replacement activation codes), the partner list, assigning a partner to an order and tracking assignments.
 * Module: delivery (platform side). Reached through routes/adminRoutes.ts after adminAuth and the
 * delivery:read or delivery:write platform permission.
 * Delivery staff don't use the Orders page: orders that need a rider are listed here (waiting), and only orders that are
 * or were delivery's work open (order). The cash a rider holds is Finance's; others only see that the limit is reached.
 * Delivery partners belong to the platform, not to vendors, so they can carry any seller's order.
 * Suspending a partner ends their sessions at once (endAllAccess) and returns their open orders to the office. Assigning or inspecting an independent
 * seller's order is written to that vendor's activity log, and pages of cross-vendor assignments are recorded in
 * the security log. The assignment itself is made by services/delivery.ts inside a transaction.
 * What the lists, cards, activity and map read is in services/deliveryList.ts. Giving several orders at once
 * (assignMany) runs the same assignOrder as one order, each in its own transaction.
 */
import mongoose, { type ClientSession } from "mongoose";
import type { Request, Response } from "express";
import DeliveryPartner, {
  APPLICATION_STATUSES,
  TRANSPORT_TYPES,
  type ApplicationStatus,
} from "../models/DeliveryPartner.js";
import DeliveryAssignment from "../models/DeliveryAssignment.js";
import Order from "../models/Order.js";
import * as validate from "../middleware/validate.js";
import { HttpError } from "../middleware/errors.js";
import { present, transaction } from "../services/orders.js";
import VendorActivity, { auditPlatformOrder } from '../models/VendorActivity.js';
import Vendor from "../models/Vendor.js";
import { GREENFARM_VENDOR_ID } from "../config/vendorOwnership.js";
import {
  CAN_DELIVER, TRACKING_GROUPS, deliveryIds, deliveryOverview, lastAttempts, recentActivity, ridersOut, tabCounts, waitingPage, type DeliveryFilters,
} from "../services/deliveryList.js";
import { safeMessage, securityLog } from '../services/securityLog.js';
import {
  applicationRow,
  assignOrder,
  pickupFor,
  pickupPoints,
  takeBackDeliveries,
  workloadFor,
  NO_WORK,
} from "../services/delivery.js";
import { adminOrderView } from "./adminOrderController.js";
import { forStaff, isDeliveryWork } from "../services/staffOrders.js";
import { operatorCan } from "../services/platformOverview.js";
import { hashReference, newReference } from "./deliveryController.js";
import { regions } from "../config/regions.js";
import { endAllAccess } from "../middleware/auth.js";
import type { AppConfig } from "../types.js";
import { atCashLimit, cashHeld, riderPayments } from "../services/riderPayments.js";
import { recordOperation } from "../models/PlatformOperation.js";

const PAGE_SIZE = 15;
/** The most orders one request may give to riders; the page sends more in several. */
const MOST_AT_ONCE = 20;
/** The most events one request may ask for. */
const MOST_EVENTS = 50;
const param = (req: Request, key: string) =>
  typeof req.query[key] === "string" ? (req.query[key] as string).trim() : "";
const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pageOf = (req: Request) =>
  Math.max(1, Number.parseInt(param(req, "page"), 10) || 1);
const limitOf = (req: Request) => {
  const value = param(req, "limit");
  if (!value) return PAGE_SIZE;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new HttpError(400, "Choose between 1 and 100 results");
  return limit;
};
const pagination = (page: number, total: number, limit: number) => ({
  page,
  limit,
  total,
  totalPages: Math.max(1, Math.ceil(total / limit)),
});

// The only status changes management can make to an application.
const REVIEW_STEPS: Record<ApplicationStatus, ApplicationStatus[]> = {
  Pending: ["Approved", "Rejected"],
  Approved: ["Suspended"],
  Suspended: ["Approved"],
  Rejected: [],
};
const REVIEW_MESSAGE: Record<ApplicationStatus, string> = {
  Approved: "approved",
  Rejected: "rejected",
  Suspended: "suspended",
  Pending: "moved back to pending",
};

const PARTNER_FIELDS = "fullName phone email region transportType vehicleType";
const ORDER_FIELDS =
  "number customer.name shippingAddress deliveryInstructions status total isPaid paymentMethod payment.method payment.reference createdAt vendorId trip";

/** The filters of the two lists, from the address. A seller is checked to exist; services/deliveryList.ts checks the rest. */
async function filtersOf(req: Request): Promise<DeliveryFilters> {
  const vendor = param(req, "vendor");
  const vendorId = vendor ? new mongoose.Types.ObjectId(validate.id(vendor, "Vendor ID")) : null;
  if (vendorId && !vendorId.equals(GREENFARM_VENDOR_ID)) {
    if (!await Vendor.exists({ _id: vendorId })) throw new HttpError(404, "Vendor not found");
    // As on the Orders page, looking through one seller's orders is written in that seller's activity.
    await VendorActivity.create({ vendorId, actor: req.admin.email, platformActorId: req.admin._id, action: 'platform-vendor-orders-viewed' });
  }
  return { q: param(req, "q").slice(0, 100), vendorId, area: param(req, "area"), payment: param(req, "payment"), days: param(req, "days") };
}

// Management of delivery partner applications, partners and assignments.
/** Writes in the audit log who gave an order to a rider at the cash limit, and why (security audit GF-07). */
const overLimitLogged = (req: Request, { order, partner }: { order: { number?: unknown }; partner: { _id: unknown; fullName: string } }, reason: string, session: ClientSession) =>
  recordOperation(req.admin, "delivery-over-cash-limit", { kind: "partner", id: String(partner._id), label: partner.fullName }, `#${String(order.number)}`, session, reason);

export function deliveryAdminController(_config: AppConfig) {
  // The operator who made the decision (Phase 17: a delegated admin was recorded as the super admin before).
  const manager = (req: Request) => req.admin.email;
  return {
    applications: async (req: Request, res: Response) => {
      const status = param(req, "status");
      if (status && !APPLICATION_STATUSES.includes(status as ApplicationStatus))
        throw new HttpError(
          400,
          "status must be Pending, Approved, Rejected or Suspended",
        );
      const base: Record<string, unknown> = {};
      const search = param(req, "q").slice(0, 100);
      if (search) {
        const pattern = new RegExp(escapeRegex(search), "i");
        base.$or = [
          { fullName: pattern },
          { email: pattern },
          { phone: pattern },
        ];
      }
      const region = param(req, "region"), transport = param(req, "transport");
      if (region && !regions.includes(region)) throw new HttpError(400, "Choose an area from the list");
      if (transport && !(TRANSPORT_TYPES as readonly string[]).includes(transport)) throw new HttpError(400, "Choose a means of transport from the list");
      if (region) base.region = region;
      if (transport) base.transportType = transport;
      const filter = status ? { ...base, applicationStatus: status } : base;
      const page = pageOf(req);
      const limit = limitOf(req);
      const [rows, total, statusCounts] = await Promise.all([
        DeliveryPartner.find(filter)
          .sort({ createdAt: -1, _id: -1 })
          .skip((page - 1) * limit)
          .limit(limit),
        DeliveryPartner.countDocuments(filter),
        DeliveryPartner.aggregate<{ _id: ApplicationStatus; count: number }>([
          { $match: base },
          { $group: { _id: "$applicationStatus", count: { $sum: 1 } } },
        ]),
      ]);
      const counts = Object.fromEntries(
        APPLICATION_STATUSES.map((name) => [
          name,
          statusCounts.find((row) => row._id === name)?.count ?? 0,
        ]),
      );
      res.json({
        applications: rows.map(applicationRow),
        counts: {
          all: statusCounts.reduce((sum, row) => sum + row.count, 0),
          ...counts,
        },
        pagination: pagination(page, total, limit),
      });
    },
    application: async (req: Request, res: Response) => {
      const partner = await DeliveryPartner.findById(
        validate.id(req.params.id, "Application ID"),
      );
      if (!partner) throw new HttpError(404, "Application not found");
      const workload = (await workloadFor([partner._id])).get(
        String(partner._id),
      ) ?? NO_WORK;
      // Someone turned down earlier who applied again: when, and what they were told.
      const before = partner.previousApplication ? await DeliveryPartner.findById(partner.previousApplication).select("createdAt rejectionReason").lean() : null;
      const { __v: _v, ...fields } = partner.toObject();
      res.json({ application: { ...fields, ...workload, ...(before && { before: { appliedAt: before.createdAt, reason: before.rejectionReason } }) } });
    },
    review: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const status = req.body.status as ApplicationStatus;
      if (!APPLICATION_STATUSES.includes(status))
        throw new HttpError(400, "Choose a valid application status");
      const reason = validate.text(req.body, "reason", { max: 300 });
      const partner = await DeliveryPartner.findById(
        validate.id(req.params.id, "Application ID"),
      ).select("+tokenVersion");
      if (!partner) throw new HttpError(404, "Application not found");
      const current = partner.applicationStatus as ApplicationStatus;
      if (!REVIEW_STEPS[current].includes(status)) {
        throw new HttpError(
          409,
          current === "Rejected"
            ? "This application was rejected. The applicant can submit a new one."
            : `A ${current.toLowerCase()} application can't be ${REVIEW_MESSAGE[status]}`,
        );
      }
      partner.applicationStatus = status;
      if (status === "Approved") {
        partner.approvedAt ??= new Date();
        partner.approvedBy ||= manager(req);
        partner.suspensionReason = "";
        // First approval: they still have to activate. Reactivation restores an account that was already set up.
        partner.isActive = partner.accountActivated;
      }
      if (status === "Rejected") partner.rejectionReason = reason;
      if (status === "Suspended") {
        partner.suspensionReason = reason;
        partner.isActive = false;
        partner.tokenVersion += 1; // ends their dashboard sessions
      }
      const note =
        reason ||
        (current === "Suspended"
          ? "Reactivated"
          : `Application ${REVIEW_MESSAGE[status]}`);
      partner.statusHistory.push({
        status,
        note,
        by: manager(req),
        at: new Date(),
      });
      // Saved only if nobody decided meanwhile: two staff pressing Approve and Reject together can't both count.
      partner.$where = { applicationStatus: current };
      await partner.save().catch((error: unknown) => {
        throw error instanceof mongoose.Error.DocumentNotFoundError
          ? new HttpError(409, "Someone else just decided this application. Reload the page to see it.") : error;
      });
      if (status === "Suspended") await endAllAccess("partner", partner._id);
      await recordOperation(req.admin, "partner-application-reviewed", { kind: "partner", id: String(partner._id), label: partner.fullName }, status);
      // Suspension blocks the partner at once, and what they still hold goes back to the office. That comes second and on
      // its own: a problem with one order must never keep somebody signed in. `openDeliveries` is what stayed behind.
      const returned = status === "Suspended"
        ? await transaction((session) => takeBackDeliveries(partner, session)).catch((error: unknown) => {
            console.error("A suspended rider's deliveries could not be taken back:", safeMessage(error));
            return null;
          })
        : null;
      const openDeliveries =
        status === "Suspended"
          ? await DeliveryAssignment.countDocuments({
              deliveryPartner: partner._id,
              active: true,
            })
          : 0;
      const message =
        current === "Suspended"
          ? `${partner.fullName} reactivated`
          : `${partner.fullName} ${REVIEW_MESSAGE[status]}`;
      res.json({
        message,
        application: applicationRow(partner),
        openDeliveries,
        ...(returned && { returned }),
      });
    },

    // For an approved applicant who lost their reference code: a new code to pass on by phone. The old one stops working.
    activationCode: async (req: Request, res: Response) => {
      const partner = await DeliveryPartner.findById(
        validate.id(req.params.id, "Application ID"),
      );
      if (!partner) throw new HttpError(404, "Application not found");
      if (partner.applicationStatus !== "Approved" || partner.accountActivated)
        throw new HttpError(
          409,
          "Activation codes are only for approved partners who haven't activated yet",
        );
      const reference = newReference();
      partner.referenceHash = hashReference(reference);
      partner.statusHistory.push({
        status: "Approved",
        note: "New activation code issued",
        by: manager(req),
        at: new Date(),
      });
      await partner.save();
      // The code itself is never recorded, only that one was issued and by whom.
      await recordOperation(req.admin, "partner-activation-code-issued", { kind: "partner", id: String(partner._id), label: partner.fullName });
      res.json({ message: "New activation code issued", reference });
    },

    // Approved and suspended partners. available=true: only partners who can take a delivery now, least busy first.
    partners: async (req: Request, res: Response) => {
      const available = param(req, "available") === "true";
      // Only activated, active partners can sign in, so only they can take a delivery.
      const partners = await DeliveryPartner.find(
        available
          ? CAN_DELIVER
          : { applicationStatus: { $in: ["Approved", "Suspended"] } },
      ).sort({ fullName: 1 });
      const ids = partners.map((partner) => partner._id);
      // Whether each is at the cash limit, so staff see it before giving a rider more orders. The amounts are Finance's.
      const finance = operatorCan(req.admin, "finance:read", "finance:write");
      const [workload, held, { cashLimit }] = await Promise.all([workloadFor(ids), cashHeld(ids), riderPayments()]);
      const cash = (partner: (typeof partners)[number]) => held.get(String(partner._id))?.amount ?? 0;
      const rows = partners.map((partner) => ({
        ...applicationRow(partner),
        cashHeld: finance ? cash(partner) : null,
        atCashLimit: atCashLimit(cash(partner), cashLimit),
        ...(workload.get(String(partner._id)) ?? NO_WORK),
      }));
      if (available)
        rows.sort((a, b) => a.activeDeliveries - b.activeDeliveries);
      res.json({ partners: rows, cashLimit: finance ? cashLimit : null });
    },

    /** GET /delivery/overview: the cards, the choices of the filters, and riders and waiting orders per region. */
    overview: async (_req: Request, res: Response) => res.json({ overview: await deliveryOverview() }),
    /** GET /delivery/activity?limit: the latest steps of every delivery, and orders packed for their first rider. */
    activity: async (req: Request, res: Response) => res.json({ events: await recentActivity(Math.min(limitOf(req), MOST_EVENTS)) }),
    /** GET /delivery/map: riders who have an order now, and where each was last seen. Each look is in the security log. */
    map: async (req: Request, res: Response) => {
      const riders = await ridersOut();
      if (riders.length) securityLog(req, 'platform-records-read', { account: 'admin', subject: req.admin._id });
      res.json({ riders });
    },

    /**
     * GET /delivery/orders?issues=&q=&vendor=&area=&payment=&days=&page=&limit= : confirmed orders nobody carries, the
     * oldest first. issues=true: only those a rider could not deliver or turned down. Each says where it is collected
     * and, when it came back, who tried last and why it didn't work.
     */
    waiting: async (req: Request, res: Response) => {
      const page = pageOf(req), limit = limitOf(req), issues = param(req, "issues") === "true", filters = await filtersOf(req);
      const [orders, counts] = await Promise.all([waitingPage(filters, issues, page, limit), tabCounts(filters)]);
      const [points, attempts] = await Promise.all([pickupPoints(orders), lastAttempts(orders)]);
      if (orders.length) securityLog(req, 'platform-records-read', { account: 'admin', subject: req.admin._id });
      res.json({
        orders: orders.map((order) => ({ ...forStaff(present(order, "admin"), req.admin), pickupFrom: pickupFor(points, order), lastAttempt: attempts.get(String(order._id)) ?? null })),
        counts, pagination: pagination(page, issues ? counts.issues! : counts.waiting!, limit),
      });
    },
    /** One order, only if it is or was delivery's work; any other is "not found". */
    order: async (req: Request, res: Response) => {
      const order = await Order.findById(validate.id(req.params.id, "Order ID"));
      if (!order || !await isDeliveryWork(order)) throw new HttpError(404, "Order not found");
      await auditPlatformOrder(order, req.admin, 'platform-order-inspected');
      res.json({ order: forStaff(await adminOrderView(order), req.admin) });
    },

    assign: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const partnerId = validate.id(req.body.partnerId, "Delivery partner");
      const notes = validate.text(req.body, "notes", { max: 500 });
      // Only for a rider at the cash limit (security audit GF-07): why they get the order anyway.
      const cashLimitReason = validate.text(req.body, "cashLimitReason", { max: 300 });
      const { order, partner } = await transaction(async session => {
        const result = await assignOrder(
          validate.id(req.params.id, "Order ID"),
          partnerId,
          notes,
          req.admin.email,
          session,
          cashLimitReason,
        );
        await auditPlatformOrder(result.order, req.admin, 'platform-delivery-assigned', session);
        if (result.overCashLimit) await overLimitLogged(req, result, cashLimitReason, session);
        return result;
      });
      res.json({
        message: `Delivery assigned to ${partner.fullName}`,
        order: forStaff(await adminOrderView(order), req.admin),
      });
    },

    /**
     * POST /delivery/assign { orders: [{ orderId, partnerId }], notes }: gives orders that have no rider to riders, one
     * after another. Each stands on its own: one that can't be given (cancelled meanwhile, a seller hasn't confirmed)
     * is reported and the others still go through. An order that got another rider meanwhile is never taken from them.
     * @returns 200 { given: [orderId], refused: [{ id, reason }] }.
     */
    assignMany: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const notes = validate.text(req.body, "notes", { max: 500 }), { orders: asked } = req.body;
      // One reason for every rider at the cash limit among them (security audit GF-07).
      const cashLimitReason = validate.text(req.body, "cashLimitReason", { max: 300 });
      if (!Array.isArray(asked) || !asked.length || asked.length > MOST_AT_ONCE) throw new HttpError(400, `Choose 1 to ${MOST_AT_ONCE} orders`);
      const wanted = new Map(asked.map((row: { orderId?: unknown; partnerId?: unknown } | null) => [validate.id(row?.orderId, "Order ID"), validate.id(row?.partnerId, "Delivery partner")]));
      const given: string[] = [], refused: { id: string; reason: string }[] = [];
      for (const [id, partnerId] of wanted) {
        try {
          await transaction(async (session) => {
            const now = await Order.findById(id).select("deliveryPartner").session(session).lean();
            // The other parts of one customer's checkout go to the rider together, so this one may already be theirs.
            if (now?.deliveryPartner?.equals(partnerId)) return;
            if (now?.deliveryPartner) throw new HttpError(409, "Another rider was given this order meanwhile");
            const result = await assignOrder(id, partnerId, notes, req.admin.email, session, cashLimitReason);
            await auditPlatformOrder(result.order, req.admin, 'platform-delivery-assigned', session);
            if (result.overCashLimit) await overLimitLogged(req, result, cashLimitReason, session);
          });
          given.push(id);
        } catch (error) {
          // Only the rules' own answers are passed on; a real fault stops here and is answered like any other.
          if (!(error instanceof HttpError)) throw error;
          refused.push({ id, reason: error.message });
        }
      }
      res.json({ given, refused });
    },

    /** GET /delivery/assignments?status=&q=&vendor=&area=&payment=&days=&page=&limit= : deliveries, the newest change first. */
    assignments: async (req: Request, res: Response) => {
      const group = param(req, "status");
      if (group && !Object.hasOwn(TRACKING_GROUPS, group))
        throw new HttpError(400, `status must be one of ${Object.keys(TRACKING_GROUPS).join(", ")}`);
      const page = pageOf(req), limit = limitOf(req), filters = await filtersOf(req);
      const [ids, counts] = await Promise.all([deliveryIds(filters, group, page, limit), tabCounts(filters)]);
      const found = await DeliveryAssignment.find({ _id: { $in: ids } })
        .populate("deliveryPartner", PARTNER_FIELDS)
        .populate<{ order: Pick<InstanceType<typeof Order>, '_id' | 'vendorId'> | null }>("order", ORDER_FIELDS);
      const points = await pickupPoints(found.map((row) => row.order));
      if (found.length) securityLog(req, 'platform-records-read', { account: 'admin', subject: req.admin._id });
      res.json({
        assignments: ids.flatMap((id) => {
          const row = found.find((one) => one._id.equals(id));
          if (!row) return [];
          const { __v: _v, ...fields } = row.toObject();
          return [{ ...fields, pickupFrom: pickupFor(points, row.order) }];
        }),
        counts, pagination: pagination(page, group ? counts[group]! : counts.all!, limit),
      });
    },
    // One delivery with its timeline, plus every earlier attempt on the same order.
    assignment: async (req: Request, res: Response) => {
      const assignment = await DeliveryAssignment.findById(
        validate.id(req.params.id, "Delivery ID"),
      )
        .populate("deliveryPartner", PARTNER_FIELDS)
        .populate<{ order: Pick<InstanceType<typeof Order>, '_id' | 'vendorId'> | null }>(
          "order",
          `${ORDER_FIELDS} items subtotal deliveryFee tax createdAt vendorId`,
        );
      if (!assignment?.order) throw new HttpError(404, "Delivery not found");
      await auditPlatformOrder(assignment.order, req.admin, 'platform-delivery-inspected');
      const attempts = await DeliveryAssignment.find({
        order: assignment.order._id,
      })
        .sort({ assignedAt: 1 })
        .populate("deliveryPartner", "fullName phone");
      const plain = <T extends { toObject: () => Record<string, unknown> }>(
        doc: T,
      ) => {
        const { __v: _v, ...fields } = doc.toObject();
        return fields;
      };
      res.json({
        assignment: plain(assignment),
        attempts: attempts.map(plain),
      });
    },
  };
}
