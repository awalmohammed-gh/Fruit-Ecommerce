/**
 * File upload parsing (multer, memory storage: files are checked and forwarded to Cloudinary, never written to disk).
 * Module: uploads. Used by the admin, seller workspace and seller application routes.
 * - upload: photos, at most 2 MB (larger files get a 413 from middleware/errors.ts).
 * - documentUpload (Seller Center Phase B): one verification document, at most 4 MB. Its route maps the size error
 *   itself, because the shared message speaks of 2 MB images. Type and content checks run in the controller.
 */
import multer from 'multer';
export const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } });
export const documentUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 1 } });
