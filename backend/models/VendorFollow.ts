/**
 * VendorFollow: one customer following one seller's store. Module: following stores (services/followers.ts).
 *
 * A row exists while the customer follows the store; unfollowing deletes it. The store's follower count is kept
 * beside it in VendorStanding (one number to read, instead of counting rows on every product page), changed in the
 * same transaction as the row.
 *
 * Indexes (both new with this feature, nothing else changes):
 * - { user, vendorId } unique: a customer follows a store once; also serves "is this customer following?" and the
 *   customer's own list of stores.
 * - { vendorId, _id }: the store's followers in pages of a few hundred, when a new product is announced to them.
 */
import mongoose, { type InferSchemaType } from 'mongoose';

const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true, immutable: true },
  createdAt: { type: Date, default: Date.now, immutable: true },
}, { versionKey: false });

schema.index({ user: 1, vendorId: 1 }, { unique: true });
schema.index({ vendorId: 1, _id: 1 });

export type VendorFollowRecord = InferSchemaType<typeof schema>;
export default mongoose.model('VendorFollow', schema);
