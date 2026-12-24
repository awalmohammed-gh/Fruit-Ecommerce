/**
 * The applicant's side of the seller onboarding (seller onboarding redesign). Module: seller onboarding.
 * Routes (routes/vendorRoutes.ts; all but /agreements behind customerAuth and per-account rate limits):
 *   GET    /api/vendors/application                     the user's application (or an older one) and what it needs
 *   PUT    /api/vendors/application/sections/:section   saves one step: { data, complete?, step? }
 *   POST   /api/vendors/application/email-code          emails a code to confirm the account's email (older accounts)
 *   POST   /api/vendors/application/verify-email        { code } confirms it
 *   POST   /api/vendors/application/logo | cover        uploads the business logo or cover picture (public pictures)
 *   DELETE /api/vendors/application/logo | cover        removes it
 *   POST   /api/vendors/application/documents?kind=     uploads a verification document to private storage
 *   DELETE /api/vendors/application/documents/:kind     removes one
 *   GET    /api/vendors/application/slug?slug=          whether a shop address can be used (and a free one if not)
 *   POST   /api/vendors/application/submit              sends the finished application for review
 *   DELETE /api/vendors/application                     discards a draft ("start over")
 *   GET    /api/vendors/application/agreements          the agreements and their versions (public)
 *
 * How saving works: "Continue" sends complete: true, so the step must pass every rule (400 names the field);
 * "Save and exit" sends complete: false and only types and lengths are checked. Either way only that section's
 * fields are written, with dotted paths, so other sections, uploads and the status can never be changed by a save.
 * Every write is conditional on the status the application had when it was read, so a save racing a submission
 * (or an admin decision) fails with 409 instead of changing a submitted application.
 *
 * Status rules: a draft can be edited in full; an application with changes requested can only edit the sections
 * GreenFarm flagged (409 for others); pending, under review, approved and rejected applications are read-only.
 * Submitting re-runs every check on the stored data (services/sellerApplication.ts applicationProblems), claims the
 * shop address (unique slugClaim), gives a reference on first submission, records the history entry and notifies
 * the platform admins in one transaction; the applicant's confirmation email goes out after the commit.
 *
 * Older data: an unfinished draft from the previous form (SellerApplicationDraft) is copied into a new application on
 * the user's first visit. An application made before this redesign lives on its vendor record: if it is pending or
 * decided, it is shown read-only (legacy) and a new application can't be started; if it was rejected, its owner may
 * start a new application, which is filled in from it, keeps its shop address and, on approval, updates that vendor.
 *
 * Security: the application is always found by the session's user ID, never by an ID in the request. Upload folders
 * are named after that same ID. Verification documents go to private ("authenticated") storage and the API never
 * returns a link to them. The applicant never chooses a status, a reference, a vendor or an owner.
 */
import { randomInt } from 'node:crypto';
import type { Request, Response } from 'express';
import mongoose, { type Types } from 'mongoose';
import cloudinary from '../config/cloudinary.js';
import { SELLER_AGREEMENTS } from '../config/sellerAgreements.js';
import { HttpError } from '../middleware/errors.js';
import { bodyObject } from '../middleware/validate.js';
import Category from '../models/Category.js';
import SellerApplication, {
  REVIEW_STEP, applicationSections, claimingStatuses, draftExpiry, type ApplicationSection, type ApplicationStatus,
} from '../models/SellerApplication.js';
import SellerApplicationDraft from '../models/SellerApplicationDraft.js';
import User from '../models/User.js';
import Vendor, { reservedVendorSlugs } from '../models/Vendor.js';
import { inBackground } from '../services/background.js';
import { sendEmail } from '../services/email.js';
import { sellerEmailCodeEmail } from '../services/emailTemplates.js';
import type { DocumentCheck } from '../services/uploadedFiles.js';
import { storeUpload } from '../services/uploadedFiles.js';
import { checkUpload } from '../services/uploadSecurity.js';
import { createNotification } from '../services/notifications.js';
import {
  applicationProblems, currentAgreements, deletePrivateDocument, deletePublicImage, documentChecks, documentKind,
  firstIncompleteStep, readAgreements, readSection, uploadPrivateDocument, usableSlug,
} from '../services/sellerApplication.js';
import { sellerEmailSettings, sendApplicationEmail } from '../services/sellerEmails.js';
import {
  CODE_MINUTES, MAX_ATTEMPTS, RESEND_SECONDS, codeMatches, codeProblem, hashCode, newCode, readCode,
} from '../services/signUpVerification.js';
import type { AppConfig } from '../types.js';
import { sameText } from '../config/filledIndex.js';

