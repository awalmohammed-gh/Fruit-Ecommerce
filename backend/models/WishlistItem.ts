/**
 * WishlistItem: one product a customer saved for later. Module: wishlist (services/wishlist.ts).
 * A row exists while the product is saved; removing it deletes the row. Nothing about the product is copied, so the
 * wishlist always shows today's price and stock.
 * Index { user, product } unique: a product is saved once; it also serves the customer's own list.
 */
import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, immutable: true },
  createdAt: { type: Date, default: Date.now, immutable: true },
}, { versionKey: false });

schema.index({ user: 1, product: 1 }, { unique: true });

export default mongoose.model('WishlistItem', schema);
