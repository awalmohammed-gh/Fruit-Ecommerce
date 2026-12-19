/**
 * Platform review of seller applications (seller onboarding redesign, steps 13–15). Module: seller onboarding.
 * Routes (routes/adminRoutes.ts, behind adminAuth; reading needs vendors:read or vendors:manage, every action and
 * document link needs vendors:manage, and actions share the admin vendor-change rate limit):
 *   GET  /api/admin/seller-applications                     list: ?status=&q=&sort=newest|oldest|name&page=
 *   GET  /api/admin/seller-applications/:id                 the whole application, its completeness and history
 *   GET  /api/admin/seller-applications/:id/documents/:kind a five-minute link to one private document (recorded)
 *   POST /api/admin/seller-applications/:id/start-review    pending → under_review
 *   POST /api/admin/seller-applications/:id/request-changes { sections[], message } → changes_requested
 *   POST /api/admin/seller-applications/:id/reject          { reason } → rejected
 *   POST /api/admin/seller-applications/:id/reopen          rejected → under_review
 *   POST /api/admin/seller-applications/:id/approve         → approved (services/sellerApproval.ts)
 *
 * Every action is a conditional update on the status and revision that were read, inside a transaction with the
 * applicant's in-app notification, so two operators acting at once can't both succeed and a rolled-back action
 * leaves no notice. Each records who acted (operator ID and email), what they did, the reason or sections, and when,
 * in the application's history. Emails to the applicant go out after the commit. Repeating the action an
 * application already reflects (e.g. starting a review twice) changes nothing and returns 200.
 * Drafts are the applicant's private work in progress: they are not listed, counted or reviewable.
 * Security: application IDs are checked as ObjectIds; an operator with only vendors:read sees ID numbers masked and
 * can't open documents. Document links are signed by the server, short-lived, and every opening is recorded.
 */
import type { Request, Response } from "express";
import mongoose from "mongoose";
import { agreementByKey } from "../config/sellerAgreements.js";
import { HttpError } from "../middleware/errors.js";
import { bodyObject, id, text } from "../middleware/validate.js";
import SellerApplication, {
  APPLICATION_TRANSITIONS,
  applicationSections,
  applicationStatuses,
  type ApplicationSection,
  type ApplicationStatus,
} from "../models/SellerApplication.js";
import User from "../models/User.js";
import { createNotification } from "../services/notifications.js";
import {
  applicationProblems,
  documentChecks,
  documentKind,
  maskIdentifier,
  reviewDocumentLink,
  UNSCANNED_VIEW_REASON,
} from "../services/sellerApplication.js";
import { approveApplication } from "../services/sellerApproval.js";
import {
  sellerEmailSettings,
  sendApplicationEmail,
} from "../services/sellerEmails.js";
import { selectableCategories } from "./sellerApplicationController.js";

export const sectionLabels: Record<ApplicationSection, string> = {
  account: "Account information",
  business: "Business information",
  location: "Business address and contact",
  categories: "Product categories",
  verification: "Identity and business verification",
  agreements: "Seller agreements",
};
const PAGE_SIZE = 20;
const listedStatuses = applicationStatuses.filter(
  (status) => status !== "draft",
);
const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const applicationId = (value: unknown) =>
  new mongoose.Types.ObjectId(id(value, "Application ID"));
const canManage = (req: Request) =>
  req.admin.permissions.includes("vendors:manage");
const operatorOf = (req: Request) => ({
  _id: String(req.admin._id),
  email: req.admin.email,
});

/** The admin actions each status allows, for the detail page's buttons. */
function actionsFor(status: ApplicationStatus) {
  const targets = Object.keys(APPLICATION_TRANSITIONS[status]).filter(
    (to) =>
      APPLICATION_TRANSITIONS[status][to as ApplicationStatus] === "admin",
  );
  return targets.map((to) =>
    to === "under_review"
      ? status === "rejected"
        ? "reopen"
        : "start-review"
      : to === "changes_requested"
        ? "request-changes"
        : to === "rejected"
          ? "reject"
          : "approve",
  );
}

type Lean = NonNullable<Awaited<ReturnType<typeof loadApplication>>>;
const loadApplication = (applicationIdValue: mongoose.Types.ObjectId) =>
  SellerApplication.findOne({
    _id: applicationIdValue,
    status: { $ne: "draft" },
  }).lean();

