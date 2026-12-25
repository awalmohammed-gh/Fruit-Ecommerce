/** Buyer reviews inherit their public visibility from the referenced product. */
import mongoose from "mongoose";
import { vendorData } from "../config/vendorOwnership.js";
import type { Request, Response } from "express";
import Review from "../models/Review.js";
import Product from "../models/Product.js";
import Vendor, { availableVendorStatus } from "../models/Vendor.js";
import Order from "../models/Order.js";
import VendorMembership from "../models/VendorMembership.js";
import * as validate from "../middleware/validate.js";
import { HttpError } from "../middleware/errors.js";
import { pageOffset } from "../middleware/pagination.js";
import { publicProduct } from "../services/publicCatalogue.js";

const PAGE_SIZE = 10;

// The product's rating and reviewCount are always recalculated from the stored reviews.
async function refreshRating(productId: mongoose.Types.ObjectId, data: ReturnType<typeof vendorData>) {
  const [stats] = await Review.aggregate<{ average: number; count: number }>([
    { $match: { product: productId } },
    { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } },
  ]);
  await Product.updateOne(data.where({ _id: productId }, true), { rating: stats ? Math.round(stats.average * 10) / 10 : 0, reviewCount: stats?.count ?? 0 });
}

async function findProduct(req: Request) {
  const product = await publicProduct(validate.id(req.params.id, "Product ID"));
  if (!product) throw new HttpError(404, "Product not found");
  return product;
}

/** Resolve purchase ownership from the seller selected by the public eligibility join. */
async function reviewScope(product: Awaited<ReturnType<typeof findProduct>>) {
  const vendor = await Vendor.findOne({ slug: product.seller.slug, ...availableVendorStatus }).select('_id').lean();
  if (!vendor) throw new HttpError(404, 'Product not found');
  return { data: vendorData(vendor._id), vendorId: vendor._id };
}

// Only customers who received the product from its seller can review it.
const hasReceived = (userId: mongoose.Types.ObjectId, productId: mongoose.Types.ObjectId, data: ReturnType<typeof vendorData>) =>
  Order.exists(data.where({ user: userId, status: "Delivered", "items.product": productId }, true));

// The seller's own team can't review the seller's products, even ones they bought (security audit GF-08).
const onTeam = (userId: mongoose.Types.ObjectId, vendorId: mongoose.Types.ObjectId) =>
  VendorMembership.exists({ vendorId, userId, active: true });

export const reviewController = {
  list: async (req: Request, res: Response) => {
    const product = await findProduct(req);
    // A whole page number; anything else (1.5, 1e400, text) is page 1. The depth is capped (middleware/pagination.ts).
    const requested = Number(req.query.page);
    const page = Number.isSafeInteger(requested) && requested > 1 ? requested : 1;
    const offset = pageOffset(page, PAGE_SIZE);
    const [reviews, total, distribution] = await Promise.all([
      Review.find({ product: product._id }).sort({ createdAt: -1 }).skip(offset).limit(PAGE_SIZE).select("-user -__v"),
      Review.countDocuments({ product: product._id }),
      Review.aggregate<{ _id: number; count: number }>([{ $match: { product: product._id } }, { $group: { _id: "$rating", count: { $sum: 1 } } }]),
    ]);
    const stars = Object.fromEntries([5, 4, 3, 2, 1].map((star) => [star, distribution.find((row) => row._id === star)?.count ?? 0]));
    const average = total ? distribution.reduce((sum, row) => sum + row._id * row.count, 0) / total : 0;
    res.json({ reviews, summary: { average: Math.round(average * 10) / 10, count: total, stars }, pagination: { page, limit: PAGE_SIZE, total, totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)) } });
  },
  // Whether the signed-in customer may review, and their existing review if any.
  mine: async (req: Request, res: Response) => {
    const product = await findProduct(req);
    const { data, vendorId } = await reviewScope(product);
    const [review, received, team] = await Promise.all([
      Review.findOne({ product: product._id, user: req.user._id }).select("-user -__v"),
      hasReceived(req.user._id, product._id, data),
      onTeam(req.user._id, vendorId),
    ]);
    res.json({ canReview: !!received && !team, ownShop: !!team, review });
  },
  save: async (req: Request, res: Response) => {
    const product = await findProduct(req);
    const { data, vendorId } = await reviewScope(product);
    const fields = validate.review(req.body);
    if (await onTeam(req.user._id, vendorId)) throw new HttpError(403, "You can't review products from a shop you work for");
    if (!(await hasReceived(req.user._id, product._id, data))) throw new HttpError(403, "You can review this product after it has been delivered to you");
    const review = await Review.findOneAndUpdate(
      { product: product._id, user: req.user._id },
      { ...fields, authorName: req.user.fullName },
      { upsert: true, returnDocument: "after", runValidators: true, setDefaultsOnInsert: true },
    ).select("-user -__v");
    await refreshRating(product._id, data);
    res.json({ message: "Thanks for your review", review });
  },
};

// Used when a product is deleted so its reviews don't linger.
export const removeReviewsFor = (productId: mongoose.Types.ObjectId) => Review.deleteMany({ product: productId });
