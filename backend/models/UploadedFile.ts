/**
 * Uploaded files register. Module: uploads. Written by services/uploadedFiles.ts only, never from a request body.
 *
 * One record per file the store keeps in Cloudinary since the upload checks were introduced: who it belongs to (a
 * business, a customer account or the platform), what it is for, where it is stored, what the checks found and its
 * status. Older files have no record; they are treated as unscanned where that matters (verification documents).
 *
 * Status:
 *   approved   passed every check and may be used (public pictures are only ever stored in this state)
 *   pending    a verification document stored privately, waiting for a malware scan (no scanner was available)
 *   scanning   the background sweep is scanning it now
 *   rejected   the scan found something: the stored file was deleted and the record kept as evidence
 *   failed     storing it did not complete (the stored copy, if any, was deleted again)
 * Rejected uploads that never reached storage are not recorded here; they are in the security log.
 */
import mongoose from 'mongoose';
import { UPLOAD_CATEGORIES } from '../config/uploadPolicies.js';

export const UPLOAD_STATUSES = ['pending', 'scanning', 'approved', 'rejected', 'failed'] as const;
export type UploadStatus = typeof UPLOAD_STATUSES[number];
export const OWNER_KINDS = ['vendor', 'user', 'admin', 'brand'] as const;

const schema = new mongoose.Schema({
  category: { type: String, enum: UPLOAD_CATEGORIES, required: true },
  // vendor: a business (by vendor ID); user: a customer or applicant (by user ID); admin: the platform;
  // brand: businesses that ask to advertise (nobody signed in), all under one ID so they share one storage limit.
  owner: {
    kind: { type: String, enum: OWNER_KINDS, required: true },
    id: { type: String, required: true, maxlength: 40 },
  },
  // The account that sent the file (a business has many members).
  uploadedBy: { type: String, required: true, maxlength: 40 },
  publicId: { type: String, required: true, maxlength: 300 },
  // Public pictures only; private documents have no address.
  url: { type: String, maxlength: 600 },
  delivery: { type: String, enum: ['public', 'private'], required: true },
  format: { type: String, enum: ['jpg', 'png', 'webp', 'pdf'], required: true },
  bytes: { type: Number, required: true, min: 0 },
  width: Number,
  height: Number,
  pages: Number,
  // Of the stored (rebuilt) file, and of the file as uploaded.
  sha256: { type: String, required: true, maxlength: 64 },
  originalSha256: { type: String, required: true, maxlength: 64 },
  status: { type: String, enum: UPLOAD_STATUSES, required: true },
  scan: {
    result: { type: String, enum: ['clean', 'infected', 'unscanned', 'error'], required: true },
    engine: { type: String, maxlength: 40 },
    signature: { type: String, maxlength: 120 },
    at: Date,
    attempts: { type: Number, default: 0 },
  },
  // The request that uploaded it, to match the record with the server log.
  requestId: { type: String, maxlength: 64 },
}, { timestamps: true, versionKey: false });

schema.index({ publicId: 1 }, { unique: true });
// Storage used per owner (quotas), and the sweep's queue of documents waiting for a scan.
schema.index({ 'owner.kind': 1, 'owner.id': 1, status: 1 });
schema.index({ status: 1, updatedAt: 1 });

const UploadedFile = mongoose.model('UploadedFile', schema);
export default UploadedFile;
