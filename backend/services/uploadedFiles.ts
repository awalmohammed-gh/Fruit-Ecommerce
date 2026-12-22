/**
 * Storing checked uploads. Module: uploads. Used by the upload controllers after services/uploadSecurity.ts has
 * checked a file, by the delete helpers in services/sellerApplication.ts, by the admin document links, and by the
 * background sweep (server.ts and serverless.ts) that scans documents waiting in private storage.
 *
 * - storeUpload puts the rebuilt file in Cloudinary under a random name (never the uploaded name, never replacing
 *   another file) in a folder the server chooses, then records it in UploadedFile. If the record can't be written the
 *   stored file is deleted again, so storage and records stay in step. Each business (and each applicant) has a
 *   storage quota (UPLOAD_VENDOR_QUOTA_MB).
 * - Pictures are public; documents are "authenticated" (no public address, short signed links for admins only).
 * - scanPendingDocuments scans documents stored as "pending" once a scanner is configured: clean ones become
 *   approved; infected ones are deleted from storage, taken off the application or business that listed them, and
 *   marked rejected.
 * - Product pictures are never deleted automatically, even when a listing stops using one: orders keep showing the
 *   picture the shopper bought.
 */
import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import cloudinary from '../config/cloudinary.js';
import { uploadLimits } from '../config/uploadPolicies.js';
import SellerApplication from '../models/SellerApplication.js';
import UploadedFile, { type UploadStatus } from '../models/UploadedFile.js';
import Vendor from '../models/Vendor.js';
import { uploadImage } from './images.js';
import { scanForMalware, scannerConfigured } from './malwareScanner.js';
import { safeMessage } from './securityLog.js';
import { UploadRejected, type CheckedUpload } from './uploadSecurity.js';

export type UploadOwner = { kind: 'vendor' | 'user' | 'admin' | 'brand'; id: string };

const LIVE: UploadStatus[] = ['approved', 'pending', 'scanning'];

/** Bytes an owner keeps in storage now. */
async function storedBytes(owner: UploadOwner) {
  const [row] = await UploadedFile.aggregate<{ bytes: number }>([
    { $match: { 'owner.kind': owner.kind, 'owner.id': owner.id, status: { $in: LIVE } } },
    { $group: { _id: null, bytes: { $sum: '$bytes' } } },
  ]);
  return row?.bytes ?? 0;
}

const accountOf = (req: Request) => String(req.admin?._id ?? req.admin?.email ?? req.user?._id ?? 'unknown');

/**
 * Stores a checked file and records it.
 * @param folder the Cloudinary folder, chosen by the server (named after a vendor or user ID from the session).
 * @returns the public address (pictures only), the storage ID and the status (approved, or pending for a document
 *   that still needs a scan).
 * @throws UploadRejected 409 over the owner's quota; HttpError 503/502 when storage is unavailable or fails.
 */
export async function storeUpload(req: Request, checked: CheckedUpload, { owner, folder, delivery, transformation }: {
  owner: UploadOwner; folder: string; delivery: 'public' | 'private'; transformation?: Record<string, unknown>[];
}) {
  if (owner.kind !== 'admin' && await storedBytes(owner) + checked.bytes > uploadLimits().quotaBytes) {
    throw new UploadRejected(409, 'Your file storage is full. Remove pictures or documents you no longer need, or contact GreenFarm support.', 'quota-exceeded');
  }
  const name = randomUUID();
  const stored = await uploadImage(checked.buffer, {
    folder, public_id: name, overwrite: false, unique_filename: false,
    ...(delivery === 'private' && { type: 'authenticated' }), ...(transformation && { transformation }),
  }, delivery === 'private' ? 'The document could not be uploaded. Please try again.' : undefined);
  const publicId = stored.public_id ?? `${folder}/${name}`;
  const url = delivery === 'public' ? stored.secure_url : undefined;
  try {
    await UploadedFile.create({
      category: checked.category, owner, uploadedBy: accountOf(req), publicId, ...(url && { url }), delivery,
      format: checked.format, bytes: checked.bytes,
      ...(checked.width !== undefined && { width: checked.width, height: checked.height }), ...(checked.pages !== undefined && { pages: checked.pages }),
      sha256: checked.sha256, originalSha256: checked.originalSha256, status: checked.status,
      scan: checked.scan.status === 'clean' || checked.scan.status === 'infected'
        ? { result: checked.scan.status, engine: checked.scan.engine, at: new Date() }
        : { result: checked.scan.status === 'error' ? 'error' : 'unscanned', ...(checked.scan.status === 'error' && { at: new Date() }) },
      requestId: req.requestId,
    });
  } catch (error) {
    await destroyStored(publicId, delivery);
    throw error;
  }
  return { url, publicId, status: checked.status };
}

