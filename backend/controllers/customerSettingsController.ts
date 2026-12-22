import type { Request, Response } from "express";
import User, { safeUser } from "../models/User.js";
import { bodyObject } from "../middleware/validate.js";
import { HttpError } from "../middleware/errors.js";
import cloudinary from "../config/cloudinary.js";
import { discardUpload, ownedUpload, storeUpload } from "../services/uploadedFiles.js";
import { checkUpload } from "../services/uploadSecurity.js";

async function save(
  req: Request,
  res: Response,
  fields: Record<string, unknown>,
  message: string,
) {
  const user = await User.findOneAndUpdate(
    { _id: req.user._id, isActive: true },
    { $set: fields },
    { returnDocument: "after", runValidators: true },
  );
  if (!user)
    throw new HttpError(401, "Please sign in again", { account: "customer" });
  res.json({ message, user: safeUser(user) });
}
/** Deletes a replaced photo, only if it is recorded as this customer's upload. Best effort. */
async function releaseAvatar(url: string, owner: { kind: "user"; id: string }) {
  try {
    const record = await ownedUpload(url, owner);
    if (record) await discardUpload(record.publicId, "public", owner);
  } catch { /* an unused photo is left for a later clean-up */ }
}
export const customerSettingsController = {
  /**
   * A new profile photo: checked and rebuilt (services/uploadSecurity.ts, category "profile-image"), stored under a
   * random name in the avatars folder. The previous photo is deleted when it was uploaded here by this customer.
   */
  avatar: async (req: Request, res: Response) => {
    if (!cloudinary.config().cloud_name)
      throw new HttpError(503, "Image uploads are not configured on the server. Please try again later.");
    const checked = await checkUpload(req, req.file, "profile-image");
    const owner = { kind: "user" as const, id: String(req.user._id) };
    const previous = req.user.avatar;
    const stored = await storeUpload(req, checked, {
      owner, folder: "greenfarm/avatars", delivery: "public",
      transformation: [{ width: 512, height: 512, crop: "fill", gravity: "auto" }],
    });
    await save(req, res, { avatar: stored.url }, "Profile photo updated")
      .catch(async (error: unknown) => { await discardUpload(stored.publicId, "public"); throw error; });
    if (previous) await releaseAvatar(previous, owner);
  },
  removeAvatar: async (req: Request, res: Response) => {
    const previous = req.user.avatar;
    await save(req, res, { avatar: "" }, "Profile photo removed");
    if (previous) await releaseAvatar(previous, { kind: "user", id: String(req.user._id) });
  },
  preferences: async (req: Request, res: Response) => {
    bodyObject(req.body);
    const fields: Record<string, unknown> = {};
    if (req.body.productSort !== undefined) {
      if (
        typeof req.body.productSort !== "string" ||
        !["newest", "rating", "price_asc", "price_desc", "name"].includes(
          req.body.productSort,
        )
      )
        throw new HttpError(400, "Choose a supported product sort order");
      fields["preferences.productSort"] = req.body.productSort;
    }
    if (req.body.notifications !== undefined) {
      bodyObject(req.body.notifications);
      for (const [key, value] of Object.entries(req.body.notifications)) {
        if (
          !["order", "account", "promotion", "system", "followedStores"].includes(key) ||
          typeof value !== "boolean"
        )
          throw new HttpError(400, "Choose which notifications you want to receive");
        fields[`preferences.notifications.${key}`] = value;
      }
    }
    if (!Object.keys(fields).length)
      throw new HttpError(400, "There are no changes to save");
    await save(req, res, fields, "Preferences saved");
  },
};