type User = Request['user'];
type Application = NonNullable<Awaited<ReturnType<typeof findApplication>>>;
const findApplication = (userId: Types.ObjectId) => SellerApplication.findOne({ userId }).lean();

/** The sections each status lets the applicant change. */
export function editableSections(application: { status: ApplicationStatus; changeRequest?: { sections?: string[] | null } | null }): ApplicationSection[] {
  if (application.status === 'draft') return [...applicationSections];
  if (application.status === 'changes_requested') return (application.changeRequest?.sections ?? []) as ApplicationSection[];
  return [];
}
function assertEditable(application: Application, section: ApplicationSection) {
  if (editableSections(application).includes(section)) return;
  throw new HttpError(409, application.status === 'changes_requested'
    ? 'GreenFarm only asked for changes to other sections. This section can\u2019t be edited.'
    : 'Your application has been submitted and can no longer be edited.');
}

/** Email confirmation is required whenever this server can send email. */
const emailVerificationRequired = () => sellerEmailSettings().email !== null;
const isEmailVerified = (user: User) => !emailVerificationRequired() || Boolean(user.emailVerifiedAt);

/** Slugs of the categories an applicant can choose (active ones), with their names. */
export async function selectableCategories() {
  const rows = await Category.find({ isActive: { $ne: false } }).select('slug name').lean();
  return new Map(rows.map((row) => [row.slug as string, row.name as string]));
}

/**
 * The business this user applied with before the redesign, if any: one they own, or one registered with their email.
 * Only a rejected self-service application they own can be replaced by a new application.
 */
export async function legacyApplication(user: User) {
  const vendor = await Vendor.findOne({ $or: [{ ownerId: user._id }, { registrationEmail: sameText(user.email) }] })
    .select('slug name status selfService createdAt +ownerId +reviewReason').lean();
  if (!vendor) return null;
  const owner = String(vendor.ownerId) === String(user._id);
  return {
    vendor, replaceable: owner && vendor.selfService === true && vendor.status === 'rejected',
    view: { slug: vendor.slug, name: vendor.name, status: vendor.status, submittedAt: vendor.createdAt, ...(owner && vendor.reviewReason ? { reviewReason: vendor.reviewReason } : {}) },
  };
}

/**
 * True when another business or a waiting application holds `slug` (the replaced older business doesn't count), or
 * GreenFarm's own pages use it.
 */
async function slugTaken(slug: string, application?: { _id?: Types.ObjectId; replacesVendorId?: Types.ObjectId | null } | null) {
  if (reservedVendorSlugs.has(slug)) return true;
  const vendor = await Vendor.findOne({ slug }).select('_id').lean();
  if (vendor && String(vendor._id) !== String(application?.replacesVendorId ?? '')) return true;
  return Boolean(await SellerApplication.exists({ slugClaim: sameText(slug), ...(application?._id ? { _id: { $ne: application._id } } : {}) }));
}

/**
 * A free shop address close to a taken one: the same address with -2 … -9 on the end, shortened so it stays
 * within 60 characters. Checks at most eight addresses one after another.
 * @returns the first free address, or undefined when all eight are taken.
 */
export async function freeSlugLike(slug: string, application?: Parameters<typeof slugTaken>[1]) {
  for (let number = 2; number <= 9; number += 1) {
    const ending = `-${number}`;
    const candidate = `${slug.slice(0, 60 - ending.length).replace(/-+$/, '')}${ending}`;
    if (usableSlug(candidate) && !await slugTaken(candidate, application)) return candidate;
  }
  return undefined;
}

