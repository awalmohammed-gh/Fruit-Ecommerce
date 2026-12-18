/**
 * The guided seller application's working endpoints (Seller Center Phase B). Module: seller onboarding.
 * Routes (routes/vendorRoutes.ts, all behind customerAuth and per-account rate limits):
 *   GET    /api/vendors/application/draft            the saved draft, if any, and the user's existing application
 *   PUT    /api/vendors/application/draft            saves what the applicant has typed so far (and the step)
 *   DELETE /api/vendors/application/draft            discards the draft and its uploaded documents ("start over")
 *   GET    /api/vendors/application/slug?slug=       whether a shop address can be used
 *   POST   /api/vendors/application/logo             uploads the business logo (public picture), returns its URL
 *   POST   /api/vendors/application/documents?kind=  uploads a verification document to private storage
 *   DELETE /api/vendors/application/documents/:kind  removes one
 *   GET    /api/vendors/application/status           where the application stands, with its history (Phase D)
 * Submitting the application is POST /api/vendors/apply (vendorOnboardingController.apply), which takes the
 * documents from this draft.
 *
 * Depends on models/SellerApplicationDraft.ts, models/Vendor.ts and services/sellerApplication.ts.
 * Security: the draft is found by the signed-in user's ID from the session, never by an ID in the request, so one
 * applicant can never read or change another's. Upload folders are named after that same ID. Verification documents
 * go to private ("authenticated") storage and the API never returns a link to them, only their kind, name and size.
 * A user who has already applied (owns a business, or their email is its registration email) cannot change a
 * draft or upload, so a submitted application can't gain files afterwards (409).
 * Seller Center Phase C: the exception is the owner of a rejected self-service application, who may update it and
 * resubmit. Their first GET of the draft creates one from the business record (details and documents), so the form
 * opens filled in. A stored document still listed on a business record is never deleted from storage when it is
 * removed from or replaced in a draft (deleteUnreferenced); it goes only once the resubmission replaces it.
 */
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Types } from 'mongoose';
import cloudinary from '../config/cloudinary.js';
import { HttpError } from '../middleware/errors.js';
import { documentUpload } from '../middleware/multer.js';
import { bodyObject } from '../middleware/validate.js';
import SellerApplicationDraft, { draftExpiry, draftFields, type DraftField } from '../models/SellerApplicationDraft.js';
import Vendor from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import { isDeclaredImage, uploadImage } from '../services/images.js';
import {
  applicationFields, checkedDocument, deletePrivateDocument, documentKind, uploadPrivateDocument, usableSlug,
} from '../services/sellerApplication.js';

type SavedDocument = { kind: string; publicId: string; format: string; name?: string | null; bytes?: number | null; uploadedAt: Date };
type DraftRecord = {
  step?: number | null; data?: Partial<Record<DraftField, string | null>> | null; documents?: SavedDocument[] | null;
  expiresAt: Date; updatedAt?: Date;
};

/** The draft as the form sees it: every field present (empty when not filled in), documents without storage IDs. */
function draftView(draft: DraftRecord | null) {
  if (!draft) return null;
  const data = Object.fromEntries(draftFields.map((key) => [key, draft.data?.[key] ?? ''])) as Record<DraftField, string>;
  return {
    step: draft.step ?? 1, data, expiresAt: draft.expiresAt, updatedAt: draft.updatedAt,
    documents: (draft.documents ?? []).map(documentView),
  };
}
const documentView = ({ kind, format, name, bytes, uploadedAt }: SavedDocument) => ({ kind, format, name: name ?? '', bytes: bytes ?? 0, uploadedAt });

/**
 * The business this user already applied with, if any: one they own, or one registered with their email
 * (the registration email is unique, so a second application would be refused anyway).
 */
export function existingApplication(user: Request['user']) {
  return Vendor.findOne({ $or: [{ ownerId: user._id }, { registrationEmail: user.email }] })
    .select('slug name status selfService +ownerId +reviewReason').lean();
}
type Existing = NonNullable<Awaited<ReturnType<typeof existingApplication>>>;

/** True when this user owns the application and it was rejected: they may update it and send it back. */
export const canResubmit = (application: Existing, user: Request['user']) =>
  application.status === 'rejected' && application.selfService === true && String(application.ownerId) === String(user._id);

