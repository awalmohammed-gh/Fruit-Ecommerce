/**
 * Upload validation: one pipeline for every uploaded file. Module: uploads.
 * Used by the upload controllers through services/uploadedFiles.ts (storeUpload); middleware/uploads.ts parses the
 * form first (one file, size limit per category).
 *
 * A file is held in memory (never on disk, never in storage) while it is checked, in this order:
 *   1. name: no control or direction-changing characters, no path, no dangerous extension anywhere in it
 *      ("invoice.pdf.exe", "photo.php.jpg"), and an extension that fits what the file really is;
 *   2. format: what the file is comes from its bytes (file-type and known signatures), never from its name or the
 *      browser's declared type, and must be on the category's allowlist; the extension and declared type must agree;
 *      programs, scripts, HTML and SVG are refused by name;
 *   3. structure: images must decode completely (sharp) within the pixel and side limits; PDFs go through
 *      services/pdfInspection.ts (no scripts, attachments, actions or encryption; a page limit);
 *   4. malware scan (services/malwareScanner.ts) of the file as uploaded;
 *   5. rebuild: images are decoded and encoded again (orientation applied, then EXIF, GPS, comments and every other
 *      piece of metadata dropped; transparency kept), so the stored file holds pixels only, never the uploaded bytes.
 *      PDFs are written back by pdf-lib.
 * The whole check has a time limit and only UPLOAD_MAX_CONCURRENT files are checked at once per server instance.
 *
 * Scanning: documents must be scanned; when no scanner is configured or it fails, the document is still accepted
 * but stored privately with the status "pending" until a scan passes it (see services/uploadedFiles.ts). Images are
 * scanned when a scanner is configured (a failed scan refuses the image); without one, rebuilding is their
 * protection. A rejection is logged as an "upload-rejected" security event and counts towards the account's limit
 * of refused uploads (middleware/uploads.ts). Passing these checks lowers the risk; it does not prove a file is safe.
 */
import { createHash } from 'node:crypto';
import type { Request } from 'express';
import { fileTypeFromBuffer } from 'file-type';
import type { Metadata } from 'sharp';
import {
  KIND_EXTENSIONS, KIND_TYPES, uploadLimits, type FileKind, type UploadCategory, type UploadPolicy, uploadPolicy,
} from '../config/uploadPolicies.js';
import { HttpError } from '../middleware/errors.js';
import { failureLock } from '../middleware/rateLimit.js';
import { scanForMalware, type ScanResult } from './malwareScanner.js';
import { inspectPdf, PdfRejected } from './pdfInspection.js';
import { safeMessage, securityLog } from './securityLog.js';

/**
 * sharp (the image library) is a native module, so it is loaded the first time a picture is checked, never when the
 * API starts: if it can't load on a server, picture uploads are refused (503, "couldn't process this file
 * securely") and everything else keeps working. It is never skipped: an image that can't be rebuilt is not stored.
 */
let sharpLoading: Promise<typeof import('sharp').default> | null = null;
function loadSharp() {
  sharpLoading ??= import('sharp').then(({ default: sharp }) => {
    sharp.cache(false);
    sharp.concurrency(1);
    return sharp;
  }).catch((error: unknown) => {
    sharpLoading = null;
    console.error(`Image processing is unavailable: ${safeMessage(error)}`);
    throw reject(503, UPLOAD_MESSAGES.processing, 'processing-unavailable');
  });
  return sharpLoading;
}

export const UPLOAD_MESSAGES = {
  unsupportedImage: 'This file format is not supported. Please upload a JPG, PNG, or WebP image.',
  unsupportedMoving: 'This file format is not supported. Please upload a JPG, PNG, WebP or GIF image.',
  unsupportedDocument: 'This file format is not supported. Please upload a PDF, JPG, or PNG file.',
  unverified: "We couldn't verify this file's format. Please upload a valid image or document.",
  failedChecks: 'This file failed our security checks. Please upload a different file.',
  tooLarge: 'This file exceeds the maximum allowed upload size.',
  processing: "We couldn't process this file securely. Please try another file.",
} as const;