/** The initial values of a new application: the account, plus anything from an older draft or rejected business. */
async function seedValues(user: User, replaces: Awaited<ReturnType<typeof legacyApplication>>) {
  const seed: Record<string, unknown> = {
    userId: user._id, status: 'draft', step: 1, expiresAt: draftExpiry(),
    account: { fullName: user.fullName, email: user.email, phone: user.phone ?? '' },
    history: [{ action: 'created', to: 'draft', actor: 'applicant', actorId: String(user._id), at: new Date() }],
  };
  const old = await SellerApplicationDraft.findOne({ userId: user._id }).lean();
  let source: Record<string, string | undefined | null> | null = old?.data ? { ...old.data } : null;
  let documents = old?.documents ?? [];
  if (replaces?.replaceable) {
    const vendor = await Vendor.findById(replaces.vendor._id).select('+administration').lean();
    const admin = vendor?.administration;
    source = {
      businessName: vendor?.name, slug: vendor?.slug, description: vendor?.description, logo: vendor?.logo,
      businessPhone: admin?.phone, whatsapp: admin?.whatsapp, registrationNumber: admin?.registrationNumber,
      region: admin?.region, city: admin?.city, address: admin?.address, digitalAddress: admin?.digitalAddress, pickupNotes: admin?.pickupNotes,
    };
    documents = admin?.documents ?? [];
    seed.replacesVendorId = replaces.vendor._id;
  }
  if (source) {
    seed.business = {
      name: source.businessName ?? '', slug: source.slug ?? '', description: source.description ?? '',
      registrationNumber: source.registrationNumber ?? '', registrationStatus: source.registrationNumber ? 'registered' : '',
      ...(source.logo ? { logo: { url: source.logo, publicId: '' } } : {}),
    };
    seed.location = {
      country: 'GH', region: source.region ?? '', city: source.city ?? '', address: source.address ?? '',
      digitalAddress: source.digitalAddress ?? '', pickupNotes: source.pickupNotes ?? '',
      businessPhone: source.businessPhone ?? '', whatsapp: source.whatsapp ?? '', businessEmail: user.email,
    };
    // The previous form's Ghana Card becomes the ID's front; the certificate keeps its kind.
    seed.verification = { documents: documents.map((item) => ({ ...item, kind: item.kind === 'ghana-card' ? 'id-front' : item.kind })) };
  }
  return { seed, oldDraft: old?._id };
}

/**
 * The user's application, created on first use. Refused (409) when an older application on a vendor record blocks a
 * new one. Two first requests at once can't create two applications (unique userId).
 */
async function ensureApplication(user: User) {
  const existing = await findApplication(user._id);
  if (existing) return existing;
  const legacy = await legacyApplication(user);
  if (legacy && !legacy.replaceable) throw new HttpError(409, 'You have already applied. Track your application in Seller Center.');
  const { seed, oldDraft } = await seedValues(user, legacy);
  try {
    await SellerApplication.create(seed);
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
  }
  if (oldDraft) await SellerApplicationDraft.deleteOne({ _id: oldDraft });
  return (await findApplication(user._id))!;
}

type StoredDocument = { kind: string; publicId: string; format: string; name?: string | null; bytes?: number | null; uploadedAt: Date };
/** A document as the applicant sees it: never the storage ID. `check` is the malware scan state (approved or pending). */
const documentView = ({ kind, format, name, bytes, uploadedAt }: StoredDocument, check: DocumentCheck) =>
  ({ kind, format, name: name ?? '', bytes: bytes ?? 0, uploadedAt, check });
// What the applicant sees of their history: GreenFarm's steps and notes, never which operator acted.
const PUBLIC_EVENTS = new Set(['submitted', 'resubmitted', 'review-started', 'changes-requested', 'approved', 'rejected', 'reopened']);

