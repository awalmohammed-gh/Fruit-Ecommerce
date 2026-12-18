/**
 * Seller application rules (Seller Center Phase B). Module: seller onboarding.
 * Used by controllers/sellerApplicationController.ts (drafts, address check, uploads) and by
 * controllers/vendorOnboardingController.ts (submitting the application).
 *
 * - applicationFields(body, "draft") reads a partly filled form: every field optional, checked for type and length.
 * - applicationFields(body, "submit") reads a finished one: required fields, Ghana regions, phone numbers, a
 *   GhanaPost digital address and an HTTPS logo. The same field names are used by the form, the draft and the API.
 * - Verification documents (Ghana Card or business registration certificate, both optional) are checked by their
 *   bytes (JPG, PNG or PDF, at most 4 MB) and uploaded to private Cloudinary storage ("authenticated" delivery), in a
 *   folder named after the applicant's user ID from the session. Only the storage ID is kept; nobody gets a public
 *   link. Viewing one needs a short-lived signed link made by the server for a platform admin (Phase C).
 * Security: nothing here trusts an ID, owner or status from the request. Fields not listed are ignored.
 */
import type { UploadApiResponse } from 'cloudinary';
import cloudinary from '../config/cloudinary.js';
import { regions } from '../config/regions.js';
import { HttpError } from '../middleware/errors.js';
import { phone, text } from '../middleware/validate.js';
import { vendorSlug, verificationDocumentKinds } from '../models/Vendor.js';
import { draftFields, type DraftField } from '../models/SellerApplicationDraft.js';
import { imageKind } from './images.js';

type Body = Record<string, unknown>;
export type VerificationDocumentKind = typeof verificationDocumentKinds[number];

const LIMITS: Record<DraftField, number> = {
  businessName: 120, slug: 60, businessCategory: 80, description: 1000, businessPhone: 25, whatsapp: 25,
  registrationNumber: 100, logo: 2048, region: 40, city: 70, address: 200, digitalAddress: 20, pickupNotes: 300,
};
/** A GhanaPost GPS digital address, e.g. GA-123-4567 or AK-039-5028 (two letters, then 3–4 and 4 digits). */
export const ghanaDigitalAddress = /^[A-Z]{2}-\d{3,4}-\d{4}$/;
export const MIN_DESCRIPTION = 20;

/** True when `slug` can name a new business: the right shape, and not GreenFarm's own. Taken or not is a DB check. */
export const usableSlug = (slug: string) => slug.length <= 60 && slug !== 'greenfarm' && vendorSlug.test(slug);