export type RejectionReason =
  | 'missing-file' | 'empty-file' | 'unsafe-name' | 'dangerous-extension' | 'extension-mismatch' | 'type-mismatch'
  | 'executable' | 'script' | 'svg-unsupported' | 'unsupported-format' | 'unknown-format' | 'too-large'
  | 'image-corrupt' | 'image-too-many-pixels' | 'image-too-large-dimensions'
  | 'malware-detected' | 'scan-failed' | 'processing-timeout' | 'processing-busy' | 'processing-failed' | 'processing-unavailable'
  | 'quota-exceeded' | PdfRejected['problem'];

/** A refused upload: the message is for people, `reason` is the code kept in the security log. */
export class UploadRejected extends HttpError {
  constructor(status: number, message: string, public reason: RejectionReason) { super(status, message, { reason }, reason); }
}

// Extensions that are never acceptable anywhere in a file name: programs, scripts, web pages and archives. (SVG is
// refused by its content, with the "format not supported" message.)
const DANGEROUS_EXTENSIONS = new Set([
  'exe', 'dll', 'com', 'bat', 'cmd', 'scr', 'pif', 'cpl', 'msi', 'msp', 'msc', 'jar', 'apk', 'app', 'dmg', 'deb', 'rpm',
  'sh', 'bash', 'zsh', 'ps1', 'psm1', 'vbs', 'vbe', 'js', 'mjs', 'cjs', 'jse', 'wsf', 'wsh', 'hta', 'lnk', 'reg', 'scf',
  'php', 'php3', 'php4', 'php5', 'phtml', 'phar', 'asp', 'aspx', 'jsp', 'jspx', 'cgi', 'pl', 'py', 'rb',
  'html', 'htm', 'xhtml', 'shtml', 'xml', 'swf', 'iso', 'img', 'zip', 'rar', '7z', 'gz', 'tar', 'docm', 'xlsm', 'pptm',
]);
// Control characters, direction overrides (which make "gpj.exe" display as "exe.jpg") and path separators.
const UNSAFE_NAME = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069/\\]/;
// What file-type reports, mapped to the kinds accepted anywhere (APNG and MPO are PNG and JPEG with extra frames).
const DETECTED: Record<string, FileKind> = { jpg: 'jpeg', mpo: 'jpeg', png: 'png', apng: 'png', webp: 'webp', gif: 'gif', pdf: 'pdf' };
const EXECUTABLE_TYPES = new Set(['exe', 'elf', 'macho', 'dll', 'msi', 'cab', 'class', 'dex', 'wasm', 'swf', 'jar', 'apk', 'deb', 'rpm', 'lnk']);

const reject = (status: number, message: string, reason: RejectionReason) => new UploadRejected(status, message, reason);
const unsupported = (policy: UploadPolicy) => policy.kinds.includes('pdf') ? UPLOAD_MESSAGES.unsupportedDocument
  : policy.kinds.includes('gif') ? UPLOAD_MESSAGES.unsupportedMoving : UPLOAD_MESSAGES.unsupportedImage;

/** The name's extension, after checking the whole name. */
function checkedName(name: string): string {
  // NFKC turns look-alike characters (a full-width "．exe") into the plain ones they imitate before checking.
  const plain = name.normalize('NFKC');
  if (!plain || plain.length > 255 || UNSAFE_NAME.test(plain)) throw reject(400, UPLOAD_MESSAGES.failedChecks, 'unsafe-name');
  const parts = plain.toLowerCase().split('.').map((part) => part.trim());
  if (parts.slice(1).some((part) => DANGEROUS_EXTENSIONS.has(part))) throw reject(400, UPLOAD_MESSAGES.failedChecks, 'dangerous-extension');
  return parts.length > 1 ? parts.at(-1)! : '';
}

