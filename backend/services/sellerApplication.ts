/**
 * Seller application rules (seller onboarding redesign). Module: seller onboarding.
 * Used by controllers/sellerApplicationController.ts (saving steps, uploads, submission),
 * controllers/adminSellerApplicationController.ts (review) and services/sellerApproval.ts (approval re-checks).
 *
 * - readSection(section, input, mode) reads one step of the form. "draft" (Save and exit) checks types and lengths
 *   only, so a half-typed phone number can be saved; "complete" (Continue, submit, approve) runs every rule.
 *   It returns only the known fields of that section, trimmed and normalised; anything else in the input is ignored.
 * - applicationProblems(application, context) re-runs the complete rules on what is stored and says, per section,
 *   what still needs attention. The applicant's page, submission and approval all use it, so the server alone decides
 *   whether an application is complete; the browser's step guard is only a convenience.
 * - Validation decisions: a GhanaPost GPS address and a TIN are optional but must look real when given; the ID
 *   number must match the chosen ID type; partnerships and cooperatives give a member count; a registered company
 *   must be registered and give its number; a registration certificate is required from registered companies,
 *   partnerships and cooperatives that say they are registered, and optional for individuals and sole proprietors.
 * - Verification documents (JPG, PNG or PDF, checked by services/uploadSecurity.ts) go to private Cloudinary storage
 *   ("authenticated" delivery) in a folder named after the applicant's user ID from the session. Only the storage ID
 *   is kept; nobody gets a public link. Admins get a five-minute signed link (privateDocumentLink).
 * Security: nothing here trusts an ID, owner or status from the request.
 */
import type { Request } from 'express';
import cloudinary from '../config/cloudinary.js';
import { regions } from '../config/regions.js';
import { SELLER_AGREEMENTS, agreementByKey } from '../config/sellerAgreements.js';
import { HttpError } from '../middleware/errors.js';
import { phone, text } from '../middleware/validate.js';
import {
  applicationDocumentKinds, applicationSections, businessTypes, idTypes, operationTypes, registrationStatuses,
  type ApplicationSection,
} from '../models/SellerApplication.js';
import { vendorSlug, verificationDocumentKinds } from '../models/Vendor.js';
import { discardUpload, documentCheck, documentStatuses, storeUpload } from './uploadedFiles.js';
import { checkUpload } from './uploadSecurity.js';

type Input = Record<string, unknown>;
type Mode = 'draft' | 'complete';
export type ApplicationDocumentKind = typeof applicationDocumentKinds[number];

/** A GhanaPost GPS digital address, e.g. GA-123-4567 or AK-039-5028 (two letters, then 3–4 and 4 digits). */
export const ghanaDigitalAddress = /^[A-Z]{2}-\d{3,4}-\d{4}$/;
/** A Ghana Revenue Authority TIN (P0012345678) or a Ghana Card PIN used as a TIN (GHA-123456789-0). */
export const ghanaTin = /^(?:[PCGQV]\d{10}|GHA-\d{9}-\d)$/;
export const MIN_DESCRIPTION = 20;
export const MAX_ADDITIONAL_CATEGORIES = 10;
const ID_FORMATS: Record<typeof idTypes[number], { pattern: RegExp; example: string }> = {
  ghana_card: { pattern: /^GHA-\d{9}-\d$/, example: 'GHA-123456789-0' },
  passport: { pattern: /^[A-Z]{1,2}\d{6,8}$/, example: 'G1234567' },
  drivers_licence: { pattern: /^[A-Z0-9-]{6,20}$/, example: 'the number printed on the licence' },
  voter_id: { pattern: /^[A-Z0-9-]{6,20}$/, example: 'the number printed on the card' },
};
const CATEGORY_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Business types whose registration certificate is required when they say they are registered. */
const CERTIFICATE_TYPES = new Set(['registered_company', 'partnership', 'cooperative']);

/** True when `slug` can name a new business: the right shape, and not GreenFarm's own. Taken or not is a DB check. */
export const usableSlug = (slug: string) => slug.length <= 60 && slug !== 'greenfarm' && vendorSlug.test(slug);

