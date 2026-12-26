/**
 * The platform manages the vendor registry and grants. Vendor members get scoped settings,
 * orders and activity. The routes authenticate first and controllers validate each write.
 * The public directory (browse) and seller profile (profile) need no sign-in; they read through
 * services/publicVendors.ts, which returns only public fields for visible sellers. The directory sends 12 sellers a
 * page by default (the home row sends 4), so its four-, three-, two- and one-column grids fill whole rows.
 *
 * Seller Center Phase C (platform review):
 * - inspect returns the guided application's private details (location, WhatsApp, registration, terms acceptance)
 *   and lists its verification documents by kind, name and size only, never their storage IDs.
 * - document (GET /api/admin/vendors/:vendorId/documents/:kind, vendors:manage) gives a five-minute signed link to one
 *   private document and records who opened which document in the seller's activity log.
 * - status sends the owner an email (services/sellerEmails.ts) after an approval, rejection, suspension or
 *   reinstatement commits; a rejection's notification points to /sell/status (Phase D), where the owner can resubmit.
 * - A suspension needs a reason, and staff choose what happens to orders still at the shop (openOrders "cancel" or
 *   "keep"; audit 2026-12-26 GF-19). Cancelled ones go through the Orders page's own cancel; the admin is told what
 *   is still open, so no order waits for a seller who can no longer act.
 */
import mongoose from "mongoose";
import type { Request, Response } from "express";
import { GREENFARM_VENDOR_ID, vendorData } from "../config/vendorOwnership.js";
import Vendor, {
  vendorSlug,
  reservedVendorSlugs,
} from "../models/Vendor.js";
import VendorActivity from "../models/VendorActivity.js";
import VendorMembership, {
  isVendorRole,
  permissionsByRole,
  vendorPermissions,
  type VendorPermission,
  type VendorRole,
} from "../models/VendorMembership.js";
import Order, { FINAL_STATUSES, type OrderStatus } from "../models/Order.js";
import User from "../models/User.js";
import { HttpError } from "../middleware/errors.js";
import { catalogueCache } from "../middleware/cache.js";
import { pageOffset } from "../middleware/pagination.js";
import { authorizedVendor } from "../middleware/vendorAuth.js";
import { bodyObject, email, id, phone, text } from "../middleware/validate.js";
import { ensureVendorEmailAvailable, vendorRegistrationConflict } from "./vendorOnboardingController.js";
import { createNotification, notifyAdmin } from "../services/notifications.js";
import { cancelAsGreenFarm } from "./adminOrderController.js";
import type { AdminProfile } from "../middleware/auth.js";
import { tellTeamChange, type TeamChange } from "../services/sellerNotices.js";
import { sellerDecision, sendSellerDecision } from "../services/sellerEmails.js";
import { documentChecks, vendorDocumentKind as documentKind, reviewDocumentLink, UNSCANNED_VIEW_REASON } from "../services/sellerApplication.js";
import { browsePublicVendors, publicVendorPage, type VendorDirectoryFilters } from "../services/publicVendors.js";
import { categorySlug } from "../models/Product.js";
import { OPEN_ORDER_STATUSES } from "./vendorOverviewController.js";

// The reserved seller remains under the existing platform admin controls.
function independentVendorId(value: unknown) {
  const vendorId = new mongoose.Types.ObjectId(id(value, "Vendor ID"));
  if (vendorId.equals(GREENFARM_VENDOR_ID))
    throw new HttpError(404, "Vendor not found");
  return vendorId;
}

function profileImage(body: Record<string, unknown>, field: string) {
  const value = text(body, field, { max: 2048 });
  if (!value) return value;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new HttpError(400, "Use an HTTPS address for vendor images");
  }
  if (url.protocol !== "https:" || url.username || url.password)
    throw new HttpError(400, "Use an HTTPS address for vendor images");
  return value;
}

// Use the same projection even when a write loaded the private review subdocument.
function registrySummary(vendor: InstanceType<typeof Vendor>) {
  const { administration: _private, registrationEmail: _claim, commerceRevision: _revision, ...summary } = vendor.toObject();
  return summary;
}