/** Programs and scripts recognised by their first bytes, whatever they are called. */
function signatureProblem(bytes: Buffer): RejectionReason | null {
  const head = bytes.subarray(0, 8);
  if (head.subarray(0, 2).toString('latin1') === 'MZ' || head.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) return 'executable';
  const magic = head.length >= 4 ? head.readUInt32BE(0) : 0;
  if ([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe].includes(magic)) return 'executable';
  if (head.subarray(0, 2).toString('latin1') === '#!') return 'script';
  const text = bytes.subarray(0, 1024).toString('utf8').replace(/^\uFEFF/, '').trimStart().toLowerCase();
  if (text.startsWith('<')) return /<svg[\s>]/.test(text) ? 'svg-unsupported' : 'script';
  return null;
}

/** What the file really is, from its bytes; refused unless it is one of the policy's kinds. */
async function detectedKind(bytes: Buffer, policy: UploadPolicy): Promise<FileKind> {
  const signature = signatureProblem(bytes);
  if (signature === 'svg-unsupported') throw reject(400, unsupported(policy), signature);
  if (signature) throw reject(400, UPLOAD_MESSAGES.failedChecks, signature);
  const detected = await fileTypeFromBuffer(bytes);
  if (!detected) throw reject(400, UPLOAD_MESSAGES.unverified, 'unknown-format');
  if (EXECUTABLE_TYPES.has(detected.ext)) throw reject(400, UPLOAD_MESSAGES.failedChecks, 'executable');
  const kind = DETECTED[detected.ext];
  if (!kind || !policy.kinds.includes(kind)) throw reject(400, unsupported(policy), 'unsupported-format');
  return kind;
}

type ImageKind = Exclude<FileKind, 'pdf'>;
const sharpInput = (limits: ReturnType<typeof uploadLimits>, timeoutMs: number) => ({
  failOn: 'error' as const, limitInputPixels: limits.maxPixels, sequentialRead: true, timeoutMs,
});

/** The most frames a moving picture may have. All of them together may have UPLOAD_MAX_PIXELS pixels. */
const MAX_FRAMES = 150;
/**
 * Structure check: the image's header within the limits, then a full decode.
 * @param moving the category accepts moving pictures, so every frame counts; elsewhere only the first is kept.
 */
async function probedImage(bytes: Buffer, limits: ReturnType<typeof uploadLimits>, moving: boolean) {
  const sharp = await loadSharp();
  let metadata: Metadata;
  try {
    metadata = await sharp(bytes, { failOn: 'error', limitInputPixels: false }).metadata();
  } catch { throw reject(400, UPLOAD_MESSAGES.processing, 'image-corrupt'); }
  const { width = 0, height = 0 } = metadata;
  if (!width || !height) throw reject(400, UPLOAD_MESSAGES.processing, 'image-corrupt');
  if (width * height > limits.maxPixels) throw reject(400, `This image has too many pixels. Please upload an image of at most ${Math.round(limits.maxPixels / 1e6)} megapixels.`, 'image-too-many-pixels');
  if (Math.max(width, height) > limits.maxImageSide) throw reject(400, `This image is too large. Please upload an image at most ${limits.maxImageSide} pixels wide and high.`, 'image-too-large-dimensions');
  const frames = moving ? metadata.pages ?? 1 : 1;
  const most = Math.min(MAX_FRAMES, Math.floor(limits.maxPixels / (width * height)));
  if (frames > most) throw reject(400, `This moving picture is too long. At this size it can have at most ${most} frames; it has ${frames}.`, 'image-too-many-pixels');
  return frames;
}

/**
 * The rebuilt image: decoded completely, turned upright, scaled to fit, encoded again without any metadata.
 * A GIF, and any picture that moves, becomes WebP: every browser shows it, moving, at about half the size and much
 * faster to make than a new GIF.
 */