/** The application as its applicant sees it, with what each section still needs and where to resume. */
async function applicantView(application: Application, user: User, categories?: Map<string, string>) {
  const names = categories ?? await selectableCategories();
  const problems = applicationProblems(application, { emailVerified: isEmailVerified(user), categories: new Set(names.keys()) });
  const vendor = application.vendorId ? await Vendor.findById(application.vendorId).select('slug name').lean() : null;
  const { business, location, categories: chosen, verification } = application;
  const checks = await documentChecks((verification?.documents ?? []).map((item) => item.publicId));
  return {
    id: application._id, reference: application.reference ?? null, status: application.status, step: application.step ?? 1,
    nextStep: firstIncompleteStep(problems), editableSections: editableSections(application),
    sections: Object.fromEntries(applicationSections.map((section) => [section, { complete: !problems[section], problem: problems[section] }])),
    account: {
      fullName: application.account?.fullName ?? '', email: user.email, phone: application.account?.phone ?? '',
      emailVerified: isEmailVerified(user), emailVerificationRequired: emailVerificationRequired(),
    },
    business: {
      name: business?.name ?? '', slug: business?.slug ?? '', type: business?.type ?? '', description: business?.description ?? '',
      registrationStatus: business?.registrationStatus ?? '', registrationNumber: business?.registrationNumber ?? '', tin: business?.tin ?? '',
      memberCount: business?.memberCount ?? null, logo: business?.logo?.url ?? null, cover: business?.cover?.url ?? null,
      slugLocked: Boolean(application.replacesVendorId),
    },
    location: {
      country: location?.country ?? 'GH', region: location?.region ?? '', city: location?.city ?? '', address: location?.address ?? '',
      digitalAddress: location?.digitalAddress ?? '', operationType: location?.operationType ?? '', pickupNotes: location?.pickupNotes ?? '',
      businessPhone: location?.businessPhone ?? '', whatsapp: location?.whatsapp ?? '', businessEmail: location?.businessEmail ?? '',
      alternativePhone: location?.alternativePhone ?? '',
    },
    categories: {
      primary: chosen?.primary ?? '', additional: chosen?.additional ?? [],
      names: Object.fromEntries([chosen?.primary, ...(chosen?.additional ?? [])].filter(Boolean).map((slug) => [slug, names.get(slug!) ?? slug])),
    },
    verification: {
      legalName: verification?.legalName ?? '', idType: verification?.idType ?? '', idNumber: verification?.idNumber ?? '',
      documents: (verification?.documents ?? []).map((item) => documentView(item, checks.get(item.publicId) ?? 'pending')),
    },
    agreements: { accepted: currentAgreements(application.agreements), records: application.agreements ?? [] },
    changeRequest: application.changeRequest ? {
      sections: application.changeRequest.sections, message: application.changeRequest.message, requestedAt: application.changeRequest.requestedAt,
    } : null,
    decision: application.decision ? { outcome: application.decision.outcome, reason: application.decision.reason ?? '', decidedAt: application.decision.decidedAt } : null,
    submittedAt: application.submittedAt ?? null, firstSubmittedAt: application.firstSubmittedAt ?? null, approvedAt: application.approvedAt ?? null,
    createdAt: application.createdAt, updatedAt: application.updatedAt, expiresAt: application.expiresAt ?? null,
    vendor: vendor ? { slug: vendor.slug, name: vendor.name } : null,
    history: (application.history ?? []).filter((item) => PUBLIC_EVENTS.has(item.action)).map((item) => ({
      action: item.action, at: item.at,
      ...(item.action === 'changes-requested' ? { sections: item.sections ?? [], reason: item.reason ?? '' } : {}),
      ...(item.action === 'rejected' ? { reason: item.reason ?? '' } : {}),
    })),
  };
}

/**
 * Updates the application only if it still has the status it was read with, so a save can't land on an application
 * that was submitted or decided in the meantime.
 */
async function conditionalUpdate(application: Application, update: mongoose.UpdateQuery<unknown>) {
  const updated = await SellerApplication.findOneAndUpdate({ _id: application._id, status: application.status }, update,
    { returnDocument: 'after', runValidators: true }).lean();
  if (!updated) throw new HttpError(409, 'Your application changed while you were editing. Reload the page and try again.');
  return updated;
}

/** Stored documents no vendor record lists any more are deleted (documents copied from an older business stay). */
async function deleteUnreferenced(publicIds: string[]) {
  if (!publicIds.length) return;
  const vendors = await Vendor.find({ 'administration.documents.publicId': { $in: publicIds } }).select('+administration').lean();
  const used = new Set(vendors.flatMap((vendor) => vendor.administration?.documents?.map((item) => item.publicId) ?? []));
  await Promise.all(publicIds.filter((publicId) => !used.has(publicId)).map(deletePrivateDocument));
}

/** A file name to show admins: no control characters, at most 120 characters. */
const displayName = (value: string) => value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120);
const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** A reference the applicant can read out to support, e.g. GFS-2026-7KQ4XM (no 0/O or 1/I to confuse). */
export function newReference(now = new Date()) {
  // Six characters chosen at random (32^6, about a billion), so references are unpredictable and unrelated to each other.
  const suffix = Array.from({ length: 6 }, () => REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)]).join('');
  return `GFS-${now.getUTCFullYear()}-${suffix}`;
}

