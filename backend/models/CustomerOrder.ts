/**
 * Customer-owned receipt for one checkout (Phase 11), which may span several sellers. Child Order records (one per
 * seller, parentOrderId) own fulfilment and cash collection; the receipt keeps what was placed, and its totals are
 * the sum of the children's as placed. services/checkout.ts writes the parent and its children in one transaction.
 * It also holds the checkout's replay key (Idempotency-Key), so sending the same checkout twice places it once.
 */
import mongoose from 'mongoose';
import { pricing } from '../config/pricing.js';

const money = {
  type: Number, required: true, immutable: true, min: 0,
  validate: { validator: (value: number) => Number.isFinite(value) && Number.isSafeInteger(Math.round(value * 100)) && Math.round(value * 100) / 100 === value,
    message: 'Use a monetary amount with at most two decimal places' },
} as const;

const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  checkoutKey: { type: String, required: true, immutable: true, select: false, match: /^[\w-]{16,100}$/ },
  currency: { type: String, enum: [pricing.currency], default: pricing.currency, required: true, immutable: true },
  paymentMethod: { type: String, enum: ['cash'], required: true, immutable: true },
  subtotal: money,
  deliveryFee: money,
  tax: money,
  total: money,
}, { timestamps: { updatedAt: false }, versionKey: false });

schema.pre('validate', function () {
  const amounts = [this.subtotal, this.deliveryFee, this.tax, this.total];
  if (amounts.every(Number.isFinite) && Math.round(this.total * 100) !==
    amounts.slice(0, 3).reduce((sum, amount) => sum + Math.round(amount * 100), 0))
    this.invalidate('total', 'Total must equal subtotal, delivery and tax');
});

schema.index({ user: 1, checkoutKey: 1 }, { unique: true });
schema.index({ user: 1, _id: -1 }); // bounded customer history without a duplicated child array

export default mongoose.model('CustomerOrder', schema);
