/**
 * An outside business that pays GreenFarm to advertise (2026-12-22). Module: brand advertising (BRAND_ADVERTISING.md).
 * It is not a seller and has no account: staff keep its details here. Written only by services/brandAdverts.ts.
 * Contact details are private: only staff with the marketing duty read them, never shoppers.
 * `suspended`: none of its campaigns may run (services/brandAdverts.ts campaignState) until it is active again.
 */
import mongoose, { type HydratedDocument, type InferSchemaType } from 'mongoose';

export const BRAND_STATUSES = ['active', 'suspended'] as const;
export const BRAND_LIMITS = { name: 100, contactName: 80, business: 80, website: 300, notes: 1000 } as const;

const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: BRAND_LIMITS.name },
  // The name in small letters with single spaces, so the same brand isn't added twice.
  key: { type: String, required: true, maxlength: BRAND_LIMITS.name },
  contactName: { type: String, required: true, trim: true, maxlength: BRAND_LIMITS.contactName },
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
  phone: { type: String, required: true, trim: true, maxlength: 25 },
  website: { type: String, trim: true, default: '', maxlength: BRAND_LIMITS.website },
  // What it sells, in a few words ("Cooking oil").
  business: { type: String, trim: true, default: '', maxlength: BRAND_LIMITS.business },
  notes: { type: String, trim: true, default: '', maxlength: BRAND_LIMITS.notes },
  status: { type: String, enum: BRAND_STATUSES, default: 'active', required: true },
  createdBy: { type: String, required: true, maxlength: 254, immutable: true },
}, { timestamps: true, optimisticConcurrency: true });

schema.index({ key: 1 }, { unique: true });
schema.index({ createdAt: -1 });

export type BrandDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export default mongoose.model('Brand', schema);