/** The whole application for a reviewer. ID numbers are masked for read-only operators. */
async function detailView(application: Lean, manage: boolean) {
  const [user, categories, checks] = await Promise.all([
    User.findById(application.userId)
      .select("fullName email emailVerifiedAt isActive createdAt")
      .lean(),
    selectableCategories(),
    documentChecks(
      (application.verification?.documents ?? []).map((item) => item.publicId),
    ),
  ]);
  const problems = applicationProblems(application, {
    emailVerified:
      !sellerEmailSettings().email || Boolean(user?.emailVerifiedAt),
    categories: new Set(categories.keys()),
  });
  const { business, location, verification } = application;
  return {
    _id: application._id,
    reference: application.reference,
    status: application.status,
    actions: manage ? actionsFor(application.status) : [],
    submittedAt: application.submittedAt,
    firstSubmittedAt: application.firstSubmittedAt,
    reviewStartedAt: application.reviewStartedAt ?? null,
    approvedAt: application.approvedAt ?? null,
    updatedAt: application.updatedAt,
    vendorId: application.vendorId ?? null,
    replacesEarlierApplication: Boolean(application.replacesVendorId),
    sections: Object.fromEntries(
      applicationSections.map((section) => [
        section,
        {
          label: sectionLabels[section],
          complete: !problems[section],
          problem: problems[section],
        },
      ]),
    ),
    applicant: {
      userId: application.userId,
      fullName: application.account?.fullName ?? "",
      accountName: user?.fullName ?? "",
      email: user?.email ?? application.account?.email ?? "",
      phone: application.account?.phone ?? "",
      emailVerified: Boolean(user?.emailVerifiedAt),
      accountActive: user?.isActive !== false,
      accountCreatedAt: user?.createdAt ?? null,
    },
    business: {
      name: business?.name,
      slug: business?.slug,
      type: business?.type,
      description: business?.description,
      registrationStatus: business?.registrationStatus,
      registrationNumber: business?.registrationNumber,
      tin: business?.tin,
      memberCount: business?.memberCount ?? null,
      logo: business?.logo?.url ?? null,
      cover: business?.cover?.url ?? null,
    },
    location: { ...location },
    categories: {
      primary: application.categories?.primary
        ? {
            slug: application.categories.primary,
            name:
              categories.get(application.categories.primary) ??
              application.categories.primary,
          }
        : null,
      additional: (application.categories?.additional ?? []).map((slug) => ({
        slug,
        name: categories.get(slug) ?? slug,
      })),
    },
    verification: {
      legalName: verification?.legalName,
      idType: verification?.idType,
      idNumber: manage
        ? verification?.idNumber
        : maskIdentifier(verification?.idNumber),
      // check: the malware scan state (approved, pending or rejected); a pending document opens only after a confirmation.
      documents: (verification?.documents ?? []).map(
        ({ kind, publicId, format, name, bytes, uploadedAt }) => ({
          kind,
          format,
          name: name ?? "",
          bytes: bytes ?? 0,
          uploadedAt,
          check: checks.get(publicId) ?? "pending",
        }),
      ),
    },
    agreements: (application.agreements ?? []).map((item) => ({
      ...item,
      title: agreementByKey.get(item.key)?.title ?? item.key,
      current: agreementByKey.get(item.key)?.version === item.version,
    })),
    changeRequest: application.changeRequest ?? null,
    decision: application.decision ?? null,
    history: application.history ?? [],
  };
}

interface Move {
  to: ApplicationStatus;
  action: "review-started" | "changes-requested" | "rejected" | "reopened";
  reason?: string;
  sections?: ApplicationSection[];
  set?: Record<string, unknown>;
  unset?: Record<string, 1>;
  notice: (name: string) => { title: string; message: string };
}

/**
 * Moves an application for a platform operator, with its history entry and the applicant's notification, in one
 * transaction. @returns { application, changed }: changed is false when it already had that status.
 */
