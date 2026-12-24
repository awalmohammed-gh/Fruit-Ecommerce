/**
 * A message from a business that wants to advertise, sent from the public page /promote-your-brand/start (2026-12-22).
 * Module: brand advertising. Nothing is ever shown to shoppers because of one: the Super Admin approves it, which makes
 * the brand and its campaign and asks the business to pay, or sends it back with a reason. Written only by
 * services/brandAdverts.ts.
 */
import mongoose, { type HydratedDocument, type InferSchemaType } from 'mongoose';
import { BRAND_LIMITS } from './Brand.js';
import { BRAND_CAMPAIGN_LIMITS, BRAND_PLACES } from './BrandCampaign.js';

export const ENQUIRY_STATUSES = ['new', 'contacted', 'approved', 'sent-back', 'closed'] as const;
/** Only in requests from before the packages. "unsure": the business left the place to GreenFarm and said its budget. */
export const ENQUIRY_PLACES = [...BRAND_PLACES, 'unsure'] as const;
export const ENQUIRY_LIMITS = { message: 1500, when: 80, budget: 60 } as const;

const schema = new mongoose.Schema({
  company: { type: String, required: true, trim: true, maxlength: BRAND_LIMITS.name },
  contactName: { type: String, required: true, trim: true, maxlength: BRAND_LIMITS.contactName },
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
  phone: { type: String, required: true, trim: true, maxlength: 25 },
  website: { type: String, trim: true, default: '', maxlength: BRAND_LIMITS.website },
  // The package it chose, with that package's places, days and price as it saw them; '' leaves the choice to GreenFarm
  // (then no places, days or price either). Missing price: there was none yet.
  package: { type: String, default: '', maxlength: 20 },
  packageName: { type: String, default: '', maxlength: 40 },
  // GreenFarm makes the picture, for the design fee (in the price).
  design: { type: Boolean, default: false },
  place: { type: String, enum: ENQUIRY_PLACES },
  startsAt: Date,
  endsAt: Date,
  days: { type: Number, min: 1 },
  price: { type: Number, min: 0 },
  // Its wide picture and its phone picture (or GIFs), at least one unless GreenFarm designs it. Deleted when the request
  // is closed or sent back, unless a campaign uses them.
  picture: { type: String, default: '', maxlength: 2048 },
  pictureId: { type: String, default: '', maxlength: 300 },
  phonePicture: { type: String, default: '', maxlength: 2048 },
  phonePictureId: { type: String, default: '', maxlength: 300 },
  // `places` and `when`: only in requests from before a place and days could be chosen (2026-12-22).
  places: { type: [{ type: String, enum: BRAND_PLACES }], default: [] },
  when: { type: String, trim: true, default: '', maxlength: ENQUIRY_LIMITS.when },
  // In its own words ("about GH₵1,000"), when it leaves the place to GreenFarm.
  budget: { type: String, trim: true, default: '', maxlength: ENQUIRY_LIMITS.budget },
  message: { type: String, required: true, trim: true, maxlength: ENQUIRY_LIMITS.message },
  status: { type: String, enum: ENQUIRY_STATUSES, default: 'new', required: true },
  handledBy: { type: String, default: '', maxlength: 254 },
  // Why it was sent back, as the business was told.
  reason: { type: String, default: '', maxlength: BRAND_CAMPAIGN_LIMITS.note },
}, { timestamps: true });

schema.index({ status: 1, createdAt: -1 });
schema.index({ createdAt: -1 });

export type BrandEnquiryDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export default mongoose.model('BrandEnquiry', schema);
