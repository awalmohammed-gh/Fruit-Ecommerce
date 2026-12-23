/**
 * Upload parsing for every upload endpoint. Module: uploads.
 * acceptUpload(category, field) returns the middleware for one route:
 *   1. refuses with 429 an account (or address) that had UPLOAD_REJECTION_LIMIT files refused in 15 minutes, before
 *      anything is read; each refused file counts (services/uploadSecurity.ts reports them here);
 *   2. reads one file (or, for the one form with several file boxes, one for each: then req.files), held in memory
 *      only, each at most the category's size limit (config/uploadPolicies.ts),
 *      with the form capped to that file and a few short fields (formLimits). File names are read as UTF-8, so
 *      look-alike and direction-changing characters reach the name check intact.
 * The route's own rate limit and permission checks run before this.
 */
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { uploadPolicy, type UploadCategory } from '../config/uploadPolicies.js';
import { logRejection, uploadRejections, uploaderKey, UPLOAD_MESSAGES } from '../services/uploadSecurity.js';
import { formLimits } from './multer.js';
import { HttpError } from './errors.js';

/**
 * @param category the upload category, or a function choosing it from the request (the admin upload's ?folder=).
 * @param field the form field holding the file, or a list of fields that may each hold one.
 * @param fieldSize the longest text field, in bytes, for the one form that sends its details together with the file.
 */
export function acceptUpload(category: UploadCategory | ((req: Request) => UploadCategory), field: string | string[], fieldSize: number = formLimits.fieldSize): RequestHandler {
  const parsers = new Map<UploadCategory, RequestHandler>();
  const parserFor = (chosen: UploadCategory) => {
    let parser = parsers.get(chosen);
    if (!parser) {
      const files = typeof field === 'string' ? 1 : field.length;
      const form = multer({
        storage: multer.memoryStorage(), defParamCharset: 'utf8',
        limits: { ...formLimits, files, parts: formLimits.fields + files, fieldSize, fileSize: uploadPolicy(chosen).maxBytes },
      });
      parser = typeof field === 'string' ? form.single(field) : form.fields(field.map((name) => ({ name, maxCount: 1 })));
      parsers.set(chosen, parser);
    }
    return parser;
  };
  return async (req: Request, res: Response, next: NextFunction) => {
    try { await uploadRejections.check(res, uploaderKey(req)); } catch (error) { return next(error); }
    const chosen = typeof category === 'function' ? category(req) : category;
    parserFor(chosen)(req, res, (error?: unknown) => {
      const failure = error as { name?: string; code?: string } | undefined;
      if (!error) return next();
      // A form the parser can't read (a malformed part, a broken header) is the sender's problem, not a server error.
      // Counted before answering, so the next request already sees it.
      if (failure?.name !== 'MulterError') {
        void logRejection(req, chosen, 'form-unreadable').then(() =>
          next(new HttpError(400, "This upload couldn't be read. Please choose the file again.", {}, 'form')));
        return;
      }
      const tooLarge = failure.code === 'LIMIT_FILE_SIZE';
      void logRejection(req, chosen, tooLarge ? 'too-large' : `form-${String(failure.code).toLowerCase()}`).then(() =>
        next(new HttpError(tooLarge ? 413 : 400, tooLarge ? UPLOAD_MESSAGES.tooLarge : 'Upload one file at a time.', {}, tooLarge ? 'too-large' : 'form')));
    });
  };
}
