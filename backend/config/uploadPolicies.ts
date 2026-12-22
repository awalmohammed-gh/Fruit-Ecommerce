/**
 * Upload policies: what each upload endpoint accepts. Module: uploads. Used by middleware/uploads.ts (parsing and
 * size limits), services/uploadSecurity.ts (validation), the controllers that store uploads and GET
 * /api/uploads/policies (the browser shows the same formats and limits before a file is sent).
 *
 * Every endpoint names one category, and a category lists the only formats it takes (an allowlist; anything else,
 * known or not, is refused). Sizes are configurable with environment variables, in megabytes:
 *
 *   UPLOAD_MAX_PRODUCT_IMAGE_MB (5)  UPLOAD_MAX_VENDOR_LOGO_MB (3)  UPLOAD_MAX_VENDOR_COVER_MB (8)
 *   UPLOAD_MAX_HERO_BANNER_MB (8)    UPLOAD_MAX_PROFILE_IMAGE_MB (3) UPLOAD_MAX_FAVICON_MB (1)
 *   UPLOAD_MAX_DOCUMENT_MB (10)      UPLOAD_MAX_BRAND_PICTURE_MB (8)
 *
 * UPLOAD_REQUEST_LIMIT_MB caps all of them. It defaults to 4 MB on Vercel, whose functions refuse request bodies
 * over 4.5 MB before the app sees them, and is unlimited elsewhere. Other settings:
 *
 *   UPLOAD_MAX_PIXELS (40000000)      decoded pixels in one image (width × height); stops decompression bombs
 *   UPLOAD_MAX_IMAGE_SIDE (8000)      the longest side of an uploaded image, in pixels
 *   UPLOAD_MAX_PDF_PAGES (20)         pages in one PDF document
 *   UPLOAD_PROCESSING_TIMEOUT_MS (20000)  time allowed to check and rebuild one file
 *   UPLOAD_MAX_CONCURRENT (2)         files checked at once per server instance; more wait their turn
 *   UPLOAD_VENDOR_QUOTA_MB (500)      stored uploads per business (and per applicant before approval)
 *   UPLOAD_REJECTION_LIMIT (10)       refused uploads per account in 15 minutes before uploads are paused
 * Malware scanning settings are in services/malwareScanner.ts.
 */
const MB = 1024 * 1024;

export type FileKind = "jpeg" | "png" | "webp" | "gif" | "pdf";
export type UploadCategory =
  | "product-image"
  | "vendor-logo"
  | "vendor-cover"
  | "hero-banner"
  | "profile-image"
  | "favicon"
  | "brand-picture"
  | "verification-document";

export interface UploadPolicy {
  category: UploadCategory;
  /** The formats this category accepts, by what the file really is. */
  kinds: readonly FileKind[];
  maxBytes: number;
  /** Rebuilt images are scaled down to fit this square (never enlarged). */
  outputSide: number;
  /**
   * "required": the file is stored only privately until a malware scanner has passed it (documents).
   * "when-configured": scanned when a scanner is configured, otherwise protected by being rebuilt (images).
   */
  scan: "required" | "when-configured";
  /** Public pictures get a public address; documents stay in private storage. */
  delivery: "public" | "private";
}

const number = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};
const megabytes = (name: string, fallback: number) =>
  Math.floor(number(name, fallback) * MB);

/** The largest request body the platform accepts, or Infinity. */
export const requestCap = () =>
  process.env.UPLOAD_REQUEST_LIMIT_MB
    ? megabytes("UPLOAD_REQUEST_LIMIT_MB", 4)
    : process.env.VERCEL
      ? 4 * MB
      : Number.POSITIVE_INFINITY;

const IMAGES = ["jpeg", "png", "webp"] as const;
const DEFAULTS: Record<
  UploadCategory,
  Omit<UploadPolicy, "category" | "maxBytes"> & { env: string; mb: number }
