/**
 * Upload rules for every upload form: which formats each kind of upload takes, its size limit, the words that
 * describe them, and a check to run before sending a file. Module: utils; tested in tests/upload-rules.test.ts.
 *
 * The server decides (backend/config/uploadPolicies.ts) and checks every file again, much more thoroughly: these
 * checks only save people from waiting for an upload that can't succeed. The limits here are the server's defaults;
 * hooks/useUploadRule.ts replaces them with the server's live values (GET /api/uploads/policies), which can be lower,
 * e.g. 4 MB on Vercel. A file is never shown as accepted until the server has answered.
 */
export type UploadCategory =
  | "product-image" | "vendor-logo" | "vendor-cover" | "hero-banner" | "profile-image" | "favicon" | "brand-picture" | "verification-document";
export type FileKind = "jpeg" | "png" | "webp" | "gif" | "pdf";

export interface UploadRule {
  kinds: FileKind[];
  maxBytes: number;
}

const MB = 1024 * 1024;
const IMAGES: FileKind[] = ["jpeg", "png", "webp"];
export const DEFAULT_UPLOAD_RULES: Record<UploadCategory, UploadRule> = {
  "product-image": { kinds: IMAGES, maxBytes: 5 * MB },
  "vendor-logo": { kinds: IMAGES, maxBytes: 3 * MB },
  "vendor-cover": { kinds: IMAGES, maxBytes: 8 * MB },
  "hero-banner": { kinds: IMAGES, maxBytes: 8 * MB },
  "profile-image": { kinds: IMAGES, maxBytes: 3 * MB },
  favicon: { kinds: IMAGES, maxBytes: 1 * MB },
  // Brand adverts: the only pictures that may move.
  "brand-picture": { kinds: [...IMAGES, "gif"], maxBytes: 8 * MB },
  "verification-document": { kinds: ["pdf", "jpeg", "png"], maxBytes: 10 * MB },
};

/** What people are told; the same wording as the server's. */
export const UPLOAD_MESSAGES = {
  unsupportedImage: "This file format is not supported. Please upload a JPG, PNG, or WebP image.",
  unsupportedMoving: "This file format is not supported. Please upload a JPG, PNG, WebP or GIF image.",
  unsupportedDocument: "This file format is not supported. Please upload a PDF, JPG, or PNG file.",
  unverified: "We couldn't verify this file's format. Please upload a valid image or document.",
  failedChecks: "This file failed our security checks. Please upload a different file.",
  tooLarge: "This file exceeds the maximum allowed upload size.",
  processing: "We couldn't process this file securely. Please try another file.",
} as const;

const EXTENSIONS: Record<FileKind, string[]> = { jpeg: ["jpg", "jpeg", "jfif"], png: ["png"], webp: ["webp"], gif: ["gif"], pdf: ["pdf"] };
const TYPES: Record<FileKind, string[]> = {
  jpeg: ["image/jpeg", "image/jpg", "image/pjpeg"], png: ["image/png", "image/x-png"], webp: ["image/webp"], gif: ["image/gif"], pdf: ["application/pdf"],
};
const NAMES: Record<FileKind, string> = { jpeg: "JPG", png: "PNG", webp: "WebP", gif: "GIF", pdf: "PDF" };

/** "820 KB", "1.4 MB", "5 MB". */
export function formatBytes(bytes: number) {
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const megabytes = Math.round((bytes / MB) * 10) / 10;
  return `${megabytes} MB`;
}

/** "JPG, PNG or WebP". */
export const formatsLabel = (rule: UploadRule) => {
  const names = rule.kinds.map((kind) => NAMES[kind]);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : names[0] ?? "";
};

/** "JPG, PNG or WebP, up to 5 MB". */
export const limitLabel = (rule: UploadRule) => `${formatsLabel(rule)}, up to ${formatBytes(rule.maxBytes)}`;

/** The file input's accept attribute: types and extensions, so the picker shows the right files. */
export const acceptOf = (rule: UploadRule) =>
  [...rule.kinds.flatMap((kind) => TYPES[kind].slice(0, 1)), ...rule.kinds.flatMap((kind) => EXTENSIONS[kind].map((extension) => `.${extension}`))].join(",");

/**
 * What is wrong with a file before it is sent, or "" when it may be sent.
 * Checks the name's extension and the browser's type against the formats, and the size. The server checks the
 * content itself; a file can pass here and still be refused there.
 */
export function uploadProblem(file: { name: string; type: string; size: number }, rule: UploadRule) {
  const unsupported = rule.kinds.includes("pdf") ? UPLOAD_MESSAGES.unsupportedDocument : rule.kinds.includes("gif") ? UPLOAD_MESSAGES.unsupportedMoving : UPLOAD_MESSAGES.unsupportedImage;
  const dot = file.name.lastIndexOf(".");
  const extension = dot >= 0 ? file.name.slice(dot + 1).toLowerCase() : "";
  const kind = rule.kinds.find((item) => EXTENSIONS[item].includes(extension));
  if (!kind) return unsupported;
  // Browsers give no type for some files; the server checks the content in any case.
  if (file.type && !TYPES[kind].includes(file.type.toLowerCase())) return UPLOAD_MESSAGES.unverified;
  if (!file.size) return UPLOAD_MESSAGES.unverified;
  if (file.size > rule.maxBytes) return `${UPLOAD_MESSAGES.tooLarge} The limit is ${formatBytes(rule.maxBytes)}.`;
  return "";
}

/** The rules from GET /api/uploads/policies, over the defaults; anything missing or odd keeps its default. */
export function mergeUploadRules(policies: unknown): Record<UploadCategory, UploadRule> {
  const rules = { ...DEFAULT_UPLOAD_RULES };
  const categories = (policies as { categories?: Record<string, { kinds?: unknown; maxBytes?: unknown }> } | null)?.categories;
  if (!categories || typeof categories !== "object") return rules;
  for (const category of Object.keys(rules) as UploadCategory[]) {
    const live = categories[category];
    if (!live) continue;
    const kinds = Array.isArray(live.kinds) ? live.kinds.filter((kind): kind is FileKind => kind in EXTENSIONS) : [];
    const maxBytes = typeof live.maxBytes === "number" && live.maxBytes > 0 ? live.maxBytes : rules[category].maxBytes;
    rules[category] = { kinds: kinds.length ? kinds : rules[category].kinds, maxBytes };
  }
  return rules;
}

/** What a progress bar or button says: the upload, then the server's checks. */
export const uploadStage = (percent: number) => (percent >= 100 ? "Checking file…" : `Uploading… ${percent}%`);
