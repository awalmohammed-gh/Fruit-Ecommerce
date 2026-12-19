/**
 * File upload parsing (multer, memory storage: files are checked and forwarded to Cloudinary, never written to disk).
 * Module: uploads. Used by the admin, seller workspace and seller application routes.
 * - upload: photos, at most 2 MB (larger files get a 413 from middleware/errors.ts).
 * - documentUpload (Seller Center Phase B): one verification document, at most 4 MB. Its route maps the size error
 *   itself, because the shared message speaks of 2 MB images. Type and content checks run in the controller.
 * - coverUpload (seller onboarding redesign): one business cover picture, at most 5 MB (recommended 1600 × 600).
 *   singleFile() maps its size error to a message that names the right limit.
 */
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { HttpError } from './errors.js';

/**
 * Every upload is one file and nothing else is read from the form (Phase 17). Multer's defaults would accept any number
 * of text fields of up to 1 MB each, all held in memory, so the form is capped at one file and a few short fields.
 */
export const formLimits = { files: 1, fields: 5, fieldSize: 1024, parts: 6, headerPairs: 50 } as const;
export const upload = multer({ storage: multer.memoryStorage(), limits: { ...formLimits, fileSize: 2 * 1024 * 1024 } });
export const documentUpload = multer({ storage: multer.memoryStorage(), limits: { ...formLimits, fileSize: 4 * 1024 * 1024 } });
export const coverUpload = multer({ storage: multer.memoryStorage(), limits: { ...formLimits, fileSize: 5 * 1024 * 1024 } });

/**
 * Parses one file from `field` with `parser`, turning multer's errors into friendly ones.
 * @param tooLarge the message for a file over the parser's limit (413).
 */
export function singleFile(parser: multer.Multer, field: string, tooLarge: string): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    parser.single(field)(req, res, (error?: unknown) => {
      const failure = error as { name?: string; code?: string } | undefined;
      if (failure?.name === 'MulterError') {
        return next(new HttpError(failure.code === 'LIMIT_FILE_SIZE' ? 413 : 400, failure.code === 'LIMIT_FILE_SIZE' ? tooLarge : 'Choose one file to upload'));
      }
      next(error);
    });
  };
}
