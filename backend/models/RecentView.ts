/**
 * Recently Viewed (home page redesign, 2026-12-22): the last products a signed-in customer opened, newest first, at
 * most RECENT_LIMIT. One document per customer, keyed by the customer's account (_id), so it needs no index of its own.
 * Guests keep their list in their own browser only (frontend/src/utils/recentlyViewed.ts); it is sent here when they
 * sign in. Only product IDs and times are kept: what a card shows is read fresh each time (services/recentViews.ts).
 * Module: storefront discovery. Private to the customer: never shown to sellers or staff.
 */
import mongoose, { type InferSchemaType } from 'mongoose';

export const RECENT_LIMIT = 20;

const seen = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  at: { type: Date, required: true },
}, { _id: false });

const schema = new mongoose.Schema({
  // The customer's User _id.
  _id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  items: { type: [seen], default: [], validate: { validator: (list: unknown[]) => list.length <= RECENT_LIMIT, message: `At most ${RECENT_LIMIT} products` } },
}, { timestamps: { createdAt: false, updatedAt: true } });

export type RecentViewFields = InferSchemaType<typeof schema>;
export default mongoose.model('RecentView', schema);
