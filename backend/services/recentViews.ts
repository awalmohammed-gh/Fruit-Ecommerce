/**
 * Recently Viewed for signed-in customers (home page redesign, 2026-12-22). Module: storefront discovery.
 * Used by controllers/recentViewController.ts. Model: RecentView (one document per customer, at most 20 products).
 * - remember: puts products at the front of the customer's list, newest first, without repeats; used when a product
 *   page opens and, on sign-in, for the list the guest built in the browser. Only real product IDs are kept.
 * - recentCards: the list as current product cards; products no longer public (removed, seller closed) are left out.
 * - forget: empties the list ("Clear").
 */
import mongoose, { type Types } from 'mongoose';
import Product from '../models/Product.js';
import RecentView, { RECENT_LIMIT } from '../models/RecentView.js';
import { HttpError } from '../middleware/errors.js';
import { byIds } from './homeDiscovery.js';

/** Product IDs from a request: at most RECENT_LIMIT unique valid IDs, in the order given (newest first). */
function cleanIds(value: unknown) {
  if (!Array.isArray(value) || !value.length || value.length > RECENT_LIMIT) throw new HttpError(400, `Send 1 to ${RECENT_LIMIT} product IDs`);
  if (!value.every((id) => typeof id === 'string' && mongoose.isObjectIdOrHexString(id))) throw new HttpError(400, 'One of the product IDs is not valid');
  return [...new Set(value as string[])];
}

export async function remember(user: Types.ObjectId, raw: unknown, now = new Date()) {
  const asked = cleanIds(raw);
  const real = new Set((await Product.find({ _id: { $in: asked } }).distinct('_id')).map(String));
  const fresh = asked.filter((id) => real.has(id));
  if (!fresh.length) return;
  const saved = await RecentView.findById(user).lean();
  const items = [
    ...fresh.map((id, index) => ({ product: new mongoose.Types.ObjectId(id), at: new Date(now.getTime() - index) })),
    ...(saved?.items ?? []).filter((item) => !fresh.includes(String(item.product))),
  ].slice(0, RECENT_LIMIT);
  await RecentView.updateOne({ _id: user }, { $set: { items } }, { upsert: true });
}

export async function recentCards(user: Types.ObjectId) {
  const saved = await RecentView.findById(user).lean();
  return byIds((saved?.items ?? []).map((item) => String(item.product)));
}

export async function forget(user: Types.ObjectId) {
  await RecentView.deleteOne({ _id: user });
}
