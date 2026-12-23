/**
 * One paid Product Boost: a seller pays a fixed price to show one of its products in Sponsored Products on the home
 * page for a number of days (2026-12-22). Module: promotions. Written only by services/boosts.ts.
 *
 * Life of a boost (`status`):
 * - awaiting-payment: bought with mobile money, waiting for the seller to approve Paystack's prompt on their phone;
 * - active: paid; shown from startsAt until endsAt (the days start when the payment is confirmed);
 * - ended: its days are over (set when next looked at; shoppers stop seeing it at endsAt either way);
 * - failed: the mobile money payment didn't go through, or wasn't approved within 10 minutes;
 * - cancelled: the seller cancelled it before paying;
 * - stopped: GreenFarm took it down (a reason is kept; any refund is decided by staff, by hand);
 * - problem: Paystack reported a payment that doesn't match what was asked; the office checks it.
 * `open` is true only while awaiting payment or active, and the unique index on { product } where open is true allows
 * one such boost per product. `package` is a copy of what was bought, so later price changes never touch it.
 * Official Store adverts (models/StoreBoost.ts) are the same thing for a whole store, paid the same way.
 * Payment: `momo` (Paystack charge to the seller's phone; only the masked number is kept) or `earnings` (taken from
 * money GreenFarm holds for the seller, recorded as a SellerAdjustment of kind "boost").
 */
import mongoose, { type HydratedDocument, type InferSchemaType } from 'mongoose';
import { BOOST_PLACES } from '../config/boostPlaces.js';

export const BOOST_STATUSES = ['awaiting-payment', 'active', 'ended', 'failed', 'cancelled', 'stopped', 'problem'] as const;
export type BoostStatus = typeof BOOST_STATUSES[number];
export const BOOST_METHODS = ['momo', 'earnings'] as const;

/**
 * The package bought, copied at purchase (also used by models/StoreBoost.ts). packageId: which one it was, to count how
 * many were sold and to offer it again; missing in boosts bought before 2026-12-23. places: where this boost is shown,
 * whatever happens to the package later; missing in boosts bought before places existed (config/boostPlaces.ts).
 */
export const boostPackageSchema = new mongoose.Schema({
  packageId: { type: mongoose.Schema.Types.ObjectId }, name: { type: String, required: true, maxlength: 40 }, days: { type: Number, required: true }, price: { type: Number, required: true },
  places: { type: [{ type: String, enum: BOOST_PLACES }], default: undefined },
}, { _id: false });
/** How it was paid (also used by models/StoreBoost.ts). */
export const boostPaymentSchema = new mongoose.Schema({
  method: { type: String, enum: BOOST_METHODS, required: true },
  // Paystack: the reference GreenFarm sent, the seller's number masked (024•••••67), the network and Paystack's word.
  reference: { type: String, maxlength: 44 },
  phone: { type: String, maxlength: 20 },
  network: { type: String, maxlength: 10 },
  paystackStatus: { type: String, maxlength: 40 },
  paidAt: { type: Date, default: null },
  // Earnings: the deduction that paid for it.
  adjustment: { type: mongoose.Schema.Types.ObjectId, ref: 'SellerAdjustment' },
}, { _id: false });

const schema = new mongoose.Schema({
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true, immutable: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, immutable: true },
  productName: { type: String, required: true, maxlength: 200, immutable: true },
  package: { type: boostPackageSchema, required: true, immutable: true },
  status: { type: String, enum: BOOST_STATUSES, required: true },
  open: { type: Boolean },
  startsAt: { type: Date, default: null },
  endsAt: { type: Date, default: null },
  payment: { type: boostPaymentSchema, required: true },
  note: { type: String, default: '', maxlength: 300 },
  by: { type: String, required: true, maxlength: 254, immutable: true },
  stoppedBy: { type: String, maxlength: 254 },
  // Deleted by the Super Admin but kept for its payment record; and taken off the seller's own list
  // (services/advertDeletion.ts).
  hiddenAt: { type: Date },
  sellerHidden: { type: Boolean },
  // When the seller was told it ends soon, and that it ended (services/boostReminders.ts). Missing: not told.
  remindedAt: { type: Date },
  endNoticeAt: { type: Date },
  // Its views and openings are counted (services/boostCounts.ts). Missing: it started before counting existed.
  counted: { type: Boolean },
}, { timestamps: true });

// One boost waiting for payment or running per product.
schema.index({ product: 1 }, { unique: true, partialFilterExpression: { open: true } });
// Sponsored Products: what is running now.
schema.index({ status: 1, endsAt: 1 });
// A seller's boosts, newest first; and the admin's list.
schema.index({ vendorId: 1, createdAt: -1 });
schema.index({ createdAt: -1 });
schema.index({ 'payment.reference': 1 }, { unique: true, partialFilterExpression: { 'payment.reference': { $type: 'string' } } });

export type ProductBoostFields = InferSchemaType<typeof schema>;
export type ProductBoostDocument = HydratedDocument<ProductBoostFields>;
export default mongoose.model('ProductBoost', schema);
