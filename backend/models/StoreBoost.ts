/**
 * One paid Official Store advert (2026-12-22): a seller pays a fixed price to show its store, with its products, in
 * the "<Store> Official Store" row on the home page for a number of days. Module: promotions. Written only by
 * services/boosts.ts, which pays for it exactly like a Product Boost (models/ProductBoost.ts): mobile money through
 * Paystack, or from earnings GreenFarm holds. The statuses, the package copy and the payment are the same as there.
 *
 * Its own collection, so Product Boosts' indexes are never touched. `open` is true only while waiting for payment or
 * running, and the unique index on { vendorId } where open is true allows one such advert per seller. When several
 * stores have paid, the home page shows one at a time, taking turns (services/boosts.ts officialStore).
 * storeName is the business name when it was bought (the home page reads the current name from the seller).
 */
import mongoose, { type HydratedDocument, type InferSchemaType } from 'mongoose';
import { BOOST_STATUSES, boostPackageSchema, boostPaymentSchema } from './ProductBoost.js';

const schema = new mongoose.Schema({
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true, immutable: true },
  storeName: { type: String, required: true, maxlength: 120, immutable: true },
  package: { type: boostPackageSchema, required: true, immutable: true },
  status: { type: String, enum: BOOST_STATUSES, required: true },
  open: { type: Boolean },
  startsAt: { type: Date, default: null },
  endsAt: { type: Date, default: null },
  payment: { type: boostPaymentSchema, required: true },
  note: { type: String, default: '', maxlength: 300 },
  by: { type: String, required: true, maxlength: 254, immutable: true },
  stoppedBy: { type: String, maxlength: 254 },
  // As in ProductBoost.ts.
  hiddenAt: { type: Date },
  sellerHidden: { type: Boolean },
  remindedAt: { type: Date },
  endNoticeAt: { type: Date },
  counted: { type: Boolean },
}, { timestamps: true });

// One advert waiting for payment or running per seller.
schema.index({ vendorId: 1 }, { unique: true, partialFilterExpression: { open: true } });
// The home page's Official Store row: what is running now.
schema.index({ status: 1, endsAt: 1 });
// A seller's adverts, newest first; and the admin's list.
schema.index({ vendorId: 1, createdAt: -1 });
schema.index({ createdAt: -1 });
// Paystack's notice finds the advert by its reference; one advert per payment.
schema.index({ 'payment.reference': 1 }, { unique: true, partialFilterExpression: { 'payment.reference': { $type: 'string' } } });

export type StoreBoostFields = InferSchemaType<typeof schema>;
export type StoreBoostDocument = HydratedDocument<StoreBoostFields>;
export default mongoose.model('StoreBoost', schema);
