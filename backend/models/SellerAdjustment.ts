/**
 * Money added to or taken from what a seller is owed, apart from their orders. Module: finance.
 * "refund": a customer got money back for the seller's goods (written with the Refund). "correction": staff put a
 * mistake right, with a reason the seller reads. "boost" (since 2026-12-22): the seller paid for a Product Boost from
 * money GreenFarm holds for them (services/boosts.ts), always below zero, with the boost in `boost` (or, for an Official Store advert, in `storeBoost`).
 * It counts in the next payout, which records itself in `payout`.
 * Never changed otherwise: a wrong correction is put right with another one.
 */
import mongoose, { type InferSchemaType } from 'mongoose';

export const MAX_CORRECTION = 100_000;
const schema = new mongoose.Schema({
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true, immutable: true },
  kind: { type: String, enum: ['refund', 'correction', 'boost'], required: true, immutable: true },
  // Above zero is owed to the seller, below zero is taken from them.
  amount: { type: Number, required: true, immutable: true, validate: { validator: (value: number) => value !== 0, message: 'Enter an amount' } },
  note: { type: String, required: true, trim: true, maxlength: 300, immutable: true },
  order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', immutable: true },
  refund: { type: mongoose.Schema.Types.ObjectId, ref: 'Refund', immutable: true },
  boost: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductBoost', immutable: true },
  // Or the Official Store advert it paid for (kind "boost" too).
  storeBoost: { type: mongoose.Schema.Types.ObjectId, ref: 'StoreBoost', immutable: true },
  by: { type: String, required: true, maxlength: 254, immutable: true },
  payout: { type: mongoose.Schema.Types.ObjectId, ref: 'SellerPayout', default: null },
}, { timestamps: { updatedAt: false }, versionKey: false });

schema.index({ payout: 1, vendorId: 1, createdAt: 1 }); // still to settle, for every seller or one
schema.index({ vendorId: 1, createdAt: -1 });
export type SellerAdjustmentFields = InferSchemaType<typeof schema>;
export default mongoose.model('SellerAdjustment', schema);
