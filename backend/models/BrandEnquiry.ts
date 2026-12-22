/**
 * A message from a business that wants to advertise, sent from the public page /promote-your-brand (2026-12-22).
 * Module: brand advertising. Nothing is ever shown to shoppers because of one: staff read it, contact the business and,
 * if they agree, add the brand and a campaign themselves. Written only by services/brandAdverts.ts.
 */
import mongoose, { type HydratedDocument, type InferSchemaType } from 'mongoose';
import { BRAND_LIMITS } from './Brand.js';
import { BRAND_PLACES } from './BrandCampaign.js';

export const ENQUIRY_STATUSES = ['new', 'contacted', 'closed'] as const;
export const ENQUIRY_LIMITS = { message: 1500, when: 80, budget: 60 } as const;

const schema = new mongoose.Schema({
  company: { type: String, required: true, trim: true, maxlength: BRAND_LIMITS.name },
  contactName: { type: String, required: true, trim: true, maxlength: BRAND_LIMITS.contactName },
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
  phone: { type: String, required: true, trim: true, maxlength: 25 },
  website: { type: String, trim: true, default: '', maxlength: BRAND_LIMITS.website },
  places: { type: [{ type: String, enum: BRAND_PLACES }], default: [] },
  // In the business's own words ("from March, two weeks", "about GH₵1,000").
  when: { type: String, trim: true, default: '', maxlength: ENQUIRY_LIMITS.when },
  budget: { type: String, trim: true, default: '', maxlength: ENQUIRY_LIMITS.budget },
  message: { type: String, required: true, trim: true, maxlength: ENQUIRY_LIMITS.message },
  status: { type: String, enum: ENQUIRY_STATUSES, default: 'new', required: true },
  handledBy: { type: String, default: '', maxlength: 254 },
}, { timestamps: true });

schema.index({ status: 1, createdAt: -1 });
schema.index({ createdAt: -1 });

export type BrandEnquiryDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export default mongoose.model('BrandEnquiry', schema);
