/**
 * Following stores: customers follow a seller's store, see the stores they follow, and hear about the store's new
 * products. Module: following stores (controllers/followController.ts; announcements from productController).
 *
 * Following: one VendorFollow row per customer and store, and the store's follower count in VendorStanding, changed
 * together in one transaction. Following twice, or unfollowing a store not followed, changes nothing. A customer can
 * follow up to MAX_FOLLOWS stores. Only stores the shop shows can be followed; a store that is hidden later can
 * still be unfollowed.
 *
 * New products: a product created from now on is marked followersNotice "waiting" (productController). The first time
 * it is public (published, approved, and its store open), announceNewProduct marks it "sent" (once, even if two
 * requests race) and tells the store's followers, at most once every ANNOUNCE_GAP_HOURS per store, so a seller adding
 * twenty products doesn't send twenty messages. Products from before this feature have no mark and are never
 * announced.
 * Who is told: only followers who turned on "New products from stores you follow" (preferences.notifications
 * .followedStores, off until the customer turns it on) and whose account is active. Others get no notice at all.
 * Each is an ordinary private bell notice (type "followed-store"), so it is pushed to their devices like any other
 * (services/pushDelivery.ts). Followers are read FOLLOWER_PAGE at a time by the { vendorId, _id } index, and each page
 * of notices is saved in one transaction (one counter update and one insert), so a big store never loads everyone
 * at once. It runs in the background, after the seller's or admin's save has been answered.
 */
import mongoose, { type Types } from 'mongoose';
import Vendor, { availableVendorStatus, vendorSlug } from '../models/Vendor.js';
import VendorFollow from '../models/VendorFollow.js';
import VendorStanding from '../models/VendorStanding.js';
import Product, { listingAvailability } from '../models/Product.js';
import User from '../models/User.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import { createNotification, noticesTogether } from './notifications.js';
import { inBackground } from './background.js';
import { sellerCardProjection } from './publicVendors.js';

/** The most stores one customer can follow. */
export const MAX_FOLLOWS = 500;
/** A store's followers hear about a new product at most this often. */
export const ANNOUNCE_GAP_HOURS = 6;
/** Followers read, and notices saved, this many at a time. */
export const FOLLOWER_PAGE = 500;
export const FOLLOWED_STORE_NOTICE = 'followed-store';

const isDuplicate = (error: unknown) => (error as { code?: number })?.code === 11000;

/** The store a slug names, or a 404. `shown` limits it to stores the shop shows (needed to follow, not to unfollow). */
async function storeBySlug(slug: string, shown: boolean) {
  if (typeof slug !== 'string' || slug.length > 60 || !vendorSlug.test(slug)) throw new HttpError(404, 'Store not found');
  const store = await Vendor.findOne({ slug, ...(shown && availableVendorStatus) }).select('_id name slug').lean();
  if (!store) throw new HttpError(404, 'Store not found');
  return store;
}

const followerCount = async (vendorId: Types.ObjectId) =>
  Math.max(0, (await VendorStanding.findById(vendorId).select('followers').lean())?.followers ?? 0);

/** Whether the customer follows the store, and its follower count. */
export async function followState(userId: Types.ObjectId, slug: string) {
  const store = await storeBySlug(slug, false);
  const [row, followers] = await Promise.all([
    VendorFollow.exists({ user: userId, vendorId: store._id }), followerCount(store._id),
  ]);
  return { following: !!row, followers };
}

/** Follows a store the shop shows. Following again changes nothing. */
export async function follow(userId: Types.ObjectId, slug: string) {
  const store = await storeBySlug(slug, true);
  if (!await VendorFollow.exists({ user: userId, vendorId: store._id })
    && await VendorFollow.countDocuments({ user: userId }) >= MAX_FOLLOWS)
    throw new HttpError(409, `You can follow up to ${MAX_FOLLOWS} stores. Unfollow one to follow another.`);
  try {
    await mongoose.connection.transaction(async (session) => {
      // Added only if missing: following again leaves the row, and the count, as they are.
      const added = await VendorFollow.updateOne({ user: userId, vendorId: store._id },
        { $setOnInsert: { createdAt: new Date() } }, { upsert: true, session });
      if (added.upsertedCount) await VendorStanding.updateOne({ _id: store._id }, { $inc: { followers: 1 } }, { upsert: true, session });
    });
  } catch (error) {
    // Two follows of the same store at the same moment: the other one counted it.
    if (!isDuplicate(error)) throw error;
  }
  return { following: true, followers: await followerCount(store._id) };
}

/** Stops following a store, even one the shop no longer shows. Unfollowing a store not followed changes nothing. */
export async function unfollow(userId: Types.ObjectId, slug: string) {
  const store = await storeBySlug(slug, false);
  await mongoose.connection.transaction(async (session) => {
    const removed = await VendorFollow.deleteOne({ user: userId, vendorId: store._id }, { session });
    if (removed.deletedCount)
      await VendorStanding.updateOne({ _id: store._id, followers: { $gt: 0 } }, { $inc: { followers: -1 } }, { session });
  });
  return { following: false, followers: await followerCount(store._id) };
}