async function move(req: Request, move: Move) {
  const applicationIdValue = applicationId(req.params.id);
  const operator = operatorOf(req);
  return mongoose.connection
    .transaction(async (session) => {
      const application = await SellerApplication.findOne({
        _id: applicationIdValue,
        status: { $ne: "draft" },
      })
        .session(session)
        .lean();
      if (!application) throw new HttpError(404, "Application not found");
      if (application.status === move.to && move.action !== "changes-requested")
        return { application, changed: false };
      if (APPLICATION_TRANSITIONS[application.status][move.to] !== "admin")
        throw new HttpError(
          409,
          `An application that is ${application.status.replace("_", " ")} can\u2019t be moved to ${move.to.replace("_", " ")}`,
        );
      const now = new Date();
      const saved = await SellerApplication.findOneAndUpdate(
        {
          _id: application._id,
          status: application.status,
          revision: application.revision,
        },
        {
          $set: { status: move.to, ...move.set },
          $inc: { revision: 1 },
          ...(move.unset ? { $unset: move.unset } : {}),
          $push: {
            history: {
              action: move.action,
              from: application.status,
              to: move.to,
              actor: "admin",
              actorId: operator._id,
              actorEmail: operator.email,
              ...(move.reason ? { reason: move.reason } : {}),
              ...(move.sections ? { sections: move.sections } : {}),
              at: now,
            },
          },
        },
        { session, returnDocument: "after" },
      ).lean();
      if (!saved)
        throw new HttpError(
          409,
          "Another operator changed this application. Reload it and try again.",
        );
      await createNotification(
        {
          audience: "individual",
          recipientAccount: "customer",
          recipient: String(application.userId),
          type: "vendor-application",
          ...move.notice(application.business?.name ?? "Your business"),
          link: "/sell/status",
        },
        session,
      );
      return { application: saved, changed: true };
    })
    .catch((error: { code?: number; keyPattern?: Record<string, unknown> }) => {
      if (error.code === 11000 && error.keyPattern?.slugClaim)
        throw new HttpError(
          409,
          "Another application now holds this shop address, so this one can\u2019t be reopened.",
        );
      throw error;
    });
}

