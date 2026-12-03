import type { UploadApiOptions, UploadApiResponse } from 'cloudinary';
import cloudinary from '../config/cloudinary.js';
import { HttpError } from '../middleware/errors.js';

export type ImageKind = 'png' | 'jpeg' | 'webp' | 'ico';
/** What a file really is, from its first bytes (a browser's declared type can be anything); null when it isn't one of these. */
export function imageKind(bytes: Buffer): ImageKind | null {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && bytes.toString('ascii', 12, 16) === 'IHDR') return 'png';
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpeg';
  if (bytes.length >= 16 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  // An icon directory: reserved 0, type 1 (icon), and at least one image.
  if (bytes.length >= 6 && bytes.readUInt16LE(0) === 0 && bytes.readUInt16LE(2) === 1 && bytes.readUInt16LE(4) > 0) return 'ico';
  return null;
}
const DECLARED: Record<string, ImageKind> = {
  'image/png': 'png', 'image/jpeg': 'jpeg', 'image/webp': 'webp', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico',
};
/** True when the file's bytes really are the kind of image its declared type says. */
export const isDeclaredImage = (file: { mimetype: string; buffer: Buffer }) => DECLARED[file.mimetype] !== undefined && imageKind(file.buffer) === DECLARED[file.mimetype];

// Shared Cloudinary transport for storefront content and authenticated profile photos.
export async function uploadImage(buffer: Buffer, options: UploadApiOptions): Promise<UploadApiResponse> {
  if (!cloudinary.config().cloud_name) throw new HttpError(503, 'Image uploads are not configured on the server. Please try again later.');
  try {
    return await new Promise<UploadApiResponse>((resolve, reject) => {
      cloudinary.uploader.upload_stream({ ...options, resource_type: 'image' }, (error, uploaded) =>
        error || !uploaded ? reject(error ?? new Error('Upload failed')) : resolve(uploaded)).end(buffer);
    });
  } catch { throw new HttpError(502, 'The image could not be uploaded. Please try again.'); }
}