/** What the applicant sees of their existing application. GreenFarm's note only goes to the owner. */
function applicationView(application: Existing, user: Request['user']) {
  const owner = String(application.ownerId) === String(user._id);
  return {
    slug: application.slug, name: application.name, status: application.status,
    ...(owner && application.reviewReason ? { reviewReason: application.reviewReason } : {}),
    canResubmit: canResubmit(application, user),
  };
}

async function refuseIfApplied(req: Request) {
  const application = await existingApplication(req.user);
  if (application && !canResubmit(application, req.user)) throw new HttpError(409, 'You have already applied. Track your application in Seller Center.');
}

/**
 * Deletes stored documents that no business record lists any more. Documents copied from a rejected application into
 * its draft stay until a resubmission replaces them, so abandoning the edit never loses the submitted files.
 */
export async function deleteUnreferenced(publicIds: string[]) {
  if (!publicIds.length) return;
  const vendors = await Vendor.find({ 'administration.documents.publicId': { $in: publicIds } }).select('+administration').lean();
  const used = new Set(vendors.flatMap((vendor) => vendor.administration?.documents?.map((item) => item.publicId) ?? []));
  await Promise.all(publicIds.filter((publicId) => !used.has(publicId)).map(deletePrivateDocument));
}

/** A draft made from a rejected application, so the owner edits what they sent rather than starting again. */
async function draftFromApplication(userId: Request['user']['_id'], vendorId: unknown) {
  const vendor = await Vendor.findById(vendorId).select('+administration').lean();
  if (!vendor) return null;
  const admin = vendor.administration;
  const data: Record<DraftField, string> = {
    businessName: vendor.name, slug: vendor.slug, businessCategory: vendor.businessCategory ?? '', description: vendor.description ?? '',
    businessPhone: admin?.phone ?? '', whatsapp: admin?.whatsapp ?? '', registrationNumber: admin?.registrationNumber ?? '',
    logo: vendor.logo ?? '', region: admin?.region ?? '', city: admin?.city ?? '', address: admin?.address ?? '',
    digitalAddress: admin?.digitalAddress ?? '', pickupNotes: admin?.pickupNotes ?? '',
  };
  try {
    return await SellerApplicationDraft.findOneAndUpdate({ userId },
      { $setOnInsert: { step: 2, data, documents: admin?.documents ?? [], expiresAt: draftExpiry() } },
      { upsert: true, returnDocument: 'after' }).lean();
  } catch (error) {
    // Two first visits at once: the other request created it.
    if ((error as { code?: number }).code === 11000) return SellerApplicationDraft.findOne({ userId }).lean();
    throw error;
  }
}

/** A file name to show admins: no control characters, at most 120 characters. */
const displayName = (value: string) => value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120);

/** Parses one document upload; a file over 4 MB gets a message about documents, not about 2 MB images. */
export const documentFile: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
  documentUpload.single('document')(req, res, (error?: unknown) => {
    const failure = error as { name?: string; code?: string } | undefined;
    if (failure?.name === 'MulterError') {
      return next(new HttpError(failure.code === 'LIMIT_FILE_SIZE' ? 413 : 400,
        failure.code === 'LIMIT_FILE_SIZE' ? 'The file must be 4 MB or smaller' : 'Choose one file to upload'));
    }
    next(error);
  });
};

type HistoryEvent = 'submitted' | 'resubmitted' | 'reopened' | 'approved' | 'rejected' | 'suspended' | 'reinstated';

/**
 * The application's history from the business's activity log: when it was sent, resubmitted, approved, rejected,
 * suspended, reinstated or reopened. Changes that left the application status as it was are skipped.
 */
