/**
 * The wishlist: products a customer saved for later. Module: wishlist (controllers/wishlistController.ts).
 * Only products the shop shows can be saved, and only those are listed and counted: one that is hidden later leaves
 * the list by itself and is back if it is sold again. It can always be removed. Up to MAX_WISHLIST products.
 * Eligibility and public fields come from services/publicCatalogue.ts, the same as every product list.
 */
import mongoose, { type Types } from 'mongoose';
import WishlistItem from '../models/WishlistItem.js';
import { HttpError } from '../middleware/errors.js';
import { countPublicProducts, publicCardFields, publicListings, publicListingSummary, type PublicProduct } from './publicCatalogue.js';

/** The most products one customer can save. */
export const MAX_WISHLIST = 200;

function productId(id: string) {
  if (!/^[a-f\d]{24}$/i.test(id)) throw new HttpError(404, 'Product not found');
  return new mongoose.Types.ObjectId(id);
}

/** The saved products' IDs, newest first, whether or not the shop still shows them. */
async function savedIds(user: Types.ObjectId) {
  const rows = await WishlistItem.find({ user }).sort({ createdAt: -1, _id: -1 }).limit(MAX_WISHLIST).select('product').lean();
  return rows.map((row) => row.product);
}
/** `found` in the order the products were saved. */
function inOrder<T extends { _id: Types.ObjectId }>(ids: Types.ObjectId[], found: T[]) {
  const byId = new Map(found.map((product) => [String(product._id), product]));
  return ids.flatMap((id) => byId.get(String(id)) ?? []);
}

/** The IDs of the saved products the shop shows: enough for the hearts and the count. */
export async function wishlistIds(user: Types.ObjectId) {
  const ids = await savedIds(user);
  if (!ids.length) return [];
  const shown = await publicListingSummary<{ _id: Types.ObjectId }>({ _id: { $in: ids } }, [{ $project: { _id: 1 } }]);
  return inOrder(ids, shown).map(({ _id }) => String(_id));
}

/** The saved products the shop shows, as product cards. */
export async function wishlistProducts(user: Types.ObjectId) {
  const ids = await savedIds(user);
  if (!ids.length) return [];
  return inOrder(ids, await publicListings<PublicProduct & { _id: Types.ObjectId }>({ _id: { $in: ids } }, [{ $project: publicCardFields }]));
}

/** Saves a product the shop shows. Saving it again changes nothing. */
export async function saveToWishlist(user: Types.ObjectId, id: string) {
  const product = productId(id);
  if (!await countPublicProducts({ _id: product })) throw new HttpError(404, 'Product not found');
  if (await WishlistItem.exists({ user, product })) return { saved: true };
  if (await WishlistItem.countDocuments({ user }) >= MAX_WISHLIST)
    throw new HttpError(409, `Your wishlist can hold up to ${MAX_WISHLIST} products. Remove one to save another.`);
  try {
    await WishlistItem.updateOne({ user, product }, { $setOnInsert: { createdAt: new Date() } }, { upsert: true });
  } catch (error) {
    // Saved twice at the same moment: it is saved.
    if ((error as { code?: number })?.code !== 11000) throw error;
  }
  return { saved: true };
}

/** Removes a product, even one the shop no longer shows. Removing one that isn't saved changes nothing. */
export async function removeFromWishlist(user: Types.ObjectId, id: string) {
  await WishlistItem.deleteOne({ user, product: productId(id) });
  return { saved: false };
}
