/**
 * A seller application, from the first saved step to GreenFarm's decision (seller onboarding redesign).
 * Module: seller onboarding. Replaces models/SellerApplicationDraft.ts: a draft is now an application whose status is
 * "draft". Written by controllers/sellerApplicationController.ts (the applicant), adminSellerApplicationController.ts
 * (platform review) and services/sellerApproval.ts (approval creates the vendor).
 *
 * Lifecycle (APPLICATION_TRANSITIONS below; only the backend moves an application):
 *   draft ──submit──▶ pending ──start review──▶ under_review
 *   pending | under_review ──▶ approved | changes_requested | rejected   (platform admin)
 *   changes_requested ──resubmit──▶ pending                               (applicant)
 *   rejected ──reopen──▶ under_review                                     (platform admin)
 * Approved is final. Suspension and reinstatement after approval belong to the vendor (Vendor.status), never here.
 *
 * Sections (one subdocument each, saved step by step): account, business, location (address and contact),
 * categories, verification and agreements. The values are what the applicant saved; the full checks run on every
 * "Continue", on submission and again on approval (services/sellerApplication.ts).
 *
 * Security and isolation:
 * - One application per user (unique userId), always found by the session's user ID, never by an ID from the request.
 * - Verification documents are private Cloudinary assets: only their storage ID is kept, and admins get short-lived
 *   signed links. The emailed code that confirms the applicant's email is stored only as an HMAC and is excluded
 *   from queries (select: false).
 * - slugClaim holds the shop address while an application waits for a decision, so two applicants can never be
 *   approved with the same address (unique partial index). It is cleared on rejection and on approval (the vendor's
 *   own unique slug then holds it).
 * - Drafts expire 60 days after their last save (TTL on expiresAt, which only drafts have).
 */
import mongoose, { type InferSchemaType } from 'mongoose';
import { verificationDocument } from './Vendor.js';

export const applicationStatuses = ['draft', 'pending', 'under_review', 'changes_requested', 'approved', 'rejected'] as const;
export type ApplicationStatus = typeof applicationStatuses[number];
export const businessTypes = ['individual', 'sole_proprietorship', 'registered_company', 'partnership', 'cooperative'] as const;
export const registrationStatuses = ['registered', 'not_registered', 'in_progress'] as const;
export const operationTypes = ['physical_shop', 'warehouse', 'farm', 'home', 'online'] as const;
export const idTypes = ['ghana_card', 'passport', 'drivers_licence', 'voter_id'] as const;
/** The documents an application can hold, one file of each kind. */
export const applicationDocumentKinds = ['id-front', 'id-back', 'business-certificate', 'other'] as const;
/** The editable sections, in step order. Step 7 is the review page. */
export const applicationSections = ['account', 'business', 'location', 'categories', 'verification', 'agreements'] as const;
export type ApplicationSection = typeof applicationSections[number];
export const REVIEW_STEP = applicationSections.length + 1;
export const DRAFT_DAYS = 60;
export const draftExpiry = () => new Date(Date.now() + DRAFT_DAYS * 24 * 60 * 60 * 1000);

type Actor = 'applicant' | 'admin';
/**
 * Who may move an application from one status to another. Anything not listed is refused (409), so a decided
 * application can't be decided again and an applicant can never approve or reopen their own application.
 */
export const APPLICATION_TRANSITIONS: Record<ApplicationStatus, Partial<Record<ApplicationStatus, Actor>>> = {
  draft: { pending: 'applicant' },
  pending: { under_review: 'admin', approved: 'admin', changes_requested: 'admin', rejected: 'admin' },
  under_review: { approved: 'admin', changes_requested: 'admin', rejected: 'admin' },
  changes_requested: { pending: 'applicant' },
  rejected: { under_review: 'admin' },
  approved: {},
};
export const canMoveApplication = (from: ApplicationStatus, to: ApplicationStatus, actor: Actor) =>
  APPLICATION_TRANSITIONS[from]?.[to] === actor;
/** Statuses that hold the shop address (slugClaim) while GreenFarm decides. */
export const claimingStatuses: readonly ApplicationStatus[] = ['pending', 'under_review', 'changes_requested'];

const text = (maxlength: number) => ({ type: String, trim: true, default: '', maxlength });
// An uploaded public picture: its address and the storage provider's asset ID (to replace or delete it later).
const asset = new mongoose.Schema({
  url: { type: String, required: true, maxlength: 2048 },
  publicId: { type: String, maxlength: 300, default: '' },
}, { _id: false });