const reviewTransitions: Record<string, readonly string[]> = {
  pending: ['approved', 'rejected'],
  approved: ['suspended'],
  rejected: ['pending'],
  suspended: ['approved'],
};

/** Orders whose goods are still at the seller's shop: nobody can prepare or hand them over once it is suspended. */
const AT_SELLER: OrderStatus[] = ["Pre-ordered", "Order Placed", "Confirmed", "Packed", "Assigned"];
/** What the customer reads when GreenFarm cancels such an order (never the staff's reason, which is for the seller). */
const SELLER_UNAVAILABLE = "the seller can't fulfil orders right now";
const ordersOf = (vendorId: mongoose.Types.ObjectId, statuses: { $in: OrderStatus[] } | { $nin: OrderStatus[] }) =>
  vendorData(vendorId).where({ status: statuses });
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * After a suspension commits: cancels the seller's orders still at the shop when staff chose "cancel", one at a time
 * so one that can't be cancelled (paid, or delivered meanwhile) never stops the others, then tells the admin what is
 * still open (out for delivery, paid or kept) with a link to the seller's Orders tab.
 * @returns how many were cancelled and how many are still open.
 */
async function settleOpenOrders(vendor: { _id: mongoose.Types.ObjectId; name: string }, choice: "cancel" | "keep" | undefined, admin: AdminProfile) {
  let cancelled = 0;
  if (choice === "cancel") {
    const waiting = await Order.find(ordersOf(vendor._id, { $in: AT_SELLER })).select("_id").sort({ createdAt: 1 }).lean();
    for (const { _id } of waiting) {
      const done = await cancelAsGreenFarm(String(_id), admin, SELLER_UNAVAILABLE).then(() => true, (error: unknown) => {
        if (!(error instanceof HttpError)) console.error(`Unable to cancel order ${_id} of a suspended seller:`, error instanceof Error ? error.message : error);
        return false;
      });
      if (done) cancelled += 1;
    }
  }
  const open = await Order.countDocuments(ordersOf(vendor._id, { $nin: FINAL_STATUSES }));
  if (cancelled || open) await notifyAdmin("systemAlerts", {
    title: `${vendor.name} suspended`,
    message: [cancelled && `${plural(cancelled, "order")} cancelled and the customers told.`,
      open && `${plural(open, "order")} still open (out for delivery, paid or kept): finish them on the seller's Orders tab.`].filter(Boolean).join(" "),
    link: `/admin/vendors/${vendor._id}?tab=orders`,
  });
  return { cancelled, open };
}