/** One choice from a fixed list; empty is allowed in draft mode. */
function choice<T extends string>(input: Input, key: string, options: readonly T[], label: string, mode: Mode): T | '' {
  const value = text(input, key, { max: 40 });
  if (!value) {
    if (mode === 'complete') throw new HttpError(400, `Choose ${label}`);
    return '';
  }
  if (!options.includes(value as T)) throw new HttpError(400, `Choose ${label} from the list`);
  return value as T;
}

function emailAddress(input: Input, key: string, required: boolean, label: string) {
  const value = text(input, key, { max: 254, required }).toLowerCase();
  if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new HttpError(400, `Enter a valid ${label}`);
  return value;
}

/** Phone in draft mode: only its length is checked, so a half-typed number can be saved. */
const draftPhone = (input: Input, key: string) => text(input, key, { max: 25 });

const readers: Record<Exclude<ApplicationSection, 'agreements'>, (input: Input, mode: Mode) => Record<string, unknown>> = {
  account(input, mode) {
    const complete = mode === 'complete';
    const fullName = text(input, 'fullName', { required: complete, max: 100 });
    if (complete && fullName.length < 2) throw new HttpError(400, 'Enter your full name');
    return { fullName, phone: complete ? phone(input, true, 'phone') : draftPhone(input, 'phone') };
  },

  business(input, mode) {
    const complete = mode === 'complete';
    const name = text(input, 'name', { required: complete, max: 120 });
    if (complete && name.length < 2) throw new HttpError(400, 'Enter your business or shop name');
    const slug = text(input, 'slug', { required: complete, max: 60 }).toLowerCase();
    if (complete && !usableSlug(slug)) throw new HttpError(400, 'Choose a shop address using lowercase letters, numbers and single hyphens');
    const type = choice(input, 'type', businessTypes, 'your business type', mode);
    const description = text(input, 'description', { required: complete, max: 1000 });
    if (complete && description.length < MIN_DESCRIPTION) throw new HttpError(400, `Describe your business in at least ${MIN_DESCRIPTION} characters`);
    const registrationStatus = choice(input, 'registrationStatus', registrationStatuses, 'your registration status', mode);
    const registrationNumber = text(input, 'registrationNumber', { max: 100 });
    const tin = text(input, 'tin', { max: 20 }).toUpperCase();
    const rawCount = input.memberCount;
    let memberCount: number | undefined;
    if (rawCount !== undefined && rawCount !== null && rawCount !== '') {
      memberCount = Number(rawCount);
      if (!Number.isInteger(memberCount) || memberCount < 0 || memberCount > 100000) throw new HttpError(400, 'Enter the number of partners or members as a whole number');
    }
    if (complete) {
      if (type === 'registered_company' && registrationStatus !== 'registered')
        throw new HttpError(400, 'A registered company must be registered. Choose "Registered" and give its registration number.');
      if (registrationStatus === 'registered' && !registrationNumber)
        throw new HttpError(400, 'Enter your business registration number');
      if ((type === 'partnership' || type === 'cooperative') && (memberCount === undefined || memberCount < 2))
        throw new HttpError(400, type === 'partnership' ? 'Enter how many partners the business has (at least 2)' : 'Enter how many members the cooperative has (at least 2)');
      if (tin && !ghanaTin.test(tin)) throw new HttpError(400, 'Enter the TIN as it appears on your GRA certificate, e.g. P0012345678, or your Ghana Card PIN');
    }
    return {
      name, slug, type, description, registrationStatus,
      // Numbers only mean something for the statuses and types that use them.
      registrationNumber: registrationStatus === 'not_registered' ? '' : registrationNumber,
      tin, memberCount: type === 'partnership' || type === 'cooperative' ? memberCount : undefined,
    };
  },

  location(input, mode) {
    const complete = mode === 'complete';
    const country = text(input, 'country', { max: 2 }).toUpperCase() || 'GH';
    if (country !== 'GH') throw new HttpError(400, 'GreenFarm currently accepts sellers in Ghana only');
    const region = text(input, 'region', { required: complete, max: 40 });
    if (region && !regions.includes(region)) throw new HttpError(400, 'Choose a region from the list');
    const city = text(input, 'city', { required: complete, max: 70 });
    const address = text(input, 'address', { required: complete, max: 200 });
    const digitalAddress = text(input, 'digitalAddress', { max: 20 }).toUpperCase();
    if (complete && digitalAddress && !ghanaDigitalAddress.test(digitalAddress))
      throw new HttpError(400, 'Enter the digital address as it appears on GhanaPost GPS, e.g. GA-123-4567');
    const operationType = choice(input, 'operationType', operationTypes, 'where your business operates from', mode);
    const pickupNotes = text(input, 'pickupNotes', { max: 300 });
    const businessPhone = complete ? phone(input, true, 'businessPhone') : draftPhone(input, 'businessPhone');
    const whatsapp = complete ? phone(input, true, 'whatsapp') : draftPhone(input, 'whatsapp');
    const businessEmail = complete ? emailAddress(input, 'businessEmail', true, 'business email address') : text(input, 'businessEmail', { max: 254 }).toLowerCase();
    const alternativePhone = complete ? phone(input, false, 'alternativePhone') : draftPhone(input, 'alternativePhone');
    return { country, region, city, address, digitalAddress, operationType, pickupNotes, businessPhone, whatsapp, businessEmail, alternativePhone };
  },

  categories(input, mode) {
    const primary = text(input, 'primary', { required: mode === 'complete', max: 60 }).toLowerCase();
    if (primary && !CATEGORY_SLUG.test(primary)) throw new HttpError(400, 'Choose your main category from the list');
    const raw = input.additional ?? [];
    if (!Array.isArray(raw) || raw.some((item) => typeof item !== 'string')) throw new HttpError(400, 'Choose additional categories from the list');
    const additional = [...new Set((raw as string[]).map((item) => item.trim().toLowerCase()).filter(Boolean))].filter((item) => item !== primary);
    if (additional.length > MAX_ADDITIONAL_CATEGORIES) throw new HttpError(400, `Choose at most ${MAX_ADDITIONAL_CATEGORIES} additional categories`);
    if (additional.some((item) => !CATEGORY_SLUG.test(item) || item.length > 60)) throw new HttpError(400, 'Choose additional categories from the list');
    return { primary, additional };
  },

  verification(input, mode) {
    const complete = mode === 'complete';
    const legalName = text(input, 'legalName', { required: complete, max: 120 });
    if (complete && legalName.length < 2) throw new HttpError(400, 'Enter the owner\u2019s legal name as it appears on the ID');
    const idType = choice(input, 'idType', idTypes, 'the type of ID', mode);
    const idNumber = text(input, 'idNumber', { required: complete, max: 30 }).toUpperCase().replace(/\s+/g, '');
    if (complete && idType && !ID_FORMATS[idType].pattern.test(idNumber))
      throw new HttpError(400, `Enter the ID number exactly as printed, e.g. ${ID_FORMATS[idType].example}`);
    return { legalName, idType, idNumber };
  },
};