const historyEntry = new mongoose.Schema({
  action: {
    type: String, required: true,
    enum: ['created', 'submitted', 'resubmitted', 'review-started', 'changes-requested', 'approved', 'rejected', 'reopened', 'document-viewed'],
  },
  from: { type: String, enum: applicationStatuses },
  to: { type: String, enum: applicationStatuses },
  actor: { type: String, enum: ['applicant', 'admin'], required: true },
  // A user ID for the applicant, the operator's account ID (or the root admin's fixed ID) for GreenFarm.
  actorId: { type: String, maxlength: 40 },
  actorEmail: { type: String, maxlength: 254 },
  reason: { type: String, maxlength: 1000 },
  sections: { type: [String], default: undefined },
  documentKind: { type: String, enum: applicationDocumentKinds },
  at: { type: Date, required: true },
}, { _id: false });

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, immutable: true },
  // Given on first submission, e.g. GFS-2026-7KQ4XM; the applicant quotes it to support.
  reference: { type: String, maxlength: 20 },
  status: { type: String, enum: applicationStatuses, default: 'draft', required: true },
  // The step the applicant last saved (1–7), to resume there.
  step: { type: Number, min: 1, max: REVIEW_STEP, default: 1 },
  account: { fullName: text(100), email: { ...text(254), lowercase: true }, phone: text(25) },
  business: {
    name: text(120), slug: { ...text(60), lowercase: true }, type: { type: String, enum: [...businessTypes, ''], default: '' },
    description: text(1000), registrationStatus: { type: String, enum: [...registrationStatuses, ''], default: '' },
    registrationNumber: text(100), tin: { ...text(20), uppercase: true },
    // Partners in a partnership, members of a cooperative.
    memberCount: { type: Number, min: 0, max: 100000 },
    logo: { type: asset, default: undefined }, cover: { type: asset, default: undefined },
  },
  location: {
    country: { type: String, enum: ['GH'], default: 'GH' }, region: text(40), city: text(70), address: text(200),
    digitalAddress: { ...text(20), uppercase: true }, operationType: { type: String, enum: [...operationTypes, ''], default: '' },
    pickupNotes: text(300), businessPhone: text(25), whatsapp: text(25), businessEmail: { ...text(254), lowercase: true },
    alternativePhone: text(25),
  },
  categories: {
    primary: text(60),
    additional: { type: [{ type: String, trim: true, maxlength: 60 }], default: [] },
  },
  verification: {
    legalName: text(120), idType: { type: String, enum: [...idTypes, ''], default: '' }, idNumber: { ...text(30), uppercase: true },
    documents: { type: [verificationDocument], default: [] },
  },
  agreements: {
    type: [new mongoose.Schema({
      key: { type: String, required: true, maxlength: 40 }, version: { type: String, required: true, maxlength: 20 },
      acceptedAt: { type: Date, required: true },
    }, { _id: false })],
    default: [],
  },
  // The open request for corrections: which sections, and what GreenFarm asked for.
  changeRequest: {
    type: new mongoose.Schema({
      sections: { type: [{ type: String, enum: applicationSections }], required: true },
      message: { type: String, required: true, maxlength: 1000 },
      requestedAt: { type: Date, required: true },
      requestedBy: { type: String, maxlength: 40 },
      requestedByEmail: { type: String, maxlength: 254 },
    }, { _id: false }),
    default: undefined,
  },
  // The final decision (approval or rejection) and who made it.
  decision: {
    type: new mongoose.Schema({
      outcome: { type: String, enum: ['approved', 'rejected'], required: true },
      reason: { type: String, maxlength: 1000 },
      decidedAt: { type: Date, required: true },
      decidedBy: { type: String, maxlength: 40 },
      decidedByEmail: { type: String, maxlength: 254 },
    }, { _id: false }),
    default: undefined,
  },
  history: { type: [historyEntry], default: [] },
  slugClaim: { type: String, maxlength: 60 },
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor' },
  // A business turned down before this redesign that this application replaces: approval updates that vendor in
  // place (its shop address is kept) instead of creating a second one.
  replacesVendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor' },
  firstSubmittedAt: Date,
  submittedAt: Date,
  reviewStartedAt: Date,
  approvedAt: Date,
  // The code that confirms the applicant's email address (account step). Stored as an HMAC only.
  emailCode: {
    type: new mongoose.Schema({
      hash: { type: String, required: true }, email: { type: String, required: true },
      expiresAt: { type: Date, required: true }, sentAt: { type: Date, required: true },
      attempts: { type: Number, default: 0 },
    }, { _id: false }),
    select: false, default: undefined,
  },
  expiresAt: Date,
  // Raised by every admin decision and approval, so two operators acting at once conflict instead of both winning.
  revision: { type: Number, default: 0 },
}, { timestamps: true, versionKey: false });

schema.index({ reference: 1 }, { unique: true, partialFilterExpression: { reference: { $type: 'string' } } });
schema.index({ slugClaim: 1 }, { unique: true, partialFilterExpression: { slugClaim: { $type: 'string' } } });
schema.index({ vendorId: 1 }, { unique: true, partialFilterExpression: { vendorId: { $type: 'objectId' } } });
schema.index({ status: 1, submittedAt: -1, _id: -1 }); // admin queue by status, newest first
// Live changes (services/liveChanges.ts): the newest change to a submitted application (drafts left out by status). Each check is read from the index alone.
schema.index({ status: 1, updatedAt: -1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type SellerApplicationRecord = InferSchemaType<typeof schema> & { _id: mongoose.Types.ObjectId; createdAt: Date; updatedAt: Date };
export default mongoose.model('SellerApplication', schema);
