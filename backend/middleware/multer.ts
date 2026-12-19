/**
 * Form limits shared by every upload. Module: uploads. The parsers themselves are made per upload category by
 * middleware/uploads.ts (acceptUpload), with the size limit from config/uploadPolicies.ts. Files are held in memory
 * while they are checked and are never written to disk.
 *
 * Every upload is one file and nothing else is read from the form (Phase 17). Multer's defaults would accept any number
 * of text fields of up to 1 MB each, all held in memory, so the form is capped at one file and a few short fields.
 */
export const formLimits = { files: 1, fields: 5, fieldSize: 1024, parts: 6, headerPairs: 50 } as const;
