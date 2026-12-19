/**
 * LEGACY (seller onboarding redesign): applications are now models/SellerApplication.ts, where a draft is an application
 * with status "draft". Nothing writes this collection any more. It is kept only so an unfinished draft saved with the
 * previous form is copied into a new application on its owner's next visit (controllers/sellerApplicationController.ts)
 * and then deleted; the rest expire on their own (TTL below). Remove this model once none are left.
 *
 * An unfinished seller application, saved so the applicant can leave and come back (Seller Center Phase B).
 * Module: seller onboarding. Written and read only by controllers/sellerApplicationController.ts for the signed-in
 * user (GET/PUT/DELETE /api/vendors/application/draft and the document uploads); submitting the application
 * (POST /api/vendors/apply) reads its verification documents and deletes it in the same transaction.
 *
 * One draft per user account (unique userId), so a draft can never be read or changed by anyone else: the user ID
 * always comes from the session, never from the request. The values are what the applicant typed so far and are
 * checked for type and length only; the full checks run when the application is submitted.
 * Drafts expire 30 days after their last save (TTL index on expiresAt). Uploaded verification documents are listed
 * here by their private storage ID only; they are copied to the vendor record on submission.
 */
import mongoose, { type InferSchemaType } from 'mongoose';
import { verificationDocument } from './Vendor.js';

export const DRAFT_DAYS = 30;
export const draftFields = [
  'businessName', 'slug', 'businessCategory', 'description', 'businessPhone', 'whatsapp', 'registrationNumber', 'logo',
  'region', 'city', 'address', 'digitalAddress', 'pickupNotes',
] as const;
export type DraftField = typeof draftFields[number];

const text = (maxlength: number) => ({ type: String, trim: true, default: '', maxlength });

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, immutable: true },
  // The step the applicant was on (1 account, 2 business, 3 location, 4 verification, 5 review).
  step: { type: Number, min: 1, max: 5, default: 1 },
  data: {
    businessName: text(120), slug: text(60), businessCategory: text(80), description: text(1000),
    businessPhone: text(25), whatsapp: text(25), registrationNumber: text(100), logo: text(2048),
    region: text(40), city: text(70), address: text(200), digitalAddress: text(20), pickupNotes: text(300),
  },
  documents: { type: [verificationDocument], default: [] },
  expiresAt: { type: Date, required: true },
}, { timestamps: true, versionKey: false });

// MongoDB removes a draft once expiresAt has passed.
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type SellerApplicationDraftRecord = InferSchemaType<typeof schema>;
export const draftExpiry = () => new Date(Date.now() + DRAFT_DAYS * 24 * 60 * 60 * 1000);
export default mongoose.model('SellerApplicationDraft', schema);