async function rebuiltImage(bytes: Buffer, kind: ImageKind, policy: UploadPolicy, limits: ReturnType<typeof uploadLimits>, frames: number) {
  const sharp = await loadSharp();
  const { timeoutMs, ...input } = sharpInput(limits, limits.timeoutMs);
  const moving = frames > 1;
  const opened = sharp(bytes, { ...input, animated: moving }).timeout({ seconds: Math.max(1, Math.ceil(timeoutMs / 1000)) });
  // Moving pictures carry no camera rotation, and sharp can't turn them.
  let pipeline = (moving ? opened : opened.rotate())
    .resize({ width: policy.outputSide, height: policy.outputSide, fit: 'inside', withoutEnlargement: true });
  pipeline = moving ? pipeline.webp({ quality: 80, effort: 2 })
    : kind === 'jpeg' ? pipeline.flatten({ background: '#ffffff' }).jpeg({ quality: 85, mozjpeg: true })
    : kind === 'png' ? pipeline.png({ compressionLevel: 9, adaptiveFiltering: true })
      : pipeline.webp({ quality: 85 });
  try {
    const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
    return { buffer: data, width: info.width, height: moving ? info.pageHeight ?? info.height : info.height };
  } catch { throw reject(400, UPLOAD_MESSAGES.processing, 'image-corrupt'); }
}

const PDF_MESSAGES: Partial<Record<PdfRejected['problem'], string>> = {
  'pdf-encrypted': "Password-protected PDFs can't be accepted. Please upload a copy without a password.",
  'pdf-damaged': UPLOAD_MESSAGES.processing,
  'pdf-unsupported-structure': UPLOAD_MESSAGES.processing,
};

export interface CheckedUpload {
  category: UploadCategory;
  kind: FileKind;
  /** The format to store and to name the file with (jpg, png, webp or pdf). */
  format: 'jpg' | 'png' | 'webp' | 'pdf';
  /** The rebuilt file: the only bytes ever stored. */
  buffer: Buffer;
  bytes: number;
  width?: number;
  height?: number;
  pages?: number;
  sha256: string;
  originalSha256: string;
  originalName: string;
  scan: ScanResult;
  /** approved: may be used. pending: stored privately until a scan passes it (documents only). */
  status: 'approved' | 'pending';
}

async function check(file: Express.Multer.File, policy: UploadPolicy): Promise<CheckedUpload> {
  const limits = uploadLimits();
  if (!file.buffer?.length) throw reject(400, UPLOAD_MESSAGES.unverified, 'empty-file');
  if (file.buffer.length > policy.maxBytes) throw reject(413, UPLOAD_MESSAGES.tooLarge, 'too-large');
  const extension = checkedName(file.originalname);
  const kind = await detectedKind(file.buffer, policy);
  if (!KIND_EXTENSIONS[kind].includes(extension)) throw reject(400, UPLOAD_MESSAGES.unverified, 'extension-mismatch');
  if (!KIND_TYPES[kind].includes(file.mimetype.toLowerCase())) throw reject(400, UPLOAD_MESSAGES.unverified, 'type-mismatch');

  let pdf: { buffer: Buffer; pages: number } | null = null, frames = 1;
  if (kind === 'pdf') {
    try { pdf = await inspectPdf(file.buffer, limits.maxPdfPages); } catch (error) {
      if (!(error instanceof PdfRejected)) throw reject(400, UPLOAD_MESSAGES.processing, 'processing-failed');
      if (error.problem === 'pdf-too-many-pages') throw reject(400, `This PDF has too many pages. Please upload a document of at most ${limits.maxPdfPages} pages.`, error.problem);
      throw reject(400, PDF_MESSAGES[error.problem] ?? UPLOAD_MESSAGES.failedChecks, error.problem);
    }
  } else frames = await probedImage(file.buffer, limits, policy.kinds.includes('gif'));

  const scan = await scanForMalware(file.buffer);
  if (scan.status === 'infected') throw reject(400, UPLOAD_MESSAGES.failedChecks, 'malware-detected');
  const scanned = scan.status === 'clean';
  if (!scanned && policy.scan === 'when-configured' && scan.status === 'error') throw reject(503, UPLOAD_MESSAGES.processing, 'scan-failed');

  const image = kind === 'pdf' ? null : await rebuiltImage(file.buffer, kind, policy, limits, frames);
  const buffer = pdf?.buffer ?? image!.buffer;
  return {
    category: policy.category, kind, format: kind === 'jpeg' ? (frames > 1 ? 'webp' : 'jpg') : kind === 'gif' || frames > 1 ? 'webp' : kind, buffer, bytes: buffer.length,
    ...(image && { width: image.width, height: image.height }), ...(pdf && { pages: pdf.pages }),
    sha256: createHash('sha256').update(buffer).digest('hex'),
    originalSha256: createHash('sha256').update(file.buffer).digest('hex'),
    originalName: file.originalname, scan,
    status: policy.scan === 'required' && !scanned ? 'pending' : 'approved',
  };
}