/**
 * The stores the customer follows that the shop still shows, newest followed first, with each one's follower count.
 * Bounded by MAX_FOLLOWS.
 */
export async function followedStores(userId: Types.ObjectId) {
  const rows = await VendorFollow.find({ user: userId }).sort({ createdAt: -1 }).limit(MAX_FOLLOWS).select('vendorId createdAt').lean();
  if (!rows.length) return [];
  const ids = rows.map((row) => row.vendorId);
  const [stores, standings] = await Promise.all([
    // The public directory's fields only (sellerCardProjection decides "verified" without reading anything else).
    Vendor.aggregate<{ _id: Types.ObjectId; slug: string; name: string; logo?: string; location?: string; verified: boolean }>([
      { $match: { _id: { $in: ids }, ...availableVendorStatus } },
      { $project: { ...sellerCardProjection, _id: 1, logo: 1, location: 1 } },
    ]),
    VendorStanding.find({ _id: { $in: ids } }).select('followers').lean(),
  ]);
  const byId = new Map(stores.map((store) => [String(store._id), store]));
  const followers = new Map(standings.map((standing) => [String(standing._id), standing.followers ?? 0]));
  return rows.flatMap((row) => {
    const store = byId.get(String(row.vendorId));
    if (!store) return [];
    return [{
      slug: store.slug, name: store.name, logo: store.logo ?? '', location: store.location ?? '',
      verified: store.verified, official: GREENFARM_VENDOR_ID.equals(store._id),
      followers: Math.max(0, followers.get(String(row.vendorId)) ?? 0), followedAt: row.createdAt,
    }];
  });
}

const announcing = new Set<Promise<unknown>>();
/** Starts announceNewProduct in the background, so the save that made the product public is answered first. */
export function announceLater(productId: Types.ObjectId) {
  const work = inBackground('New product for followers', () => announceNewProduct(productId));
  announcing.add(work);
  void work.finally(() => announcing.delete(work));
}
/** Tests: resolves when the announcements started so far have finished. */
export async function announcementsIdle() { while (announcing.size) await Promise.all([...announcing]); }

/**
 * Tells the store's followers about a new product, the first time it is public. See the file comment.
 * @returns how many followers were told (0 when nothing was sent)
 */
export async function announceNewProduct(productId: Types.ObjectId) {
  const product = await Product.findOne({ _id: productId, followersNotice: 'waiting' })
    .select('+followersNotice vendorId name slug').lean();
  if (!product) return 0;
  const vendorId = (product.vendorId as Types.ObjectId | null | undefined) ?? GREENFARM_VENDOR_ID;
  const store = await Vendor.findOne({ _id: vendorId, ...availableVendorStatus }).select('name').lean();
  if (!store) return 0; // the store is closed: the product stays "waiting" until it is public
  // Claim it: only one request marks it sent, and only while it is public.
  const claimed = await Product.updateOne({ _id: productId, followersNotice: 'waiting', ...listingAvailability(vendorId) },
    { $set: { followersNotice: 'sent' } }, { timestamps: false });
  if (!claimed.modifiedCount) return 0;
  // At most one announcement per store every ANNOUNCE_GAP_HOURS.
  const now = new Date();
  try {
    await VendorStanding.updateOne({ _id: vendorId, $or: [{ announcedAt: null }, { announcedAt: { $lte: new Date(now.getTime() - ANNOUNCE_GAP_HOURS * 3_600_000) } }] },
      { $set: { announcedAt: now } }, { upsert: true });
  } catch (error) {
    if (isDuplicate(error)) return 0; // announced recently
    throw error;
  }

  const notice = {
    audience: 'individual' as const, recipientAccount: 'customer' as const, type: FOLLOWED_STORE_NOTICE,
    title: `New from ${store.name}`.slice(0, 120),
    message: `${product.name} is now in ${store.name}'s store. Take a look.`.slice(0, 1000),
    link: `/products/${product.slug || String(product._id)}`,
  };
  let told = 0;
  let after: Types.ObjectId | undefined;
  for (;;) {
    const page = await VendorFollow.find({ vendorId, ...(after && { _id: { $gt: after } }) })
      .sort({ _id: 1 }).limit(FOLLOWER_PAGE).select('user').lean();
    if (!page.length) break;
    after = page[page.length - 1]!._id;
    const wanting = await User.find({ _id: { $in: page.map((row) => row.user) }, isActive: true, 'preferences.notifications.followedStores': true })
      .select('_id').lean();
    if (wanting.length) {
      // One counter update and one insert for the page (noticesTogether); pushed once the transaction commits.
      await mongoose.connection.transaction((session) => noticesTogether(session, async () => {
        for (const user of wanting) await createNotification({ ...notice, recipient: String(user._id) }, session);
      }));
      told += wanting.length;
    }
    if (page.length < FOLLOWER_PAGE) break;
  }
  return told;
}
