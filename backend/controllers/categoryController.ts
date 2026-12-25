/**
 * Global taxonomy. Public counts and covers follow the enabled marketplace catalogue.
 * Phase 16: public counts use publicListingSummary, which counts visible listings without joining their sellers.
 */
import mongoose from "mongoose";
import type { Request, Response } from "express";
import Category from "../models/Category.js";
import Product from "../models/Product.js";
import ProductType from "../models/ProductType.js";
import { defaultSubcategories } from "../config/productTypes.js";
import { GREENFARM_VENDOR_ID } from "../config/vendorOwnership.js";
import * as validate from "../middleware/validate.js";
import { HttpError } from "../middleware/errors.js";
import { recordOperation } from "../models/PlatformOperation.js";
import { transaction } from "../services/orders.js";
import { publicListingSummary } from "../services/publicCatalogue.js";
import { catalogueCache } from "../middleware/cache.js";
import type { PipelineStage } from "mongoose";

function validId(req: Request) {
  if (!mongoose.isObjectIdOrHexString(req.params.id))
    throw new HttpError(400, "We couldn't find that category");
}

// Product count per category, plus a cover picture from its newest product for categories without their own image.
// `own` is how many are GreenFarm's own (an old product without an owner is GreenFarm's); the rest are sellers'.
async function productCounts(publicOnly: boolean) {
  type Count = { _id: string; count: number; own: number; cover: string };
  const stages: PipelineStage[] = [
    { $sort: { createdAt: -1, _id: -1 } },
    { $group: { _id: "$category", count: { $sum: 1 }, own: { $sum: { $cond: [{ $eq: [{ $ifNull: ["$vendorId", GREENFARM_VENDOR_ID] }, GREENFARM_VENDOR_ID] }, 1, 0] } }, cover: { $first: "$image" } } },
  ];
  // Public counts skip the seller join (Phase 16): only the category, a count and a picture leave the database.
  const rows = await (publicOnly ? publicListingSummary<Count>({}, stages) : Product.aggregate<Count>(stages));
  return new Map(rows.map((row) => [row._id, { count: row.count, own: row.own, cover: row.cover }]));
}

export const categoryController = {
  // Public results never include disabled categories or the management repair list.
  // Only what the navigation and category cards show; search-engine fields are read server-side (services/seo.ts).
  publicList: async (_req: Request, res: Response) => {
    const [categories, counts] = await Promise.all([
      Category.find({ isActive: { $ne: false } }).sort({ name: 1 }).select('name slug image description').lean(),
      productCounts(true),
    ]);
    // Covers and counts depend on vendor eligibility, so the shared copy is kept only briefly (catalogueCache).
    catalogueCache(res);
    res.json({ categories: categories.map((category) => ({
      ...category, isActive: true, description: category.description ?? '',
      productCount: counts.get(category.slug)?.count ?? 0,
      cover: counts.get(category.slug)?.cover ?? '',
    })), unlisted: [] });
  },
  // Also reports slugs that products use but that have no category record yet,
  // so the admin can see and fix them instead of them silently disappearing.
  list: async (_req: Request, res: Response) => {
    const [categories, counts] = await Promise.all([
      Category.find().sort({ name: 1 }).select("-__v").lean(),
      productCounts(false),
    ]);
    const known = new Set(categories.map((category) => category.slug));
    res.json({
      categories: categories.map((category) => ({ ...category, isActive: category.isActive !== false, description: category.description ?? '', productCount: counts.get(category.slug)?.count ?? 0, ownCount: counts.get(category.slug)?.own ?? 0, cover: counts.get(category.slug)?.cover ?? "" })),
      unlisted: [...counts]
        .filter(([slug]) => !known.has(slug))
        .map(([slug, { count, own, cover }]) => ({ slug, productCount: count, ownCount: own, cover }))
        .sort((a, b) => a.slug.localeCompare(b.slug)),
    });
  },
  create: async (req: Request, res: Response) => {
    const fields = validate.category(req.body);
    if (await Category.exists({ slug: fields.slug! }))
      throw new HttpError(409, `A category with the slug "${fields.slug}" already exists`);
    const category = await Category.create(fields);
    await recordOperation(req.admin, "category-created", { kind: "category", id: String(category._id), label: category.name });
    res.status(201).json({
      message: "Category added",
      category: { ...category.toJSON(), productCount: await Product.countDocuments({ category: category.slug }) },
    });
  },
  update: async (req: Request, res: Response) => {
    validId(req);
    const { slug: _slug, ...fields } = validate.category(req.body, true);
    const category = await Category.findById(req.params.id);
    if (!category) throw new HttpError(404, "Category not found");
    Object.assign(category, fields);
    const changed = category.isModified();
    await category.save();
    if (changed) await recordOperation(req.admin, "category-updated", { kind: "category", id: String(category._id), label: category.name },
      fields.isActive === undefined ? undefined : fields.isActive ? "shown" : "hidden");
    res.json({
      message: "Category updated",
      category: { ...category.toJSON(), productCount: await Product.countDocuments({ category: category.slug }) },
    });
  },
  remove: async (req: Request, res: Response) => {
    validId(req);
    const category = await Category.findById(req.params.id);
    if (!category) throw new HttpError(404, "Category not found");
    const inUse = await Product.countDocuments({ category: category.slug });
    if (inUse)
      throw new HttpError(409, `Move or delete the ${inUse} product${inUse === 1 ? "" : "s"} in this category first`);
    // Its own subcategories go with it, so the types added to them would belong nowhere. Built-in types come with the
    // category's address and stay for when it is created again.
    const builtIn = new Set(defaultSubcategories.map((entry) => entry.code));
    const added = (category.subcategories ?? []).map((entry) => entry.code).filter((code) => !builtIn.has(code));
    await transaction(async (session) => {
      await ProductType.deleteMany({ subcategory: { $in: added } }).session(session);
      await category.deleteOne({ session });
    });
    await recordOperation(req.admin, "category-deleted", { kind: "category", id: String(category._id), label: category.name });
    res.json({ message: "Category deleted", categoryId: category._id });
  },
};