/**
 * Reads one section of the form.
 * @param section which step; "agreements" takes { accepted: string[] } and is read by readAgreements instead.
 * @returns the section's fields only, ready to store under that section.
 * @throws HttpError 400 naming the field that needs attention.
 */
export function readSection(section: Exclude<ApplicationSection, 'agreements'>, input: Input, mode: Mode) {
  return readers[section](input, mode);
}

type StoredAgreement = { key: string; version: string; acceptedAt: Date };
/**
 * The agreements the applicant ticked, at their current versions. An agreement already accepted at its current
 * version keeps its original acceptance time; unknown keys are refused.
 * @param mode "complete" requires every agreement.
 */
export function readAgreements(input: Input, previous: StoredAgreement[], mode: Mode, now = new Date()): StoredAgreement[] {
  const raw = input.accepted ?? [];
  if (!Array.isArray(raw) || raw.some((key) => typeof key !== 'string' || !agreementByKey.has(key))) throw new HttpError(400, 'Choose agreements from the list');
  const accepted = new Set(raw as string[]);
  if (mode === 'complete' && SELLER_AGREEMENTS.some((agreement) => !accepted.has(agreement.key)))
    throw new HttpError(400, 'Read and accept every agreement to continue');
  return SELLER_AGREEMENTS.filter((agreement) => accepted.has(agreement.key)).map((agreement) => {
    const earlier = previous.find((item) => item.key === agreement.key && item.version === agreement.version);
    return { key: agreement.key, version: agreement.version, acceptedAt: earlier?.acceptedAt ?? now };
  });
}