// At most UPLOAD_MAX_CONCURRENT files are checked at once; the rest wait, up to the time limit.
let running = 0;
const waiting: Array<() => void> = [];
async function slot<T>(work: () => Promise<T>, timeoutMs: number, max: number): Promise<T> {
  if (running >= max) {
    await new Promise<void>((resolve, rejectWait) => {
      const timer = setTimeout(() => {
        const index = waiting.indexOf(go);
        if (index >= 0) waiting.splice(index, 1);
        rejectWait(reject(503, 'Uploads are busy right now. Please try again in a moment.', 'processing-busy'));
      }, timeoutMs);
      function go() { clearTimeout(timer); resolve(); }
      waiting.push(go);
    });
  }
  running += 1;
  try { return await work(); } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

/** Refused uploads per account in 15 minutes; past UPLOAD_REJECTION_LIMIT, middleware/uploads.ts refuses new ones. */
export const uploadRejections = failureLock('upload-rejected', uploadLimits().rejectionLimit,
  (minutes) => `Too many files were refused. Please wait ${minutes} minute${minutes === 1 ? '' : 's'} before uploading again.`);

/** Who a refused upload counts against: the signed-in account, or the address when nobody is signed in. */
export const uploaderKey = (req: Request) => req.admin
  ? `admin:${String(req.admin._id ?? req.admin.email)}`
  : req.user ? `user:${String(req.user._id)}` : `ip:${req.ip || 'unknown'}`;

/** Logs a refused upload as a security event and counts it towards the account's limit. Never throws. */
export async function logRejection(req: Request, category: UploadCategory, reason: string) {
  securityLog(req, 'upload-rejected', { status: 400, reason: `${category}:${reason}` });
  await uploadRejections.fail(uploaderKey(req)).catch(() => undefined);
}

/**
 * Runs the whole check on one uploaded file.
 * @returns the rebuilt file and what was found. Nothing is stored here.
 * @throws UploadRejected (400, 413 or 503) with a message to show and a reason code for the log.
 */
export async function checkUpload(req: Request, file: Express.Multer.File | undefined, category: UploadCategory): Promise<CheckedUpload> {
  const policy = uploadPolicy(category);
  if (!file) throw new UploadRejected(400, policy.kinds.includes('pdf') ? 'Choose a file to upload' : 'Choose an image to upload', 'missing-file');
  const limits = uploadLimits();
  try {
    return await slot(() => new Promise<CheckedUpload>((resolve, rejectCheck) => {
      const timer = setTimeout(() => rejectCheck(reject(503, UPLOAD_MESSAGES.processing, 'processing-timeout')), limits.timeoutMs);
      check(file, policy).then(resolve, rejectCheck).finally(() => clearTimeout(timer));
    }), limits.timeoutMs, limits.maxConcurrent);
  } catch (error) {
    const rejection = error instanceof UploadRejected ? error : reject(400, UPLOAD_MESSAGES.processing, 'processing-failed');
    // Server-side trouble (timeouts, a busy or failing scanner) is not held against the uploader.
    if (rejection.status === 503) securityLog(req, 'upload-rejected', { status: 503, reason: `${category}:${rejection.reason}` });
    else await logRejection(req, category, rejection.reason);
    throw rejection;
  } finally {
    file.buffer = Buffer.alloc(0);
  }
}
