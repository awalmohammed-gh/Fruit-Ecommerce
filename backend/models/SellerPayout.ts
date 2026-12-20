/**
 * One payment of a seller's earnings. Module: finance. Written only by services/sellerEarnings.ts.
 *
 * Two steps, so the same money can't go out twice. "sending": the orders and corrections it covers are locked to it
 * (Order.payout, SellerAdjustment.payout) while someone sends the money by hand, outside this system. Then "paid" with
 * the transaction's reference, or "cancelled", which frees them again. A seller has one "sending" payout at most, and a
 * reference is used once (unique indexes below), so neither a second tap nor two staff at once can pay twice.
 * Amounts, orders and the account it goes to are fixed when it starts; records are never deleted.
 */
import mongoose, { type HydratedDocument, type InferSchemaType } from 'mongoose';

export const PAYOUT_STATUSES = ['sending', 'paid', 'cancelled'] as const;
export type PayoutStatus = typeof PAYOUT_STATUSES[number];

const money = { type: Number, required: true, immutable: true } as const;
const person = { type: String, maxlength: 254 } as const;
const line = { _id: false } as const;

/** Where a seller's money goes: what models/SellerPayoutDetails.ts holds, copied when a payout starts. */
export const destination = {
  method: { type: String, enum: ['mobile-money', 'bank'], required: true },
  // The mobile money network's or the bank's name, as people read it.
  provider: { type: String, required: true, trim: true, maxlength: 80 },
  number: { type: String, required: true, trim: true, maxlength: 34 },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  branch: { type: String, trim: true, maxlength: 80, default: '' },
} as const;

const schema = new mongoose.Schema({
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true, immutable: true },
  orders: { type: [new mongoose.Schema({
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true },
    number: { type: String, required: true }, sales: { type: Number, required: true }, commission: { type: Number, required: true }, amount: { type: Number, required: true },
  }, line)], required: true, immutable: true },
  corrections: { type: [new mongoose.Schema({
    adjustment: { type: mongoose.Schema.Types.ObjectId, ref: 'SellerAdjustment', required: true }, note: { type: String, required: true }, amount: { type: Number, required: true },
  }, line)], default: [], immutable: true },
  amount: { ...money, min: 0.01 },
  to: { type: new mongoose.Schema(destination, line), required: true, immutable: true },
  status: { type: String, enum: PAYOUT_STATUSES, required: true, default: 'sending' },
  // True only while sending: carries the "one at a time" index.
  open: { type: Boolean, default: undefined },
  reference: { type: String, trim: true, maxlength: 60 },
  cancelReason: { type: String, trim: true, maxlength: 300 },
  startedBy: { ...person, required: true, immutable: true },
  finishedBy: person,
  finishedAt: Date,
}, { timestamps: true, optimisticConcurrency: true });

schema.index({ vendorId: 1 }, { name: 'one_open_payout', unique: true, partialFilterExpression: { open: true } });
schema.index({ reference: 1 }, { unique: true, partialFilterExpression: { reference: { $type: 'string' } } });
schema.index({ vendorId: 1, createdAt: -1, _id: -1 }); // a seller's payouts, newest first
schema.index({ createdAt: -1, _id: -1 });

export type SellerPayoutDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export default mongoose.model('SellerPayout', schema);