export function sellerApplicationController(config: AppConfig) {
  const image = (field: 'logo' | 'cover') => async (req: Request, res: Response) => {
    const application = await ensureApplication(req.user);
    assertEditable(application, 'business');
    if (!cloudinary.config().cloud_name) throw new HttpError(503, "Picture uploads aren't available right now. You can add them later from your seller dashboard.");
    const checked = await checkUpload(req, req.file, field === 'logo' ? 'vendor-logo' : 'vendor-cover');
    const userId = String(req.user._id);
    const result = await storeUpload(req, checked, { owner: { kind: 'user', id: userId }, folder: `greenfarm/seller-applications/${userId}/branding`, delivery: 'public' });
    const updated = await conditionalUpdate(application, { $set: { [`business.${field}`]: { url: result.url, publicId: result.publicId } } })
      .catch(async (error: unknown) => { await deletePublicImage(result.publicId); throw error; });
    inBackground(`Replaced seller ${field}`, () => deletePublicImage(application.business?.[field]?.publicId));
    res.status(201).json({ message: field === 'logo' ? 'Logo uploaded' : 'Cover image uploaded', application: await applicantView(updated, req.user) });
  };
  const removeImage = (field: 'logo' | 'cover') => async (req: Request, res: Response) => {
    const application = await findApplication(req.user._id);
    if (!application) throw new HttpError(404, 'You have not started an application');
    assertEditable(application, 'business');
    const updated = await conditionalUpdate(application, { $unset: { [`business.${field}`]: 1 } });
    inBackground(`Removed seller ${field}`, () => deletePublicImage(application.business?.[field]?.publicId));
    res.json({ message: field === 'logo' ? 'Logo removed' : 'Cover image removed', application: await applicantView(updated, req.user) });
  };

  return {
    /** @returns 200 { application | null, legacy | null, canStart }: canStart is false when an older application blocks a new one. */
    show: async (req: Request, res: Response) => {
      let application = await findApplication(req.user._id);
      const legacy = application ? null : await legacyApplication(req.user);
      // An unfinished draft from the previous form becomes an application on the first visit, so nothing is lost.
      if (!application && (!legacy || legacy.replaceable) && await SellerApplicationDraft.exists({ userId: req.user._id }))
        application = await ensureApplication(req.user);
      res.json({
        application: application ? await applicantView(application, req.user) : null,
        legacy: application ? null : legacy?.view ?? null,
        canStart: Boolean(application) || !legacy || legacy.replaceable,
      });
    },

    /** The agreements an applicant accepts, with their versions. Public: the page shows them before sign-in. */
    agreements: (_req: Request, res: Response) => { res.json({ agreements: SELLER_AGREEMENTS }); },

    /**
     * Saves one section. body { data: {...fields}, complete?: boolean, step?: 1–7 }.
     * @returns 200 { application }. Errors: 400 a field needs attention (complete) or is too long, 404 unknown section,
     *   409 section not editable in this status, shop address taken, or the application changed meanwhile.
     */
    saveSection: async (req: Request, res: Response) => {
      bodyObject(req.body);
      const section = applicationSections.find((item) => item === req.params.section);
      if (!section) throw new HttpError(404, 'Unknown application section');
      const complete = req.body.complete === true;
      const mode = complete ? 'complete' : 'draft';
      const raw: unknown = req.body.data ?? {};
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new HttpError(400, 'We couldn\u2019t read that step. Please try again.');
      const data = raw as Record<string, unknown>;
      const step: unknown = req.body.step;
      if (step !== undefined && (typeof step !== 'number' || !Number.isInteger(step) || step < 1 || step > REVIEW_STEP)) throw new HttpError(400, `Choose a step from 1 to ${REVIEW_STEP}`);
      const application = await ensureApplication(req.user);
      assertEditable(application, section);

      const $set: Record<string, unknown> = {};
      const $unset: Record<string, 1> = {};
      if (section === 'agreements') {
        $set.agreements = readAgreements(data, application.agreements ?? [], mode);
      } else {
        const values = readSection(section, data, mode);
        if (section === 'business' && application.replacesVendorId) values.slug = application.business?.slug ?? values.slug;
        if (complete && section === 'business' && await slugTaken(values.slug as string, application))
          throw new HttpError(409, 'That shop address is taken. Choose another.');
        if (complete && section === 'categories') {
          const names = await selectableCategories();
          const { primary, additional } = values as { primary: string; additional: string[] };
          if (![primary, ...additional].every((slug) => names.has(slug))) throw new HttpError(400, 'Choose categories from the list');
        }
        if (complete && section === 'account' && !isEmailVerified(req.user)) throw new HttpError(400, 'Confirm your email address with the code we sent you before continuing');
        for (const [key, value] of Object.entries(values)) {
          if (value === undefined) $unset[`${section}.${key}`] = 1; else $set[`${section}.${key}`] = value;
        }
      }
      if (step !== undefined) $set.step = step;
      if (application.status === 'draft') $set.expiresAt = draftExpiry();
      const updated = await conditionalUpdate(application, { $set, ...(Object.keys($unset).length ? { $unset } : {}) });
      res.json({ application: await applicantView(updated, req.user) });
    },

    /**
     * Emails a 6-digit code to the account's address. Only for accounts not yet verified, and only when email works.
     * @returns 200 { message, resendIn } or { verified: true }. Errors: 429 asked again within a minute, 502 not sent.
     */
    sendEmailCode: async (req: Request, res: Response) => {
      const email = sellerEmailSettings().email;
      if (!email || req.user.emailVerifiedAt) return void res.json({ verified: true, message: 'Your email address is already confirmed' });
      const application = await ensureApplication(req.user);
      const current = await SellerApplication.findById(application._id).select('+emailCode').lean();
      const sentAt = current?.emailCode?.sentAt;
      if (sentAt && current.emailCode?.email === req.user.email) {
        const wait = Math.ceil((sentAt.getTime() + RESEND_SECONDS * 1000 - Date.now()) / 1000);
        if (wait > 0) throw new HttpError(429, `Please wait ${wait} seconds before asking for another code`);
      }
      const code = newCode();
      const now = new Date();
      await SellerApplication.updateOne({ _id: application._id }, { $set: { emailCode: {
        hash: hashCode(config.jwtSecret, `seller:${req.user.email}`, code), email: req.user.email,
        expiresAt: new Date(now.getTime() + CODE_MINUTES * 60_000), sentAt: now, attempts: 0,
      } } });
      try {
        await sendEmail(email, sellerEmailCodeEmail({ to: req.user.email, name: req.user.fullName.trim().split(/\s+/)[0] ?? '', code, minutes: CODE_MINUTES }));
      } catch {
        await SellerApplication.updateOne({ _id: application._id }, { $unset: { emailCode: 1 } });
        throw new HttpError(502, "We couldn't send the code. Please try again in a moment.");
      }
      res.json({ message: `We sent a 6-digit code to ${req.user.email}`, resendIn: RESEND_SECONDS });
    },

    /**
     * Confirms the emailed code and marks the account's email as verified.
     * @returns 200 { application }. Errors: 400 wrong, expired or used-up code (with how many tries are left).
     */
    verifyEmail: async (req: Request, res: Response) => {
      bodyObject(req.body);
      const code = readCode(req.body.code);
      const application = await findApplication(req.user._id);
      if (!application) throw new HttpError(404, 'You have not started an application');
      if (!req.user.emailVerifiedAt) {
        const stored = (await SellerApplication.findById(application._id).select('+emailCode').lean())?.emailCode;
        if (!stored || stored.email !== req.user.email) throw new HttpError(400, 'Ask for a new code first', { reason: 'restart' });
        if (stored.expiresAt < new Date()) throw codeProblem('expired');
        if ((stored.attempts ?? 0) >= MAX_ATTEMPTS) throw codeProblem('locked');
        if (!codeMatches(config.jwtSecret, `seller:${req.user.email}`, code, stored.hash)) {
          // Count the wrong try atomically, so parallel guesses can't exceed the allowance.
          const counted = await SellerApplication.findOneAndUpdate({ _id: application._id, 'emailCode.hash': stored.hash },
            { $inc: { 'emailCode.attempts': 1 } }, { returnDocument: 'after' }).select('+emailCode').lean();
          const left = Math.max(0, MAX_ATTEMPTS - (counted?.emailCode?.attempts ?? MAX_ATTEMPTS));
          throw left ? codeProblem('wrong', left) : codeProblem('locked');
        }
        const verifiedAt = new Date();
        await User.updateOne({ _id: req.user._id, email: stored.email }, { $set: { emailVerifiedAt: verifiedAt } });
        await SellerApplication.updateOne({ _id: application._id }, { $unset: { emailCode: 1 } });
        req.user.emailVerifiedAt = verifiedAt;
      }
      res.json({ message: 'Your email address is confirmed', application: await applicantView(application, req.user) });
    },

    logo: image('logo'),
    cover: image('cover'),
    removeLogo: removeImage('logo'),
    removeCover: removeImage('cover'),

    /**
     * Uploads a verification document (?kind=id-front | id-back | business-certificate | other) to private storage,
     * replacing an earlier file of the same kind. @returns 201 { document, application }, never a link.
     */
    uploadDocument: async (req: Request, res: Response) => {
      const kind = documentKind(req.query.kind);
      const application = await ensureApplication(req.user);
      assertEditable(application, 'verification');
      const name = displayName(req.file?.originalname ?? '');
      const stored = await uploadPrivateDocument(req, req.file, String(req.user._id));
      const document = { kind, publicId: stored.publicId, format: stored.format, name, bytes: stored.bytes, uploadedAt: new Date() };
      // Swap this kind's entry in one atomic update, so two uploads at once can't leave two files of the same kind.
      const before = await SellerApplication.findOneAndUpdate({ _id: application._id, status: application.status }, [{
        $set: {
          'verification.documents': { $concatArrays: [{ $filter: { input: { $ifNull: ['$verification.documents', []] }, cond: { $ne: ['$$this.kind', kind] } } }, [document]] },
          updatedAt: '$$NOW',
        },
      }], { returnDocument: 'before', updatePipeline: true, timestamps: false }).lean();
      if (!before) {
        await deletePrivateDocument(stored.publicId);
        throw new HttpError(409, 'Your application changed while you were uploading. Reload the page and try again.');
      }
      const replaced = before.verification?.documents?.find((item) => item.kind === kind);
      if (replaced) inBackground('Replaced seller document', () => deleteUnreferenced([replaced.publicId]));
      const updated = (await findApplication(req.user._id))!;
      res.status(201).json({
        message: stored.status === 'approved' ? 'Document uploaded' : 'Document uploaded. It will be checked for malware before GreenFarm reviews it.',
        document: documentView(document, stored.status), application: await applicantView(updated, req.user),
      });
    },

    /** Removes a verification document and deletes the stored file. @returns 200 { application }. */
    removeDocument: async (req: Request, res: Response) => {
      const kind = documentKind(req.params.kind);
      const application = await findApplication(req.user._id);
      if (!application) throw new HttpError(404, 'You have not started an application');
      assertEditable(application, 'verification');
      const updated = await conditionalUpdate(application, { $pull: { 'verification.documents': { kind } } });
      const removed = application.verification?.documents?.find((item) => item.kind === kind);
      if (removed) inBackground('Removed seller document', () => deleteUnreferenced([removed.publicId]));
      res.json({ message: 'Document removed', application: await applicantView(updated, req.user) });
    },

    /** Whether a shop address is free. @returns 200 { slug, available, message?, suggestion? } (suggestion: a free address like it). */
    slug: async (req: Request, res: Response) => {
      const slug = typeof req.query.slug === 'string' ? req.query.slug.trim().toLowerCase() : '';
      if (!slug) throw new HttpError(400, 'Enter a shop address');
      if (!usableSlug(slug)) return void res.json({ slug, available: false, message: 'Use lowercase letters, numbers and single hyphens, up to 60 characters' });
      const application = await findApplication(req.user._id);
      if (!await slugTaken(slug, application)) return void res.json({ slug, available: true });
      const suggestion = await freeSlugLike(slug, application);
      res.json({ slug, available: false, message: 'That shop address is taken. Try another.', ...(suggestion ? { suggestion } : {}) });
    },

    /**
     * Submits the finished application (a draft) or the corrected one (changes requested).
     * @returns 200 { application, message }. Errors: 400 { message, sections } when a section is incomplete;
     *   409 already submitted or decided, the shop address is taken, or the email already belongs to a seller.
     */
    submit: async (req: Request, res: Response) => {
      const application = await findApplication(req.user._id);
      if (!application) throw new HttpError(400, 'Complete your application before submitting it');
      const from = application.status;
      if (from !== 'draft' && from !== 'changes_requested') {
        throw new HttpError(409, claimingStatuses.includes(from) ? 'Your application has already been submitted' : 'A decision has already been made on this application');
      }
      const names = await selectableCategories();
      const problems = applicationProblems(application, { emailVerified: isEmailVerified(req.user), categories: new Set(names.keys()) });
      if (Object.values(problems).some(Boolean)) throw new HttpError(400, 'Complete every section before submitting', { sections: problems });
      const slug = application.business!.slug!;
      if (await slugTaken(slug, application)) throw new HttpError(409, 'That shop address is taken. Choose another in Business information.');
      const legacy = await legacyApplication(req.user);
      if (legacy && !(legacy.replaceable && String(legacy.vendor._id) === String(application.replacesVendorId ?? '')))
        throw new HttpError(409, 'You have already applied. Track your application in Seller Center.');
      if (await Vendor.exists({ _id: { $ne: application.replacesVendorId ?? null }, $or: [{ registrationEmail: sameText(req.user.email) }, { 'administration.email': req.user.email }] }))
        throw new HttpError(409, 'This email is already associated with a seller');

      const resubmitted = from === 'changes_requested';
      let updated: Application | null = null;
      for (let attempt = 0; attempt < 3 && !updated; attempt += 1) {
        const now = new Date();
        const reference = application.reference ?? newReference(now);
        try {
          updated = await mongoose.connection.transaction(async (session) => {
            const saved = await SellerApplication.findOneAndUpdate({ _id: application._id, status: from }, {
              $set: {
                status: 'pending', submittedAt: now, firstSubmittedAt: application.firstSubmittedAt ?? now, reference,
                slugClaim: slug, step: REVIEW_STEP, 'account.email': req.user.email,
              },
              $unset: { expiresAt: 1, changeRequest: 1 },
              $push: { history: { action: resubmitted ? 'resubmitted' : 'submitted', from, to: 'pending', actor: 'applicant', actorId: String(req.user._id), at: now } },
            }, { returnDocument: 'after', session }).lean();
            if (!saved) throw new HttpError(409, 'Your application has already been submitted');
            await createNotification({
              audience: 'individual', recipientAccount: 'admin', recipient: 'admin', type: 'vendor-application',
              title: resubmitted ? 'Seller application resubmitted' : 'New seller application',
              message: `${saved.business?.name} ${resubmitted ? 'sent its corrected application back for review' : 'applied to sell on GreenFarm'} (${reference}).`,
              link: `/admin/seller-applications/${saved._id}`,
            }, session);
            return saved;
          });
        } catch (error) {
          const conflict = error as { code?: number; keyPattern?: Record<string, unknown> };
          if (conflict.code === 11000 && conflict.keyPattern?.slugClaim) throw new HttpError(409, 'That shop address is taken. Choose another in Business information.');
          // A reference collision (very unlikely) is retried with a new one.
          if (!(conflict.code === 11000 && conflict.keyPattern?.reference && !application.reference)) throw error;
        }
      }
      if (!updated) throw new HttpError(503, 'We couldn\u2019t submit your application. Please try again.');
      void sendApplicationEmail(updated, resubmitted ? 'resubmitted' : 'received');
      res.json({
        message: 'Thank you for applying to become a GreenFarm seller. Your application has been submitted successfully. Our team will review your information and notify you once a decision has been made.',
        application: await applicantView(updated, req.user, names),
      });
    },

    /** Discards a draft and its uploads. Submitted applications can't be discarded. @returns 200 { message }. */
    discard: async (req: Request, res: Response) => {
      const removed = await SellerApplication.findOneAndDelete({ userId: req.user._id, status: 'draft' }).lean();
      if (!removed) {
        if (await SellerApplication.exists({ userId: req.user._id })) throw new HttpError(409, 'A submitted application can\u2019t be discarded');
        return void res.json({ message: 'There was no saved application' });
      }
      inBackground('Discarded seller application files', async () => {
        await deleteUnreferenced((removed.verification?.documents ?? []).map((item) => item.publicId));
        await Promise.all([deletePublicImage(removed.business?.logo?.publicId), deletePublicImage(removed.business?.cover?.publicId)]);
      });
      res.json({ message: 'Your saved application was discarded' });
    },
  };
}