async function destroyStored(publicId: string, delivery: 'public' | 'private') {
  if (!cloudinary.config().cloud_name) return;
  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: 'image', ...(delivery === 'private' && { type: 'authenticated' }) });
  } catch { /* left for a later clean-up */ }
}

/**
 * Deletes a stored file that was replaced or removed, with its record. Best effort.
 * @param owner when given, only a file recorded for this owner is deleted.
 */
export async function discardUpload(publicId: string | null | undefined, delivery: 'public' | 'private', owner?: UploadOwner) {
  if (!publicId) return;
  if (owner) {
    const record = await UploadedFile.findOne({ publicId, 'owner.kind': owner.kind, 'owner.id': owner.id }).select('_id').lean();
    if (!record) return;
  }
  await destroyStored(publicId, delivery);
  await UploadedFile.deleteOne({ publicId });
}

/** The recorded upload behind a public address, if this owner uploaded it. */
export const ownedUpload = (url: string, owner: UploadOwner) =>
  UploadedFile.findOne({ url, 'owner.kind': owner.kind, 'owner.id': owner.id, status: 'approved' }).select('publicId').lean();

/**
 * The scan status of stored documents, by storage ID. Documents stored before the upload checks have no record and
 * are reported as "unscanned".
 */
export async function documentStatuses(publicIds: string[]) {
  const records = publicIds.length
    ? await UploadedFile.find({ publicId: { $in: publicIds } }).select('publicId status').lean()
    : [];
  const statuses = new Map<string, UploadStatus | 'unscanned'>(publicIds.map((id) => [id, 'unscanned']));
  for (const record of records) statuses.set(record.publicId, record.status);
  return statuses;
}

/** What a stored document's status means for the people who see it. */
export type DocumentCheck = 'approved' | 'pending' | 'rejected';
export const documentCheck = (status: UploadStatus | 'unscanned'): DocumentCheck =>
  status === 'approved' ? 'approved' : status === 'rejected' || status === 'failed' ? 'rejected' : 'pending';

// A scan that started this long ago and never finished (the function stopped) is tried again.
const STALE_SCAN_MS = 15 * 60_000;
const MAX_ATTEMPTS = 10;

/**
 * Scans documents waiting in private storage. Runs with the other background sweeps; does nothing until a scanner
 * is configured. @returns how many documents were scanned.
 */
export async function scanPendingDocuments(limit = 10) {
  if (!scannerConfigured() || !cloudinary.config().cloud_name) return 0;
  await UploadedFile.updateMany({ status: 'scanning', updatedAt: { $lt: new Date(Date.now() - STALE_SCAN_MS) } }, { $set: { status: 'pending' } });
  let scanned = 0;
  for (let index = 0; index < limit; index += 1) {
    const record = await UploadedFile.findOneAndUpdate(
      { status: 'pending', 'scan.attempts': { $lt: MAX_ATTEMPTS } },
      { $set: { status: 'scanning' }, $inc: { 'scan.attempts': 1 } },
      { sort: { updatedAt: 1 }, returnDocument: 'after' },
    ).lean();
    if (!record) break;
    try {
      const link = cloudinary.utils.private_download_url(record.publicId, record.format, {
        resource_type: 'image', type: 'authenticated', expires_at: Math.floor(Date.now() / 1000) + 300, attachment: false,
      });
      const response = await fetch(link, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(`download ${response.status}`);
      const result = await scanForMalware(Buffer.from(await response.arrayBuffer()));
      if (result.status === 'clean') {
        await UploadedFile.updateOne({ _id: record._id }, { $set: { status: 'approved', 'scan.result': 'clean', 'scan.engine': result.engine, 'scan.at': new Date() } });
      } else if (result.status === 'infected') {
        await destroyStored(record.publicId, 'private');
        // The document leaves the application and the business record, so it counts as missing and must be sent again.
        await SellerApplication.updateMany({ 'verification.documents.publicId': record.publicId }, { $pull: { 'verification.documents': { publicId: record.publicId } } });
        await Vendor.updateMany({ 'administration.documents.publicId': record.publicId }, { $pull: { 'administration.documents': { publicId: record.publicId } } });
        await UploadedFile.updateOne({ _id: record._id }, { $set: { status: 'rejected', 'scan.result': 'infected', 'scan.engine': result.engine, 'scan.signature': result.signature, 'scan.at': new Date() } });
        console.warn(JSON.stringify({ type: 'security', event: 'upload-rejected', at: new Date().toISOString(), reason: `${record.category}:malware-detected`, file: String(record._id) }));
      } else {
        await UploadedFile.updateOne({ _id: record._id }, { $set: { status: 'pending', 'scan.result': 'error', 'scan.at': new Date() } });
      }
      scanned += 1;
    } catch (error) {
      await UploadedFile.updateOne({ _id: record._id }, { $set: { status: 'pending', 'scan.result': 'error', 'scan.at': new Date() } });
      console.error(`Document scan failed: ${safeMessage(error)}`);
    }
  }
  return scanned;
}