> = {
  "product-image": {
    kinds: IMAGES,
    env: "UPLOAD_MAX_PRODUCT_IMAGE_MB",
    mb: 5,
    outputSide: 2000,
    scan: "when-configured",
    delivery: "public",
  },
  "vendor-logo": {
    kinds: IMAGES,
    env: "UPLOAD_MAX_VENDOR_LOGO_MB",
    mb: 3,
    outputSide: 1000,
    scan: "when-configured",
    delivery: "public",
  },
  "vendor-cover": {
    kinds: IMAGES,
    env: "UPLOAD_MAX_VENDOR_COVER_MB",
    mb: 8,
    outputSide: 2400,
    scan: "when-configured",
    delivery: "public",
  },
  "hero-banner": {
    kinds: IMAGES,
    env: "UPLOAD_MAX_HERO_BANNER_MB",
    mb: 8,
    outputSide: 2400,
    scan: "when-configured",
    delivery: "public",
  },
  "profile-image": {
    kinds: IMAGES,
    env: "UPLOAD_MAX_PROFILE_IMAGE_MB",
    mb: 3,
    outputSide: 512,
    scan: "when-configured",
    delivery: "public",
  },
  // A tab icon never needs to be large. ICO and SVG files are not accepted: they can't be rebuilt safely.
  favicon: {
    kinds: IMAGES,
    env: "UPLOAD_MAX_FAVICON_MB",
    mb: 1,
    outputSide: 512,
    scan: "when-configured",
    delivery: "public",
  },
  // Brand adverts (staff, and businesses that ask to advertise). The only pictures that may move: see
  // services/uploadSecurity.ts, which rebuilds them frame by frame.
  "brand-picture": {
    kinds: ["jpeg", "png", "webp", "gif"],
    env: "UPLOAD_MAX_BRAND_PICTURE_MB",
    mb: 8,
    outputSide: 2400,
    scan: "when-configured",
    delivery: "public",
  },
  "verification-document": {
    kinds: ["pdf", "jpeg", "png"],
    env: "UPLOAD_MAX_DOCUMENT_MB",
    mb: 10,
    outputSide: 3000,
    scan: "required",
    delivery: "private",
  },
};

/** The policy for one category, with today's environment settings. */
export function uploadPolicy(category: UploadCategory): UploadPolicy {
  const { env, mb, ...rest } = DEFAULTS[category];
  return {
    category,
    ...rest,
    maxBytes: Math.min(megabytes(env, mb), requestCap()),
  };
}

export const uploadLimits = () => ({
  maxPixels: number("UPLOAD_MAX_PIXELS", 40_000_000),
  maxImageSide: number("UPLOAD_MAX_IMAGE_SIDE", 8000),
  maxPdfPages: number("UPLOAD_MAX_PDF_PAGES", 20),
  timeoutMs: number("UPLOAD_PROCESSING_TIMEOUT_MS", 20_000),
  maxConcurrent: Math.max(1, Math.floor(number("UPLOAD_MAX_CONCURRENT", 2))),
  quotaBytes: megabytes("UPLOAD_VENDOR_QUOTA_MB", 500),
  rejectionLimit: Math.max(1, Math.floor(number("UPLOAD_REJECTION_LIMIT", 10))),
});

export const UPLOAD_CATEGORIES = Object.keys(DEFAULTS) as UploadCategory[];

/** File extensions and declared (MIME) types that may name each kind. */
export const KIND_EXTENSIONS: Record<FileKind, readonly string[]> = {
  jpeg: ["jpg", "jpeg", "jfif"],
  png: ["png"],
  webp: ["webp"],
  gif: ["gif"],
  pdf: ["pdf"],
};
export const KIND_TYPES: Record<FileKind, readonly string[]> = {
  jpeg: ["image/jpeg", "image/jpg", "image/pjpeg"],
  png: ["image/png", "image/x-png"],
  webp: ["image/webp"],
  gif: ["image/gif"],
  pdf: ["application/pdf"],
};

/** What browsers are told (GET /api/uploads/policies): formats, extensions and size per category, and the image limits. */
export function publicUploadPolicies() {
  const limits = uploadLimits();
  return {
    categories: Object.fromEntries(
      UPLOAD_CATEGORIES.map((category) => {
        const policy = uploadPolicy(category);
        return [
          category,
          {
            kinds: policy.kinds,
            maxBytes: policy.maxBytes,
            types: policy.kinds.flatMap((kind) => KIND_TYPES[kind].slice(0, 1)),
            extensions: policy.kinds.flatMap((kind) => KIND_EXTENSIONS[kind]),
            scanned: policy.scan,
          },
        ];
      }),
    ),
    maxPixels: limits.maxPixels,
    maxImageSide: limits.maxImageSide,
    maxPdfPages: limits.maxPdfPages,
  };
}