export const adminSellerApplicationController = {
  /**
   * @returns 200 { applications[], counts: { total, pending, under_review, changes_requested, approved, rejected },
   *   page, totalPages, total }. Drafts are never included.
   */
  list: async (req: Request, res: Response) => {
    const requested =
      typeof req.query.status === "string" ? req.query.status : "all";
    const status = listedStatuses.find((item) => item === requested);
    if (!status && requested !== "all")
      throw new HttpError(400, "Choose an application status");
    const q =
      typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
    const sort =
      req.query.sort === "oldest"
        ? ({ submittedAt: 1, _id: 1 } as const)
        : req.query.sort === "name"
          ? ({ "business.name": 1, _id: 1 } as const)
          : ({ submittedAt: -1, _id: -1 } as const);
    const page = Number(req.query.page ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000)
      throw new HttpError(400, "Choose a valid page");
    const pattern = q ? new RegExp(escapeRegex(q), "i") : null;
    const filter = {
      status: status ?? { $ne: "draft" as const },
      ...(pattern
        ? {
            $or: [
              { "business.name": pattern },
              { reference: pattern },
              { "account.email": pattern },
              { "account.fullName": pattern },
            ],
          }
        : {}),
    };
    const [rows, total, grouped] = await Promise.all([
      SellerApplication.find(filter)
        .sort(sort)
        .collation({ locale: "en", strength: 2 })
        .skip((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .select(
          "reference status business.name business.type account.fullName account.email location.city location.region categories.primary submittedAt updatedAt",
        )
        .lean(),
      SellerApplication.countDocuments(filter),
      SellerApplication.aggregate<{ _id: ApplicationStatus; count: number }>([
        { $match: { status: { $ne: "draft" } } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
    ]);
    const counts = Object.fromEntries(
      listedStatuses.map((item) => [
        item,
        grouped.find((row) => row._id === item)?.count ?? 0,
      ]),
    ) as Record<string, number>;
    counts.total = listedStatuses.reduce((sum, item) => sum + counts[item]!, 0);
    res.json({
      applications: rows.map((row) => ({
        _id: row._id,
        reference: row.reference,
        status: row.status,
        businessName: row.business?.name ?? "",
        businessType: row.business?.type ?? "",
        applicantName: row.account?.fullName ?? "",
        applicantEmail: row.account?.email ?? "",
        location: row.location?.city
          ? `${row.location.city}, ${row.location.region}`
          : "",
        primaryCategory: row.categories?.primary ?? "",
        submittedAt: row.submittedAt,
        updatedAt: row.updatedAt,
      })),
      counts,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    });
  },

  /** @returns 200 { application } with completeness, documents (no links), agreements and history. */
  detail: async (req: Request, res: Response) => {
    const application = await loadApplication(applicationId(req.params.id));
    if (!application) throw new HttpError(404, "Application not found");
    res.json({ application: await detailView(application, canManage(req)) });
  },

  /** A five-minute link to one private document; the opening is recorded in the history. @returns 200 { url, expiresAt }. */
  document: async (req: Request, res: Response) => {
    const kind = documentKind(req.params.kind);
    const application = await loadApplication(applicationId(req.params.id));
    const document = application?.verification?.documents?.find(
      (item) => item.kind === kind,
    );
    if (!application || !document)
      throw new HttpError(404, "Document not found");
    const link = await reviewDocumentLink(
      document,
      req.query.unscanned === "accept",
    );
    const operator = operatorOf(req);
    await SellerApplication.updateOne(
      { _id: application._id },
      {
        $push: {
          history: {
            action: "document-viewed",
            actor: "admin",
            actorId: operator._id,
            actorEmail: operator.email,
            documentKind: kind,
            at: new Date(),
            ...(link.scan === "pending" && { reason: UNSCANNED_VIEW_REASON }),
          },
        },
      },
    );
    res.set("Cache-Control", "no-store").json(link);
  },

  startReview: async (req: Request, res: Response) => {
    const { application } = await move(req, {
      to: "under_review",
      action: "review-started",
      set: { reviewStartedAt: new Date() },
      notice: (name) => ({
        title: "Your seller application is under review",
        message: `GreenFarm has started reviewing the application for ${name}.`,
      }),
    });
    res.json({ application: await detailView(application, true) });
  },

  /** body { sections: string[], message } → changes requested; emails the applicant the sections and the message. */
  requestChanges: async (req: Request, res: Response) => {
    bodyObject(req.body);
    const raw = req.body.sections;
    if (
      !Array.isArray(raw) ||
      !raw.length ||
      raw.some(
        (item) => !applicationSections.includes(item as ApplicationSection),
      )
    )
      throw new HttpError(
        400,
        "Choose at least one section that needs changes",
      );
    const sections = applicationSections.filter((section) =>
      raw.includes(section),
    );
    const message = text(req.body, "message", { required: true, max: 1000 });
    if (message.length < 10)
      throw new HttpError(
        400,
        "Explain what the applicant needs to change (at least 10 characters)",
      );
    const operator = operatorOf(req);
    const { application, changed } = await move(req, {
      to: "changes_requested",
      action: "changes-requested",
      reason: message,
      sections,
      set: {
        changeRequest: {
          sections,
          message,
          requestedAt: new Date(),
          requestedBy: operator._id,
          requestedByEmail: operator.email,
        },
      },
      notice: (name) => ({
        title: "Changes requested on your seller application",
        message:
          `GreenFarm needs a few corrections to the application for ${name}: ${message}`.slice(
            0,
            500,
          ),
      }),
    });
    if (changed)
      void sendApplicationEmail(application, "changes-requested", {
        reason: message,
        sections: sections.map((section) => sectionLabels[section]),
      });
    res.json({ application: await detailView(application, true) });
  },

  /** body { reason } → rejected; the reason is required and emailed to the applicant. */
  reject: async (req: Request, res: Response) => {
    bodyObject(req.body);
    const reason = text(req.body, "reason", { required: true, max: 1000 });
    if (reason.length < 10)
      throw new HttpError(
        400,
        "Give the applicant a reason for the decision (at least 10 characters)",
      );
    const operator = operatorOf(req);
    const { application, changed } = await move(req, {
      to: "rejected",
      action: "rejected",
      reason,
      set: {
        decision: {
          outcome: "rejected",
          reason,
          decidedAt: new Date(),
          decidedBy: operator._id,
          decidedByEmail: operator.email,
        },
      },
      // The shop address is free again once the application is turned down.
      unset: { slugClaim: 1, changeRequest: 1 },
      notice: (name) => ({
        title: "Update on your seller application",
        message:
          `GreenFarm couldn\u2019t approve the application for ${name}. Reason: ${reason}`.slice(
            0,
            500,
          ),
      }),
    });
    if (changed) void sendApplicationEmail(application, "rejected", { reason });
    res.json({ application: await detailView(application, true) });
  },

  /** rejected → under_review, claiming the shop address again (409 when someone else holds it now). */
  reopen: async (req: Request, res: Response) => {
    const current = await loadApplication(applicationId(req.params.id));
    const { application } = await move(req, {
      to: "under_review",
      action: "reopened",
      set: { reviewStartedAt: new Date(), slugClaim: current?.business?.slug },
      unset: { decision: 1 },
      notice: (name) => ({
        title: "Your seller application is being reviewed again",
        message: `GreenFarm reopened the application for ${name}.`,
      }),
    });
    res.json({ application: await detailView(application, true) });
  },

  /** Approves and activates the seller (services/sellerApproval.ts). @returns 200 { application, vendor, alreadyApproved }. */
  approve: async (req: Request, res: Response) => {
    const result = await approveApplication(
      applicationId(req.params.id),
      operatorOf(req),
      await selectableCategories(),
    );
    const application = await loadApplication(result.application._id);
    res.json({
      application: await detailView(application!, true),
      vendor: result.vendor,
      alreadyApproved: result.alreadyApproved,
    });
  },
};