function httpsImage(value: string) {
  if (!value) return value;
  let url: URL;
  try { url = new URL(value); } catch { throw new HttpError(400, 'Upload your logo again, or leave it out'); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new HttpError(400, 'Upload your logo again, or leave it out');
  return value;
}

/**
 * Reads the application's fields from a request body.
 * @param mode "draft": all optional, only types and lengths are checked (a half-typed phone number may be saved).
 *   "submit": everything the application needs, fully checked.
 * @returns only the known fields, trimmed (slug lower-cased, digital address upper-cased).
 * @throws HttpError 400 with a message naming the field that needs attention.
 */
export function applicationFields(body: Body, mode: 'draft' | 'submit'): Record<DraftField, string> {
  const fields = {} as Record<DraftField, string>;
  if (mode === 'draft') {
    for (const key of draftFields) fields[key] = text(body, key, { max: LIMITS[key] });
    fields.slug = fields.slug.toLowerCase();
    fields.digitalAddress = fields.digitalAddress.toUpperCase();
    if (fields.region && !regions.includes(fields.region)) throw new HttpError(400, 'Choose a region from the list');
    return fields;
  }
  fields.businessName = text(body, 'businessName', { required: true, max: 120 });
  fields.slug = text(body, 'slug', { required: true, max: 60 }).toLowerCase();
  if (!usableSlug(fields.slug)) throw new HttpError(400, 'Choose a shop address using lowercase letters, numbers and hyphens');
  fields.businessCategory = text(body, 'businessCategory', { required: true, max: 80 });
  fields.description = text(body, 'description', { required: true, max: 1000 });
  if (fields.description.length < MIN_DESCRIPTION) throw new HttpError(400, `Describe your business in at least ${MIN_DESCRIPTION} characters`);
  fields.businessPhone = phone(body, true, 'businessPhone');
  fields.whatsapp = phone(body, false, 'whatsapp');
  fields.registrationNumber = text(body, 'registrationNumber', { max: 100 });
  fields.logo = httpsImage(text(body, 'logo', { max: 2048 }));
  fields.region = text(body, 'region', { required: true, max: 40 });
  if (!regions.includes(fields.region)) throw new HttpError(400, 'Choose a region from the list');
  fields.city = text(body, 'city', { required: true, max: 70 });
  fields.address = text(body, 'address', { required: true, max: 200 });
  fields.digitalAddress = text(body, 'digitalAddress', { max: 20 }).toUpperCase();
  if (fields.digitalAddress && !ghanaDigitalAddress.test(fields.digitalAddress)) {
    throw new HttpError(400, 'Enter the digital address as it appears on GhanaPost GPS, e.g. GA-123-4567');
  }
  fields.pickupNotes = text(body, 'pickupNotes', { max: 300 });
  return fields;
}

export const DOCUMENT_MAX_BYTES = 4 * 1024 * 1024;
const DOCUMENT_TYPES: Record<string, 'jpg' | 'png' | 'pdf'> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' };

/**
 * Checks a verification document: present, at most 4 MB, declared as JPG, PNG or PDF, and really one by its first
 * bytes (a renamed file is refused).
 * @returns the file format to store.
 */
export function checkedDocument(file: Express.Multer.File | undefined) {
  if (!file) throw new HttpError(400, 'Choose a file to upload');
  if (file.size > DOCUMENT_MAX_BYTES) throw new HttpError(400, 'The file must be 4 MB or smaller');
  const format = DOCUMENT_TYPES[file.mimetype];
  if (!format) throw new HttpError(400, 'Upload a PDF, JPG or PNG file');
  const actual = file.buffer.subarray(0, 5).toString('ascii') === '%PDF-' ? 'pdf'
    : imageKind(file.buffer) === 'jpeg' ? 'jpg' : imageKind(file.buffer) === 'png' ? 'png' : null;
  if (actual !== format) throw new HttpError(400, "That file isn't a valid PDF, JPG or PNG");
  return format;
}

/** The kind named in the request, if it is one we collect. */
export function documentKind(value: unknown): VerificationDocumentKind {
  const kind = verificationDocumentKinds.find((item) => item === value);
  if (!kind) throw new HttpError(400, 'Choose which document this is');
  return kind;
}

/**
 * Uploads a verification document to private Cloudinary storage. "authenticated" assets have no public address;
 * the server signs a short-lived link when an admin needs to see one.
 * @param userId the applicant's ID from the session, which names the folder.
 */
export async function uploadPrivateDocument(buffer: Buffer, userId: string, kind: VerificationDocumentKind) {
  if (!cloudinary.config().cloud_name) throw new HttpError(503, "Document uploads aren't available right now. You can submit without them and add them later.");
  try {
    return await new Promise<UploadApiResponse>((resolve, reject) => {
      cloudinary.uploader.upload_stream({
        folder: `greenfarm/seller-applications/${userId}/documents`, public_id: `${kind}-${Date.now()}`,
        type: 'authenticated', resource_type: 'image',
      }, (error, uploaded) => (error || !uploaded ? reject(error ?? new Error('Upload failed')) : resolve(uploaded))).end(buffer);
    });
  } catch { throw new HttpError(502, 'The document could not be uploaded. Please try again.'); }
}

/** How long a platform operator's link to a verification document works. */
export const DOCUMENT_LINK_SECONDS = 5 * 60;

/**
 * A short-lived link to one private document, for a platform operator (Seller Center Phase C). Cloudinary's signed
 * download address stops working after DOCUMENT_LINK_SECONDS; the stored asset itself never becomes public.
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

/** Deletes a private document that was replaced or removed. Best effort: a failure leaves an unused private file. */
export async function deletePrivateDocument(publicId: string) {
  if (!cloudinary.config().cloud_name) return;
  try { await cloudinary.uploader.destroy(publicId, { type: 'authenticated', resource_type: 'image' }); } catch { /* left for a later clean-up */ }
}
