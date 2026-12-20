/**
 * Goods received for an option on pre-order: one record per delivery the seller (or GreenFarm, for its own products)
 * writes down. Module: pre-orders. Written only by services/preorderFulfilment.ts recordArrival.
 *
 * Purpose: the same delivery can't be counted twice (requestKey, unique per seller: a double click or a retry after a
 * lost answer finds the first record), and there is a history of what came, when, and who recorded it.
 * Vendor isolation: vendorId comes from the verified membership or the platform route, and every read filters by it.
 */
import mongoose from 'mongoose';
import { preorderPolicy } from '../config/preorderPolicy.js';

const fixed = { required: true, immutable: true } as const;
const schema = new mongoose.Schema({
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', ...fixed },
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', ...fixed },
  variantId: { type: mongoose.Schema.Types.ObjectId, ...fixed },
  round: { type: mongoose.Schema.Types.ObjectId, ...fixed },
  quantity: { type: Number, min: 1, max: preorderPolicy.maxArrival, validate: Number.isInteger, ...fixed },
  // A seller member's user ID, or a platform operator's email (the same rule as VendorActivity.actor).
  actor: { type: String, maxlength: 254, ...fixed },
  requestKey: { type: String, maxlength: 100, ...fixed },
}, { timestamps: { updatedAt: false }, versionKey: false });

// Refuses the same request twice. It also starts with the seller, for that seller's history.
schema.index({ vendorId: 1, requestKey: 1 }, { unique: true });
schema.index({ vendorId: 1, createdAt: -1 });

export default mongoose.model('StockArrival', schema);
