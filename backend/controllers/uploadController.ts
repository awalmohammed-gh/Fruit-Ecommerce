/**
 * Image uploads to Cloudinary. The response is only a hosted URL; the product or profile stores that URL.
 *
 * Platform uploads (POST /api/admin/uploads/image): permission follows the destination folder and is checked before
 * the upload is parsed. Seller uploads (Phase 9, POST /api/vendors/:slug/uploads/product-image, /profile-image and
 * /cover-image): the route runs vendorAuth (catalog:write or settings:write) and a per-account rate limit first, and
 * each business gets its own Cloudinary folder named after the server-resolved vendor ID, never anything from the
 * request.
 * Every file goes through services/uploadSecurity.ts (real format, size, pixel limits, malware scan when configured,
 * rebuilt without metadata) and is stored under a random name by services/uploadedFiles.ts. Size limits per
 * category are in config/uploadPolicies.ts; middleware/uploads.ts parses the form.
 */
import type { Request, RequestHandler, Response } from "express";
import cloudinary from "../config/cloudinary.js";
import type { UploadCategory } from "../config/uploadPolicies.js";
import { HttpError } from "../middleware/errors.js";
import { requireFlyerOwner, requirePlatformPermission } from '../middleware/platformAuth.js';
import { authorizedVendor } from '../middleware/vendorAuth.js';
import { FLYER_FOLDER } from "../services/boostFlyer.js";
import { storeUpload } from "../services/uploadedFiles.js";
import { checkUpload } from "../services/uploadSecurity.js";

// ?folder=content keeps hero and banner pictures apart from product photos; ?folder=favicon is the tab icon;
// ?folder=brands is for brand adverts, the only pictures that may move (GIF); ?folder=flyer is the boost flyer on
// sellers' dashboards (the Super Admin only; services/boostFlyer.ts accepts no picture from anywhere else).
const FOLDERS = { products: "greenfarm/products", content: "greenfarm/content", favicon: "greenfarm/favicon", brands: "greenfarm/brands", flyer: FLYER_FOLDER } as const;
type Folder = keyof typeof FOLDERS;
const CATEGORY: Record<Folder, UploadCategory> = { products: "product-image", content: "hero-banner", favicon: "favicon", brands: "brand-picture", flyer: "hero-banner" };
export const folderOf = (value: unknown): Folder => value === "content" || value === "favicon" || value === "brands" || value === "flyer" ? value : "products";
/** The upload category of a platform upload, from its ?folder=. */
export const platformCategory = (req: Request) => CATEGORY[folderOf(req.query.folder)];

const authorize: RequestHandler = (req, res, next) => {
  const folder = folderOf(req.query.folder);
  const guard = folder === 'flyer' ? requireFlyerOwner : requirePlatformPermission(folder === 'products' ? 'catalog:write' : 'marketplace:manage');
  return guard(req, res, next);
};

const configured = () => {
  if (!cloudinary.config().cloud_name)
    throw new HttpError(503, "Image uploads aren't configured on the server. Paste an image URL instead.");
};

// Seller picture kinds: the Cloudinary sub-folder and the upload category.
const VENDOR_KINDS = {
  products: { folder: "products", category: "product-image" },
  profile: { folder: "profile", category: "vendor-logo" },
  cover: { folder: "profile", category: "vendor-cover" },
} as const;

export const uploadController = {
  authorize,
  // Returns a hosted URL; the product (or banner) itself only stores that URL.
  image: async (req: Request, res: Response) => {
    configured();
    const folder = folderOf(req.query.folder);
    const checked = await checkUpload(req, req.file, CATEGORY[folder]);
    const stored = await storeUpload(req, checked, { owner: { kind: "admin", id: String(req.admin._id ?? "admin") }, folder: FOLDERS[folder], delivery: "public" });
    res.status(201).json({ message: "Image uploaded", url: stored.url, status: stored.status });
  },

  /**
   * Seller workspace upload. kind "products" for listing photos, "profile" for the logo, "cover" for the cover image.
   * @returns 201 { url, status: "approved" }. Errors: 400 the file failed a check, 413 too large, 409 storage quota
   *   full, 429 too many refused files, 503 uploads not configured or checks unavailable, 502 the upload failed.
   *   The folder and the owner recorded use the vendor ID from vendorAuth.
   */
  vendorImage: (kind: keyof typeof VENDOR_KINDS) => async (req: Request, res: Response) => {
    const { id } = authorizedVendor(req);
    const { folder, category } = VENDOR_KINDS[kind];
    const checked = await checkUpload(req, req.file, category);
    configured();
    const stored = await storeUpload(req, checked, { owner: { kind: "vendor", id: String(id) }, folder: `greenfarm/vendors/${String(id)}/${folder}`, delivery: "public" });
    res.status(201).json({ message: "Image uploaded", url: stored.url, status: stored.status });
  },
};
