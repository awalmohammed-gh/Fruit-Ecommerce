/**
 * The marketplace vendor registry. A vendor's stable MongoDB ID owns business records.
 * Public profile fields are selected explicitly. Platform contact and verification data live
 * in an excluded subdocument, while approval and operating state have separate meanings.
 * Phase 10: trustedSeller lets a seller's listings skip review. Only a platform operator with vendors:manage sets it,
 * with a reason (PATCH /api/admin/vendors/:vendorId/trust); sellers can see it but never change it.
 * Seller Center Phase B: the guided application also saves the business's private location (region, city, address,
 * GhanaPost digital address, pickup directions), when and which version of the seller terms the owner accepted, and
 * optional verification documents (a Ghana Card or business registration certificate). All of it sits in the
 * excluded administration subdocument: never public, never in the seller's /mine summary, only for the platform.
 * Documents are kept in private Cloudinary storage ("authenticated" delivery); only their storage ID is stored here.
 */
import mongoose, { type ClientSession, type Types } from "mongoose";
import { GREENFARM_VENDOR_ID } from "../config/vendorOwnership.js";

export const vendorSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const vendorStatuses = ["pending", "approved", "rejected", "suspended"] as const;
export const vendorOperatingStatuses = ["active", "paused"] as const;
export const vendorVerificationStatuses = ["unverified", "verified", "rejected"] as const;

/** A verification document from the application: the private Cloudinary asset's ID, never a public link. */
export const verificationDocumentKinds = ["ghana-card", "business-certificate"] as const;
export const verificationDocument = new mongoose.Schema({
  kind: { type: String, enum: verificationDocumentKinds, required: true },
  // Private ("authenticated") Cloudinary asset. Viewing it needs a short-lived signed link made by the server.
  publicId: { type: String, required: true, maxlength: 300 },
  format: { type: String, enum: ["jpg", "png", "pdf"], required: true },
  // The file name as the applicant chose it, for the admin's reference only.
  name: { type: String, trim: true, maxlength: 120, default: "" },
  bytes: { type: Number, min: 0 },
  uploadedAt: { type: Date, required: true },
}, { _id: false });

// Private registry data: contact, verification, the application's location and terms acceptance.
const administration = new mongoose.Schema({
  email: { type: String, trim: true, lowercase: true, maxlength: 254, match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
  phone: { type: String, trim: true, maxlength: 25 },
  whatsapp: { type: String, trim: true, maxlength: 25 },
  registrationNumber: { type: String, trim: true, maxlength: 100 },
  registrationCountry: { type: String, trim: true, uppercase: true, match: /^[A-Z]{2}$/ },
  verificationStatus: { type: String, enum: vendorVerificationStatuses, default: "unverified" },
  reviewedAt: Date,
  reviewedBy: { type: String, maxlength: 254 },
  // Seller Center Phase B: where the business is and where orders are collected.
  region: { type: String, trim: true, maxlength: 40 },
  city: { type: String, trim: true, maxlength: 100 },
  address: { type: String, trim: true, maxlength: 200 },
  digitalAddress: { type: String, trim: true, uppercase: true, maxlength: 20 },
  pickupNotes: { type: String, trim: true, maxlength: 300 },
  // The seller terms the owner agreed to when applying (config/sellerTerms.ts).
  termsAcceptedAt: Date,
  termsVersion: { type: String, maxlength: 20 },
  documents: { type: [verificationDocument], default: undefined },
}, { _id: false });

export const publicVendorFields = "slug name description logo coverImage location businessCategory";
// Phase 2 approved records that predate operating status remain available.
export const availableVendorStatus = {
  status: 'approved' as const,
  operationalStatus: { $in: ['active', null] as const },
  // Earlier vendors already used the workspace and have no onboarding checklist.
  $or: [{ selfService: { $ne: true } }, { profileCompletedAt: { $type: 'date' as const } }],
};

const schema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: true,
      immutable: true,
      trim: true,
      lowercase: true,
      match: vendorSlug,
      maxlength: 60,
      unique: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    // Registry contact and membership authorization are separate relationships.
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", immutable: true, select: false },
    registrationEmail: { type: String, trim: true, lowercase: true, maxlength: 254, immutable: true, select: false },
    selfService: { type: Boolean, default: false, immutable: true },
    profileCompletedAt: Date,
    reviewReason: { type: String, trim: true, maxlength: 500, select: false },
    commerceRevision: { type: Number, default: 0, select: false },
    description: { type: String, trim: true, maxlength: 1000, default: "" },
    logo: { type: String, trim: true, maxlength: 2048, default: "" },
    coverImage: { type: String, trim: true, maxlength: 2048, default: "" },
    // Only a city/region label belongs in the public profile.
    location: { type: String, trim: true, maxlength: 120, default: "" },
    businessCategory: { type: String, trim: true, maxlength: 80, default: "" },
    administration: { type: administration, select: false },
    operationalStatus: { type: String, enum: vendorOperatingStatuses, default: "active", required: true },
    // Phase 10: a trusted seller's new listings and content edits go live without waiting for review. Set only by a
    // platform operator with vendors:manage, with a reason recorded in VendorActivity ("trust-changed").
    trustedSeller: { type: Boolean, default: false },
    status: {
      type: String,
      enum: vendorStatuses,
      default: "pending",
      required: true,
    },
    // Has no effect on the platform admin's preferences.
    lowStockThreshold: {
      type: Number,
      min: 1,
      max: 100000,
      default: 10,
      validate: Number.isInteger,
    },
  },
  { timestamps: true, versionKey: false },
);

// Only new registrations claim an email in this field. Legacy contact records may already share addresses.
schema.index({ registrationEmail: 1 }, { unique: true, partialFilterExpression: { registrationEmail: { $type: 'string' } } });
schema.index({ status: 1, _id: -1 });
schema.index({ status: 1, createdAt: -1, _id: -1 }); // Public seller directory, newest first.
schema.index({ 'administration.email': 1 });
const Vendor = mongoose.model("Vendor", schema);

/** Serialize publication and checkout with lifecycle changes by writing the same registry row. */
export function lockSellingVendor(vendorId: Types.ObjectId, session: ClientSession) {
  return Vendor.findOneAndUpdate(
    { _id: vendorId, ...availableVendorStatus },
    { $inc: { commerceRevision: 1 } },
    { session, timestamps: false },
  ).select('name slug trustedSeller').lean();
}

/** Existing fulfilment and staff acceptance require approval but can continue while sales are paused. */
export function lockApprovedVendor(vendorId: Types.ObjectId, session: ClientSession) {
  return Vendor.findOneAndUpdate({ _id: vendorId, status: 'approved' }, {
    $inc: { commerceRevision: 1 },
  }, { session, timestamps: false }).select('slug').lean();
}

/** Seeds the built-in seller once. Looking up by the fixed ID makes concurrent bootstraps safe. */
export async function ensureGreenFarmVendor() {
  const now = new Date();
  try {
    await Vendor.updateOne(
      { _id: GREENFARM_VENDOR_ID },
      {
        $setOnInsert: {
          slug: "greenfarm",
          name: "GreenFarm",
          status: "approved",
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true, timestamps: false },
    );
  } catch (error) {
    // Another cold start can win the upsert. A conflicting slug on another ID must still fail.
    if (
      (error as { code?: number }).code !== 11000 ||
      !(await Vendor.exists({ _id: GREENFARM_VENDOR_ID }))
    )
      throw error;
  }
}

export default Vendor;
