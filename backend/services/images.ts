/**
 * Cloudinary transport for uploads. Module: uploads. Files reach it only through services/uploadedFiles.ts
 * (storeUpload), after services/uploadSecurity.ts has checked and rebuilt them; scripts/moveImagesToCloudinary.ts
 * uses it for the store's own catalogue pictures.
 */
import type { UploadApiOptions, UploadApiResponse } from 'cloudinary';
import cloudinary from '../config/cloudinary.js';
import { HttpError } from '../middleware/errors.js';

/** Uploads one file as an image resource (PDFs are image resources in Cloudinary too). */
export async function uploadImage(buffer: Buffer, options: UploadApiOptions, failure = 'The image could not be uploaded. Please try again.'): Promise<UploadApiResponse> {
  if (!cloudinary.config().cloud_name) throw new HttpError(503, 'Image uploads are not configured on the server. Please try again later.');
  try {
    return await new Promise<UploadApiResponse>((resolve, reject) => {
      cloudinary.uploader.upload_stream({ ...options, resource_type: 'image' }, (error, uploaded) =>
        error || !uploaded ? reject(error ?? new Error('Upload failed')) : resolve(uploaded)).end(buffer);
    });
  } catch { throw new HttpError(502, failure); }
}