/** Keys of the agreements accepted at their current version. */
export const currentAgreements = (stored: StoredAgreement[] | null | undefined) =>
  (stored ?? []).filter((item) => agreementByKey.get(item.key)?.version === item.version).map((item) => item.key);

// A loose shape of a stored application: enough for the completeness checks.
interface StoredApplication {
  account?: Record<string, unknown> | null;
  business?: (Record<string, unknown> & { type?: string | null; registrationStatus?: string | null }) | null;
  location?: Record<string, unknown> | null;
  categories?: { primary?: string | null; additional?: string[] | null } | null;
  verification?: (Record<string, unknown> & { documents?: { kind: string }[] | null }) | null;
  agreements?: StoredAgreement[] | null;
}
export interface CompletenessContext {
  /** True when the applicant's email is verified, or email verification isn't possible (no email delivery). */
  emailVerified: boolean;
  /** Slugs of the categories that can be chosen (active ones). */
  categories: Set<string>;
}
export type SectionProblems = Record<ApplicationSection, string | null>;

const message = (error: unknown) => (error instanceof HttpError ? error.message : 'This section needs attention');
const plain = (value: unknown) => (value && typeof value === 'object' ? { ...(value as Input) } : {});

/**
 * What each section still needs, from the stored application (null when the section is complete).
 * This is the single completeness check for the page, submission and approval.
 */
export function applicationProblems(application: StoredApplication, context: CompletenessContext): SectionProblems {
  const problems = {} as SectionProblems;
  const check = (section: ApplicationSection, run: () => void) => {
    try { run(); problems[section] = null; } catch (error) { problems[section] = message(error); }
  };
  check('account', () => {
    readers.account(plain(application.account), 'complete');
    if (!context.emailVerified) throw new HttpError(400, 'Confirm your email address with the code we send you');
  });
  check('business', () => { readers.business(plain(application.business), 'complete'); });
  check('location', () => { readers.location(plain(application.location), 'complete'); });
  check('categories', () => {
    const { primary, additional } = readers.categories(plain(application.categories), 'complete') as { primary: string; additional: string[] };
    if (![primary, ...additional].every((slug) => context.categories.has(slug)))
      throw new HttpError(400, 'One of your categories is no longer available. Choose again.');
  });
  check('verification', () => {
    readers.verification(plain(application.verification), 'complete');
    const kinds = new Set((application.verification?.documents ?? []).map((item) => item.kind));
    if (!kinds.has('id-front')) throw new HttpError(400, 'Upload a photo or scan of the owner\u2019s ID');
    const business = application.business;
    if (CERTIFICATE_TYPES.has(business?.type ?? '') && business?.registrationStatus === 'registered' && !kinds.has('business-certificate'))
      throw new HttpError(400, 'Upload your business registration certificate');
  });
  check('agreements', () => {
    const accepted = new Set(currentAgreements(application.agreements));
    if (SELLER_AGREEMENTS.some((agreement) => !accepted.has(agreement.key))) throw new HttpError(400, 'Read and accept every agreement');
  });
  return problems;
}

/** The first section with a problem, as a step number (1–6), or the review step (7) when everything is complete. */
export function firstIncompleteStep(problems: SectionProblems) {
  const index = applicationSections.findIndex((section) => problems[section]);
  return index === -1 ? applicationSections.length + 1 : index + 1;
}

/** Masks all but the last four characters, for read-only reviewers. */
export const maskIdentifier = (value?: string | null) => (value ? `${'•'.repeat(Math.max(0, value.length - 4))}${value.slice(-4)}` : '');

/** The application document kind named in the request (id-front, id-back, business-certificate, other). */
export function documentKind(value: unknown): ApplicationDocumentKind {
  const kind = applicationDocumentKinds.find((item) => item === value);
  if (!kind) throw new HttpError(400, 'Choose which document this is');
  return kind;
}

/** Any document kind a vendor record can hold, including "ghana-card" from earlier applications. */
export function vendorDocumentKind(value: unknown): typeof verificationDocumentKinds[number] {
  const kind = verificationDocumentKinds.find((item) => item === value);
  if (!kind) throw new HttpError(400, 'Choose which document this is');
  return kind;
}

