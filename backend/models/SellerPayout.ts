/**
 * One payment of a seller's earnings. Module: finance. Written only by services/sellerEarnings.ts.
 *
 * Two steps, so the same money can't go out twice. "sending": the orders and corrections it covers are locked to it
 * (Order.payout, SellerAdjustment.payout) while the money is sent: by a person, outside this system, or by Paystack
 * (`via`, services/paystackTransfers.ts), whose own answer is then the only thing that finishes it. Then "paid" with
 * the transaction's reference, or "cancelled", which frees them again. A seller has one "sending" payout at most, and a
 * reference is used once (unique indexes below), so neither a second tap nor two staff at once can pay twice.
 * Amounts, orders and the account it goes to are fixed when it starts; records are never deleted.
 *
 * Second approval (security audit GF-05): a payout a staff member starts waits (`waitsForApproval`) until the Super
 * Admin or another finance administrator approves it (`approvedBy`, `approvedAt`). Until then nobody records it as
 * paid, and Paystack isn't asked to send it. The Super Admin's own payouts don't wait.
 */
import mongoose, { type HydratedDocument, type InferSchemaType } from 'mongoose';

export const PAYOUT_STATUSES = ['sending', 'paid', 'cancelled'] as const;
export type PayoutStatus = typeof PAYOUT_STATUSES[number];
/** Who sends the money. Payments from before Paystack could have none saved: they were by hand. */
export const PAYOUT_WAYS = ['hand', 'paystack'] as const;
export type PayoutWay = typeof PAYOUT_WAYS[number];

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
  via: { type: String, enum: PAYOUT_WAYS, default: 'hand', immutable: true },
  // Paystack only: its own code for the transfer, and whether it waits for the code it sent to the business's phone.
  transferCode: { type: String, maxlength: 100 },
  needsCode: { type: Boolean, default: undefined },
  reference: { type: String, trim: true, maxlength: 60 },
  cancelReason: { type: String, trim: true, maxlength: 300 },
  startedBy: { ...person, required: true, immutable: true },
  // True only while it waits for a second person's approval; then who approved it, and when.
  waitsForApproval: { type: Boolean, default: undefined },
  approvedBy: person,
  approvedAt: Date,
  finishedBy: person,
  finishedAt: Date,
}, { timestamps: true, optimisticConcurrency: true });

schema.index({ vendorId: 1 }, { name: 'one_open_payout', unique: true, partialFilterExpression: { open: true } });
schema.index({ reference: 1 }, { unique: true, partialFilterExpression: { reference: { $type: 'string' } } });
schema.index({ vendorId: 1, createdAt: -1, _id: -1 }); // a seller's payouts, newest first
schema.index({ createdAt: -1, _id: -1 });
schema.index({ waitsForApproval: 1 }, { partialFilterExpression: { waitsForApproval: true } }); // the badge's count

export type SellerPayoutDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export default mongoose.model('SellerPayout', schema);