export const vendorAdminController = {
  /** Platform activity permission exposes an explicitly selected vendor's audit trail. */
  activity: async (req: Request, res: Response) => {
    const vendorId = independentVendorId(req.params.vendorId);
    if (!await Vendor.exists({ _id: vendorId })) throw new HttpError(404, 'Vendor not found');
    const activity = await VendorActivity.find({ vendorId }).sort({ createdAt: -1, _id: -1 }).limit(100).lean();
    res.json({ activity });
  },

  /** A platform operator can inspect the private information required for verification. */
  inspect: async (req: Request, res: Response) => {
    const vendorId = independentVendorId(req.params.vendorId);
    const vendor = await Vendor.findById(vendorId).select(
      "+administration +ownerId +reviewReason",
    );
    if (!vendor) throw new HttpError(404, "Vendor not found");
    await VendorActivity.create({ vendorId, actor: req.admin.email, platformActorId: req.admin._id, action: 'platform-vendor-inspected' });
    const administration = vendor.toObject().administration ?? null;
    // The malware scan state of each document (approved, pending or rejected), and the orders a suspension would
    // leave without a seller (the Profile tab asks what happens to them).
    const [checks, atSeller, open] = await Promise.all([
      documentChecks((administration?.documents ?? []).map((item) => item.publicId)),
      Order.countDocuments(ordersOf(vendorId, { $in: AT_SELLER })),
      Order.countDocuments(ordersOf(vendorId, { $nin: FINAL_STATUSES })),
    ]);
    res.json({
      vendor: registrySummary(vendor),
      openOrders: { atSeller, open },
      administration: administration && {
        ...administration,
        // Kind, name and size only: a document is opened through the signed-link route below.
        documents: (administration.documents ?? []).map(({ kind, publicId, format, name, bytes, uploadedAt }) => ({ kind, format, name, bytes, uploadedAt, check: checks.get(publicId) ?? 'pending' })),
      },
    });
  },

  /**
   * A short-lived link to one of the application's private verification documents.
   * @returns 200 { url, expiresAt } (the link stops working after five minutes). Errors: 404 no such business or
   *   document, 503 file storage not configured. Records a "platform-document-viewed" activity event.
   */
  document: async (req: Request, res: Response) => {
    const vendorId = independentVendorId(req.params.vendorId);
    const kind = documentKind(req.params.kind);
    const vendor = await Vendor.findById(vendorId).select('+administration').lean();
    if (!vendor) throw new HttpError(404, 'Vendor not found');
    const document = vendor.administration?.documents?.find((item) => item.kind === kind);
    if (!document) throw new HttpError(404, 'This application has no such document');
    const link = await reviewDocumentLink(document, req.query.unscanned === 'accept');
    await VendorActivity.create({
      vendorId, actor: req.admin.email, platformActorId: req.admin._id, action: 'platform-document-viewed', documentKind: kind,
      ...(link.scan === 'pending' && { reason: UNSCANNED_VIEW_REASON }),
    });
    res.set('Cache-Control', 'no-store').json(link);
  },

  /** Creates a pending vendor and its audit event together. Approval is a separate action. */
  create: async (req: Request, res: Response) => {
    bodyObject(req.body);
    const slug = text(req.body, "slug", {
      required: true,
      max: 60,
    }).toLowerCase();
    if (slug === "greenfarm" || reservedVendorSlugs.has(slug) || !vendorSlug.test(slug))
      throw new HttpError(400, "Choose an available vendor slug");
    const name = text(
      req.body,
      req.body.businessName === undefined ? "name" : "businessName",
      { required: true, max: 120 },
    );
    const description = text(req.body, "description", { max: 1000 });
    const ownerId =
      req.body.ownerId === undefined
        ? undefined
        : id(req.body.ownerId, "Owner ID");
    const businessEmail =
      req.body.businessEmail === undefined
        ? undefined
        : email({ email: req.body.businessEmail });
    const businessPhone = phone(req.body, false, "businessPhone");
    const whatsapp = phone(req.body, false, "whatsapp");
    const registrationNumber = text(req.body, "registrationNumber", {
      max: 100,
    });
    const registrationCountry = text(req.body, "registrationCountry", {
      max: 2,
    }).toUpperCase();
    if (registrationCountry && !/^[A-Z]{2}$/.test(registrationCountry))
      throw new HttpError(400, "Use a two-letter registration country code");
    const profile = {
      slug,
      name,
      description,
      ownerId,
      registrationEmail: businessEmail,
      logo: profileImage(req.body, "logo"),
      coverImage: profileImage(req.body, "coverImage"),
      location: text(req.body, "location", { max: 120 }),
      businessCategory: text(req.body, "businessCategory", { max: 80 }),
      ...(businessEmail ||
      businessPhone ||
      whatsapp ||
      registrationNumber ||
      registrationCountry
        ? {
            administration: {
              email: businessEmail,
              phone: businessPhone || undefined,
              whatsapp: whatsapp || undefined,
              registrationNumber: registrationNumber || undefined,
              registrationCountry: registrationCountry || undefined,
            },
          }
        : {}),
    };
    const vendor = await mongoose.connection.transaction(async (session) => {
      if (businessEmail) await ensureVendorEmailAvailable(businessEmail, session);
      if (
        ownerId &&
        !(await User.exists({ _id: ownerId, isActive: true }).session(session))
      )
        throw new HttpError(404, "Active owner not found");
      const created = await new Vendor(profile).save({ session });
      if (ownerId)
        await VendorMembership.create(
          [
            {
              vendorId: created._id,
              userId: ownerId,
              role: "owner",
              status: "active",
            },
          ],
          { session },
        );
      await VendorActivity.create(
        [{ vendorId: created._id, actor: req.admin.email, action: "created" }],
        { session },
      );
      return created;
    }).catch(vendorRegistrationConflict);
    res.status(201).json({ vendor: registrySummary(vendor) });
  },

  /** Changes approval while retaining the vendor ID and its records. Idempotent retries emit no extra event. */
  /**
   * PATCH /api/admin/vendors/:vendorId/trust (vendors:manage). Marks a seller as trusted, so its new listings and
   * content edits go live without review, or removes that trust (Phase 10).
   * @param req.body.trusted true or false; req.body.reason why (required, up to 500 characters).
   * Writes: Vendor.trustedSeller and a VendorActivity "trust-changed" event with the operator and reason, together.
   * Listings already waiting for review stay in the queue. Errors: 400 bad input, 404 GreenFarm or an unknown vendor.
   * @returns { vendor: { _id, trustedSeller } }
   */
  trust: async (req: Request, res: Response) => {
    const vendorId = independentVendorId(req.params.vendorId);
    bodyObject(req.body);
    const trusted = req.body.trusted;
    if (typeof trusted !== "boolean") throw new HttpError(400, "Choose whether to trust this seller");
    const reason = text(req.body, "reason", { max: 500 });
    if (!reason) throw new HttpError(400, "Give a reason for this change");
    const vendor = await mongoose.connection.transaction(async (session) => {
      const found = await Vendor.findById(vendorId).select("trustedSeller").session(session);
      if (!found) throw new HttpError(404, "Vendor not found");
      if (found.trustedSeller === trusted) return found;
      found.trustedSeller = trusted;
      await found.save({ session });
      await VendorActivity.create([{
        vendorId, actor: req.admin.email, platformActorId: req.admin._id, action: "trust-changed", trusted, reason,
      }], { session });
      return found;
    });
    res.json({ vendor: { _id: vendor._id, trustedSeller: vendor.trustedSeller } });
  },

  status: async (req: Request, res: Response) => {
    const vendorId = independentVendorId(req.params.vendorId);
    bodyObject(req.body);
    const { status, operationalStatus, verificationStatus, openOrders } = req.body;
    if (status !== undefined && status !== "pending" && status !== "approved" && status !== "suspended" && status !== "rejected")
      throw new HttpError(400, "Choose a valid application status");
    if (openOrders !== undefined && openOrders !== "cancel" && openOrders !== "keep")
      throw new HttpError(400, "Choose to cancel or keep the open orders");
    const reason = text(req.body, 'reason', { required: status === 'rejected' || status === 'suspended', max: 500 });
    if (
      operationalStatus !== undefined &&
      operationalStatus !== "active" &&
      operationalStatus !== "paused"
    )
      throw new HttpError(400, "Choose active or paused");
    if (
      verificationStatus !== undefined &&
      verificationStatus !== "unverified" &&
      verificationStatus !== "verified" &&
      verificationStatus !== "rejected"
    )
      throw new HttpError(400, "Choose a valid verification status");
    if (
      status === undefined &&
      operationalStatus === undefined &&
      verificationStatus === undefined
    )
      throw new HttpError(400, "Choose a vendor status to update");
    let decision: ReturnType<typeof sellerDecision> = null;
    let suspended = false;
    const vendor = await mongoose.connection.transaction(async (session) => {
      decision = null;
      suspended = false;
      const found = await Vendor.findById(vendorId)
        .select("+administration +ownerId +reviewReason +registrationEmail")
        .session(session);
      if (!found) throw new HttpError(404, "Vendor not found");
      const statusChanged = status !== undefined && status !== found.status;
      if (statusChanged) decision = sellerDecision(found.status, status);
      if (statusChanged && !reviewTransitions[found.status]?.includes(status))
        throw new HttpError(409, 'This application cannot move to that status');
      if (statusChanged && status === "suspended") {
        suspended = true;
        // Counted inside the transaction, so an order placed a moment ago is part of the choice.
        const waiting = await Order.countDocuments(ordersOf(vendorId, { $in: AT_SELLER })).session(session);
        if (waiting && !openOrders) throw new HttpError(409,
          `This seller has ${plural(waiting, "open order")} still at their shop. Choose whether to cancel ${waiting === 1 ? "it" : "them"} or keep ${waiting === 1 ? "it" : "them"} for GreenFarm staff to finish.`);
      }
      const changedVerification =
        verificationStatus !== undefined &&
        (found.administration?.verificationStatus ?? "unverified") !==
          verificationStatus;
      if (statusChanged) {
        found.status = status;
        found.reviewReason = reason;
      }
      if (operationalStatus) found.operationalStatus = operationalStatus;
      if (changedVerification) {
        found.set("administration.verificationStatus", verificationStatus);
        found.set("administration.reviewedAt", new Date());
        found.set("administration.reviewedBy", req.admin.email);
      }
      if (found.isModified()) {
        await found.save({ session });
        await VendorActivity.create(
          [
            {
              vendorId,
              actor: req.admin.email,
              // Phase 10 step 6: the operator's account ID and the stated reason, for the moderation log.
              platformActorId: req.admin._id,
              action: "status-changed",
              status: found.status,
              operationalStatus: found.operationalStatus,
              ...(statusChanged && reason ? { reason } : {}),
              ...(changedVerification ? { verificationStatus } : {}),
            },
          ],
          { session },
        );
        if (statusChanged && found.selfService && found.ownerId) {
          await createNotification({
            audience: 'individual', recipientAccount: 'customer', recipient: String(found.ownerId),
            type: 'vendor-application', title: 'Seller application updated',
            message: `${found.name} is now ${found.status === 'pending' ? 'pending review' : found.status}.${reason ? ` Note: ${reason}` : ''}`.slice(0, 500),
            // Under review or turned down: the Seller Center status page (with the note and a resubmit button).
            link: found.status === 'rejected' || found.status === 'pending' ? '/sell/status' : `/seller/${found.slug}`,
          }, session);
        }
      }
      return found;
    });
    // After the commit: tell a self-service owner by email. A failure is logged and never undoes the decision.
    if (decision && vendor.selfService) void sendSellerDecision(vendor, decision, reason);
    const orders = suspended ? await settleOpenOrders(vendor, openOrders, req.admin) : null;
    res.json({ vendor: registrySummary(vendor), ...(orders && { openOrders: orders }) });
  },

  /**
   * Grants or revokes a single user's access. The unique pair prevents duplicate grants. Staff can't give their own
   * account access, and the business is told about every change (security audit GF-06).
   */
  membership: async (req: Request, res: Response) => {
    const vendorId = independentVendorId(req.params.vendorId);
    const userId = new mongoose.Types.ObjectId(
      id(req.params.userId, "User ID"),
    );
    const active = req.body?.active;
    if (typeof active !== "boolean")
      throw new HttpError(400, "Choose whether access is active");
    const { role, permissions } = req.body;
    if (role !== undefined && (!isVendorRole(role) || role === "owner"))
      throw new HttpError(400, "Choose a staff role");
    if (
      permissions !== undefined &&
      (!Array.isArray(permissions) ||
        permissions.length > vendorPermissions.length)
    )
      throw new HttpError(400, "Choose a valid list of permissions");
    const member = await User.findById(userId).select("fullName email").lean();
    if (active && member && member.email.trim().toLowerCase() === req.admin.email.trim().toLowerCase())
      throw new HttpError(403, "Someone else has to give your own account access to a seller's team", {}, "Own seller team grant");
    // What changed, set inside the transaction and told to the business after it commits.
    const saved: { change?: { kind: TeamChange; role: VendorRole } } = {};
    const membership = await mongoose.connection.transaction(
      async (session) => {
        if (!(await Vendor.exists({ _id: vendorId }).session(session)))
          throw new HttpError(404, "Vendor not found");
        if (
          active &&
          !(await User.exists({ _id: userId, isActive: true }).session(session))
        )
          throw new HttpError(404, "Active user not found");
        const filter = { vendorId, userId };
        const existing =
          await VendorMembership.findOne(filter).session(session);
        if (existing?.role === "owner")
          throw new HttpError(
            409,
            "An owner cannot be changed through a staff grant",
          );
        if (!existing && !active) return null;
        const wasActive = existing?.active === true;
        const grant = existing ?? new VendorMembership(filter);
        const nextRole = role ?? grant.role ?? "manager";
        if (!isVendorRole(nextRole))
          throw new HttpError(400, "Choose a valid staff role");
        if (permissions !== undefined) {
          const allowed: readonly VendorPermission[] =
            permissionsByRole[nextRole];
          const requested: unknown[] = permissions;
          const selected = requested.filter(
            (permission): permission is VendorPermission =>
              typeof permission === "string" &&
              allowed.includes(permission as VendorPermission),
          );
          if (selected.length !== requested.length)
            throw new HttpError(
              400,
              "Permissions must be allowed by the staff role",
            );
          grant.permissions = [...new Set(selected)];
        } else if (role && role !== grant.role)
          grant.set("permissions", undefined);
        grant.role = nextRole;
        grant.status = active ? "active" : "revoked";
        grant.active = active;
        if (!grant.isNew && !grant.isModified()) return grant;
        await grant.save({ session });
        saved.change = { kind: !active ? "member-revoked" : wasActive ? "member-updated" : "member-granted", role: nextRole };
        await VendorActivity.create(
          [{ vendorId, actor: req.admin.email, action: saved.change.kind, targetUserId: userId }],
          { session },
        );
        return grant;
      },
    );
    // After the commit: the business hears about it in Seller Center and by email. A mail problem never undoes it.
    if (saved.change && member) void tellTeamChange(vendorId, member, saved.change.kind, saved.change.role);
    if (!membership) return void res.json({ membership: null });
    const { invitation: _private, ...summary } = membership.toObject();
    res.json({ membership: summary });
  },
};