/**
 * Checks a verification document (services/uploadSecurity.ts, category "verification-document": PDF, JPG or PNG,
 * real format, PDF structure, malware scan) and stores it in private Cloudinary storage. "authenticated" assets have
 * no public address; the server signs a short-lived link when an admin needs to see one, and only once the document
 * has passed a malware scan (or an admin chooses to open an unscanned one, which is recorded).
 * @param userId the applicant's ID from the session, which names the folder and owns the file.
 * @returns the storage ID, the format and size of the stored copy, and its scan status (approved or pending).
 */
export async function uploadPrivateDocument(req: Request, file: Express.Multer.File | undefined, userId: string) {
  if (!cloudinary.config().cloud_name) throw new HttpError(503, "Document uploads aren't available right now. Please try again later.");
  const checked = await checkUpload(req, file, 'verification-document');
  const stored = await storeUpload(req, checked, {
    owner: { kind: 'user', id: userId }, folder: `greenfarm/seller-applications/${userId}/documents`, delivery: 'private',
  });
  return { publicId: stored.publicId, format: checked.format, bytes: checked.bytes, status: stored.status };
}

/** How long a platform operator's link to a verification document works. */
export const DOCUMENT_LINK_SECONDS = 5 * 60;

/**
 * A short-lived link to one private document, for a platform operator. Cloudinary's signed download address stops
 * working after DOCUMENT_LINK_SECONDS; the stored asset itself never becomes public.
 * @throws HttpError 503 when Cloudinary isn't configured.
 */
export function privateDocumentLink(document: { publicId: string; format: string }) {
  if (!cloudinary.config().cloud_name) throw new HttpError(503, "Documents can't be opened right now because file storage isn't configured.");
  const expiresAt = Math.floor(Date.now() / 1000) + DOCUMENT_LINK_SECONDS;
  const url = cloudinary.utils.private_download_url(document.publicId, document.format, {
    resource_type: 'image', type: 'authenticated', expires_at: expiresAt, attachment: false,
  });
  return { url, expiresAt: new Date(expiresAt * 1000) };
}

/** Deletes a private document that was replaced or removed, with its upload record. Best effort. */
export async function deletePrivateDocument(publicId: string) {
  try { await discardUpload(publicId, 'private'); } catch { /* left for a later clean-up */ }
}

/** Deletes a public picture (logo or cover) that was replaced or removed, with its upload record. Best effort. */
export async function deletePublicImage(publicId?: string | null) {
  try { await discardUpload(publicId, 'public'); } catch { /* left for a later clean-up */ }
}

/** The reason recorded when an admin opens a document that has not passed a malware scan. */
export const UNSCANNED_VIEW_REASON = 'Opened before a malware scan passed it';

/**
 * Whether an admin may open a stored document, and its link.
 * - approved (scanned clean): a five-minute link;
 * - pending (stored without a scan, or uploaded before scanning existed): refused with 409 { scan: "pending" } unless
 *   the admin confirms (`acceptUnscanned`, ?unscanned=accept), which the caller records with UNSCANNED_VIEW_REASON;
 * - rejected (the scan found malware; the file is gone): 410, never a link.
 */
export async function reviewDocumentLink(document: { publicId: string; format: string }, acceptUnscanned: boolean) {
  const scan = documentCheck((await documentStatuses([document.publicId])).get(document.publicId) ?? 'unscanned');
  if (scan === 'rejected') throw new HttpError(410, 'This document failed our security checks and was removed. Ask the seller to upload it again.', { scan });
  if (scan === 'pending' && !acceptUnscanned) {
    throw new HttpError(409, "This document hasn't passed a malware scan yet. Open it only if you can't wait for the scan; opening it will be recorded.", { scan });
  }
  return { ...privateDocumentLink(document), scan };
}

/** The scan state of each stored document, for the people who see the list (applicant and admins). */
export async function documentChecks(publicIds: string[]) {
  const statuses = await documentStatuses(publicIds);
  return new Map([...statuses].map(([id, status]) => [id, documentCheck(status)]));
}