async function applicationHistory(vendorId: Types.ObjectId) {
  const events = await VendorActivity.find({ vendorId, action: { $in: ['created', 'resubmitted', 'status-changed'] } })
    .select('action status createdAt').sort({ createdAt: 1, _id: 1 }).limit(100)
    .lean<{ action: string; status?: 'pending' | 'approved' | 'rejected' | 'suspended' | null; createdAt: Date }[]>();
  const history: { event: HistoryEvent; at: Date }[] = [];
  let status = 'pending';
  for (const item of events) {
    if (item.action === 'created' || item.action === 'resubmitted') {
      history.push({ event: item.action === 'created' ? 'submitted' : 'resubmitted', at: item.createdAt });
      status = 'pending';
    } else if (item.status && item.status !== status) {
      const event: HistoryEvent = item.status === 'pending' ? 'reopened'
        : item.status === 'approved' && status === 'suspended' ? 'reinstated' : item.status;
      history.push({ event, at: item.createdAt });
      status = item.status;
    }
  }
  return history;
}

export const sellerApplicationController = {
  /**
   * Where the signed-in user's application stands (the Seller Center status page).
   * @returns 200 { application: { slug, name, status, operationalStatus, reviewReason?, canResubmit, submittedAt,
   *   history[] } | null, draft: { step, updatedAt, expiresAt } | null }. The history and GreenFarm's note are for
   *   the owner only; an unfinished draft is reported only when there is no application.
   */
  status: async (req: Request, res: Response) => {
    const application = await existingApplication(req.user);
    if (!application) {
      const draft = await SellerApplicationDraft.findOne({ userId: req.user._id }).select('step updatedAt expiresAt').lean();
      return void res.json({ application: null, draft: draft && { step: draft.step, updatedAt: draft.updatedAt, expiresAt: draft.expiresAt } });
    }
    const owner = String(application.ownerId) === String(req.user._id);
    const vendor = await Vendor.findById(application._id).select('createdAt operationalStatus').lean();
    res.json({
      application: {
        ...applicationView(application, req.user),
        operationalStatus: vendor?.operationalStatus ?? 'active',
        submittedAt: vendor?.createdAt,
        history: owner ? await applicationHistory(application._id) : [],
      },
      draft: null,
    });
  },

  /**
   * @returns 200 { draft | null, application: { slug, name, status, reviewReason?, canResubmit } | null }. For the
   *   owner of a rejected application, the draft is created from it on the first visit.
   */
  draft: async (req: Request, res: Response) => {
    const [saved, application] = await Promise.all([
      SellerApplicationDraft.findOne({ userId: req.user._id }).lean(),
      existingApplication(req.user),
    ]);
    const draft = saved ?? (application && canResubmit(application, req.user) ? await draftFromApplication(req.user._id, application._id) : null);
    res.json({ draft: draftView(draft), application: application && applicationView(application, req.user) });
  },

  /**
   * Saves the form as it stands: body { step?, ...fields }. Fields are checked for type and length only (the full
   * checks run on submission); omitted fields are saved empty. Each save keeps the draft for another 30 days.
   * @returns 200 { draft }. Errors: 400 a field too long, a region not in the list or a bad step; 409 already applied.
   */
  saveDraft: async (req: Request, res: Response) => {
    bodyObject(req.body);
    const step = req.body.step ?? 1;
    if (!Number.isInteger(step) || (step as number) < 1 || (step as number) > 5) throw new HttpError(400, 'Choose a step from 1 to 5');
    const data = applicationFields(req.body, 'draft');
    await refuseIfApplied(req);
    const draft = await SellerApplicationDraft.findOneAndUpdate(
      { userId: req.user._id },
      { $set: { step, data, expiresAt: draftExpiry() } },
      { upsert: true, returnDocument: 'after', runValidators: true },
    ).lean();
    res.json({ draft: draftView(draft) });
  },

  /** Discards the draft and deletes its private documents (best effort). @returns 200 { message }. */
  discardDraft: async (req: Request, res: Response) => {
    const draft = await SellerApplicationDraft.findOneAndDelete({ userId: req.user._id }).lean();
    await deleteUnreferenced((draft?.documents ?? []).map((item) => item.publicId));
    res.json({ message: 'Your saved application was discarded' });
  },

  /**
   * Whether a shop address (the business's link, /seller/<slug> and /vendors/<slug>) is free.
   * @returns 200 { slug, available, message? }: the address lower-cased; a message when it can't be used.
   */
  slug: async (req: Request, res: Response) => {
    const slug = typeof req.query.slug === 'string' ? req.query.slug.trim().toLowerCase() : '';
    if (!slug) throw new HttpError(400, 'Enter a shop address');
    if (!usableSlug(slug)) return void res.json({ slug, available: false, message: 'Use lowercase letters, numbers and single hyphens, up to 60 characters' });
    // The owner's own rejected application keeps its address while they resubmit it.
    const holder = await Vendor.findOne({ slug }).select('status selfService +ownerId').lean();
    const taken = Boolean(holder) && !(holder!.status === 'rejected' && holder!.selfService === true && String(holder!.ownerId) === String(req.user._id));
    res.json({ slug, available: !taken, ...(taken ? { message: 'That shop address is taken. Try another.' } : {}) });
  },

  /**
   * Uploads the business logo to the applicant's own folder. A logo is public once the business is approved, so it is
   * an ordinary hosted picture. @returns 201 { url }. Errors: 400 not a JPG/PNG/WebP, 409 already applied,
   * 503 uploads not configured, 502 upload failed.
   */
  logo: async (req: Request, res: Response) => {
    const file = req.file;
    if (!file) throw new HttpError(400, 'Choose an image to upload');
    if (!isDeclaredImage(file) || file.mimetype === 'image/x-icon' || file.mimetype === 'image/vnd.microsoft.icon')
      throw new HttpError(400, 'Upload a JPG, PNG or WebP image');
    await refuseIfApplied(req);
    if (!cloudinary.config().cloud_name) throw new HttpError(503, "Logo uploads aren't available right now. You can add a logo later from your dashboard.");
    const result = await uploadImage(file.buffer, { folder: `greenfarm/seller-applications/${String(req.user._id)}/logo` });
    res.status(201).json({ message: 'Logo uploaded', url: result.secure_url });
  },

  /**
   * Uploads a verification document (?kind=ghana-card or business-certificate) to private storage and lists it on the
   * draft, replacing an earlier file of the same kind (whose stored copy is then deleted).
   * @returns 201 { document: { kind, format, name, bytes, uploadedAt } }, never a link.
   * Errors: 400 wrong kind or not a real PDF/JPG/PNG, 413 over 4 MB, 409 already applied, 503 / 502 storage.
   */
  uploadDocument: async (req: Request, res: Response) => {
    const kind = documentKind(req.query.kind);
    const format = checkedDocument(req.file);
    await refuseIfApplied(req);
    const file = req.file!;
    const stored = await uploadPrivateDocument(file.buffer, String(req.user._id), kind);
    const document = { kind, publicId: stored.public_id, format, name: displayName(file.originalname), bytes: file.size, uploadedAt: new Date() };
    // Make sure the draft exists (with its defaults), then swap this kind's entry in one atomic update, so two
    // uploads at once can't leave two files of the same kind.
    await SellerApplicationDraft.updateOne({ userId: req.user._id }, { $setOnInsert: { step: 4 }, $set: { expiresAt: draftExpiry() } }, { upsert: true });
    const before = await SellerApplicationDraft.findOneAndUpdate({ userId: req.user._id }, [{
      $set: {
        documents: { $concatArrays: [{ $filter: { input: { $ifNull: ['$documents', []] }, cond: { $ne: ['$$this.kind', kind] } } }, [document]] },
        updatedAt: '$$NOW',
      },
    }], { returnDocument: 'before', updatePipeline: true, timestamps: false }).lean();
    const replaced = before?.documents?.find((item) => item.kind === kind);
    if (replaced) await deleteUnreferenced([replaced.publicId]);
    res.status(201).json({ message: 'Document uploaded', document: documentView(document) });
  },

  /** Removes a verification document from the draft and deletes the stored file. @returns 200 { message }. */
  removeDocument: async (req: Request, res: Response) => {
    const kind = documentKind(req.params.kind);
    await refuseIfApplied(req);
    const before = await SellerApplicationDraft.findOneAndUpdate(
      { userId: req.user._id }, { $pull: { documents: { kind } } }, { returnDocument: 'before' },
    ).lean();
    const removed = before?.documents?.find((item) => item.kind === kind);
    if (removed) await deleteUnreferenced([removed.publicId]);
    res.json({ message: 'Document removed' });
  },
};