export const vendorController = {
  /**
   * GET /api/vendors/:vendorSlug/profile (public, no sign-in). Returns the seller's public business profile and the
   * categories it lists in, for the profile page. Private registry fields never enter the response projection.
   * 404 for an unknown slug and for a hidden seller alike, so hidden sellers can't be detected.
   */
  profile: async (req: Request, res: Response) => {
    const slug = req.params.vendorSlug;
    const page = typeof slug === 'string' ? await publicVendorPage(slug) : undefined;
    if (!page) throw new HttpError(404, "Vendor not found");
    res.json(page);
  },

  /** Serves public vendor cards, with optional filters for the marketplace directory. */
  browse: async (req: Request, res: Response) => {
    const value = (key: string, fallback: number, max: number) => {
      const number = Number(req.query[key] ?? fallback);
      if (!Number.isSafeInteger(number) || number < 1) throw new HttpError(400, 'Choose a valid page and limit');
      return Math.min(number, max);
    };
    const name = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const page = value('page', 1, 5000);
    const home = req.query.view === 'home';
    const directory = req.query.view === 'directory';
    const limit = home ? value('limit', 4, 4) : value('limit', 12, 24);
    pageOffset(page, limit); // public, so its depth is capped (Phase 18, middleware/pagination.ts)
    const { category, location, minRating, sort } = req.query;
    const rating = typeof minRating === 'string' ? Number(minRating) : 0;
    const filters: VendorDirectoryFilters = {
      category: typeof category === 'string' && category.length <= 60 && categorySlug.test(category) ? category : '',
      location: typeof location === 'string' ? location.trim().slice(0, 120) : '',
      minRating: Number.isFinite(rating) && rating >= 0 && rating <= 5 ? rating : 0,
      sort: sort === 'rating' || sort === 'name' || sort === 'newest' ? sort : 'recommended',
    };
    const result = await browsePublicVendors({
      page, limit, name, independent: req.query.independent === 'true', home,
      ...(directory && { directory: filters }),
    });
    // The directory is shared by everyone; a search by name stays live (middleware/cache.ts catalogueCache).
    if (!name) catalogueCache(res);
    res.json(result);
  },

  /**
   * GET /api/vendors/:slug/orders and /history (also for a suspended business). Newest first, 50 per page, with
   * ?before=<order id> as the cursor and an optional ?stage= (Phase 9): needs-action (placed or confirmed, waiting on
   * the seller), in-progress (not delivered or cancelled), preorders (waiting for goods), completed, cancelled.
   * Only operational fields leave here: no customer identity, address or delivery code. 400 for an unknown stage.
   */
  orders: async (req: Request, res: Response) => {
    const { data } = authorizedVendor(req);
    const stages: Record<string, object> = {
      "needs-action": { status: { $in: ["Order Placed", "Confirmed"] } },
      "in-progress": { status: { $in: OPEN_ORDER_STATUSES } },
      preorders: { status: "Pre-ordered" },
      completed: { status: "Delivered" },
      cancelled: { status: "Cancelled" },
    };
    const stage = typeof req.query.stage === "string" && req.query.stage !== "all" ? req.query.stage : "";
    if (stage && !Object.hasOwn(stages, stage)) throw new HttpError(400, "Choose a valid order stage");
    const before =
      req.query.before === undefined
        ? {}
        : {
            _id: {
              $lt: new mongoose.Types.ObjectId(
                id(req.query.before, "Order cursor"),
              ),
            },
          };
    const orders = await Order.find(data.where({ ...(stage ? stages[stage] : {}), ...before }))
      .sort({ _id: -1 })
      .limit(50)
      .select(
        "number items status fulfilment deliveryStatus subtotal tax deliveryFee total isPaid createdAt",
      )
      .lean();
    res.json({
      orders,
      nextCursor: orders.length === 50 ? orders.at(-1)!._id : null,
    });
  },

  settings: async (req: Request, res: Response) => {
    const { lowStockThreshold } = authorizedVendor(req);
    res.json({ settings: { lowStockThreshold } });
  },

  /** Updates only the vendor's own inventory threshold, with an approval check on the write. */
  updateSettings: async (req: Request, res: Response) => {
    const { id: vendorId, data } = authorizedVendor(req);
    const lowStockThreshold = req.body?.lowStockThreshold;
    if (
      !Number.isInteger(lowStockThreshold) ||
      lowStockThreshold < 1 ||
      lowStockThreshold > 100000
    )
      throw new HttpError(
        400,
        "Enter a whole stock threshold from 1 to 100000",
      );
    const vendor = await mongoose.connection.transaction(async (session) => {
      const found = await Vendor.findOne({ _id: vendorId, status: "approved" })
        .select("lowStockThreshold")
        .session(session);
      if (!found) throw new HttpError(404, "Vendor not found");
      if (found.lowStockThreshold !== lowStockThreshold) {
        found.lowStockThreshold = lowStockThreshold;
        await found.save({ session });
        await VendorActivity.create(
          [
            data.insert({
              actor: String(req.user._id),
              action: "settings-updated",
            }),
          ],
          { session },
        );
      }
      return found;
    });
    res.json({ settings: { lowStockThreshold: vendor.lowStockThreshold } });
  },

  /** Projects recent vendor events to their action, status, GreenFarm's stated reason (Phase 10) and timestamp. */
  activity: async (req: Request, res: Response) => {
    const activity = await VendorActivity.find(authorizedVendor(req).data.where({}))
      .sort({ createdAt: -1, _id: -1 })
      .limit(50)
      .select(
        "action status operationalStatus moderationStatus reason trusted targetProductId createdAt",
      )
      .lean();
    res.json({ activity });
  },
};
