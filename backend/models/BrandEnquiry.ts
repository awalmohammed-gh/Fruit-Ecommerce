/**
 * A message from a business that wants to advertise, sent from the public page /promote-your-brand (2026-12-22).
 * Module: brand advertising. Nothing is ever shown to shoppers because of one: staff read it, contact the business and,
 * if they agree, add the brand and a campaign themselves. Written only by services/brandAdverts.ts.
 */
import mongoose, { type HydratedDocument, type InferSchemaType } from 'mongoose';
import { BRAND_LIMITS } from './Brand.js';
import { BRAND_PLACES } from './BrandCampaign.js';

export const ENQUIRY_STATUSES = ['new', 'contacted', 'closed'] as const;
/** "unsure": the business leaves the place to GreenFarm and says its budget instead. */
export const ENQUIRY_PLACES = [...BRAND_PLACES, 'unsure'] as const;
export const ENQUIRY_LIMITS = { message: 1500, when: 80, budget: 60 } as const;

const schema = new mongoose.Schema({
  company: { type: String, required: true, trim: true, maxlength: BRAND_LIMITS.name },
  contactName: { type: String, required: true, trim: true, maxlength: BRAND_LIMITS.contactName },
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
  phone: { type: String, required: true, trim: true, maxlength: 25 },
  website: { type: String, trim: true, default: '', maxlength: BRAND_LIMITS.website },
  // What it chose: a place, a start and a number of days, and the price it was shown (missing: no price yet).
  place: { type: String, enum: ENQUIRY_PLACES },
  startsAt: Date,
  endsAt: Date,
  days: { type: Number, min: 1 },
  price: { type: Number, min: 0 },
  // Its picture or GIF, if it sent one; deleted when the request is closed, unless a campaign uses it.
  picture: { type: String, default: '', maxlength: 2048 },
  pictureId: { type: String, default: '', maxlength: 300 },
  // `places` and `when`: only in requests from before a place and days could be chosen (2026-12-22).
  places: { type: [{ type: String, enum: BRAND_PLACES }], default: [] },
  when: { type: String, trim: true, default: '', maxlength: ENQUIRY_LIMITS.when },
  // In its own words ("about GH₵1,000"), when it leaves the place to GreenFarm.
  budget: { type: String, trim: true, default: '', maxlength: ENQUIRY_LIMITS.budget },
  message: { type: String, required: true, trim: true, maxlength: ENQUIRY_LIMITS.message },
  status: { type: String, enum: ENQUIRY_STATUSES, default: 'new', required: true },
  handledBy: { type: String, default: '', maxlength: 254 },
}, { timestamps: true });

schema.index({ status: 1, createdAt: -1 });
schema.index({ createdAt: -1 });

export type BrandEnquiryDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export default mongoose.model('BrandEnquiry', schema);
