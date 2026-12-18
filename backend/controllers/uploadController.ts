/** Platform image uploads. Permission follows the destination folder and is checked before parsing the upload. */
import type { Request, RequestHandler, Response } from "express";
import { isDeclaredImage, uploadImage } from "../services/images.js";
import cloudinary from "../config/cloudinary.js";
import { HttpError } from "../middleware/errors.js";
import { requirePlatformPermission } from '../middleware/platformAuth.js';

const imageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
// Favicons may also be .ico files, and are small: a tab icon never needs more than 1 MB.
const faviconTypes = new Set([...imageTypes, "image/x-icon", "image/vnd.microsoft.icon"]);
const FAVICON_MAX_BYTES = 1024 * 1024;
// ?folder=content keeps hero and banner pictures apart from product photos; ?folder=favicon is the tab icon.
const FOLDERS = { products: "greenfarm/products", content: "greenfarm/content", favicon: "greenfarm/favicon" } as const;
const folderOf = (value: unknown): keyof typeof FOLDERS => value === "content" || value === "favicon" ? value : "products";
const authorize: RequestHandler = (req, res, next) =>
  requirePlatformPermission(folderOf(req.query.folder) === 'products' ? 'catalog:write' : 'marketplace:manage')(req, res, next);

export const uploadController = {
  authorize,
  // Returns a hosted URL; the product (or banner) itself only stores that URL.
  image: async (req: Request, res: Response) => {
    if (!cloudinary.config().cloud_name)
      throw new HttpError(503, "Image uploads aren't configured on the server. Paste an image URL instead.");
    const file = req.file;
    if (!file) throw new HttpError(400, "Choose an image to upload");
    const folder = folderOf(req.query.folder);
    if (folder === "favicon") {
      if (!faviconTypes.has(file.mimetype)) throw new HttpError(400, "Upload a PNG, JPG, WebP or ICO image");
      if (file.size > FAVICON_MAX_BYTES) throw new HttpError(400, "A favicon must be 1 MB or smaller");
    } else if (!imageTypes.has(file.mimetype)) throw new HttpError(400, "Upload a JPG, PNG or WebP image");
    // The declared type is the browser's word for it; the first bytes say what the file really is.
    if (!isDeclaredImage(file)) throw new HttpError(400, folder === "favicon" ? "That file isn't a valid PNG, JPG, WebP or ICO image" : "That file isn't a valid JPG, PNG or WebP image");
    const result = await uploadImage(file.buffer, { folder: FOLDERS[folder] });
    res.status(201).json({ message: "Image uploaded", url: result.secure_url });
  },
};
