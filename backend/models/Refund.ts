/**
 * Money given back to a customer after delivery. Module: finance. Written only by services/refunds.ts, which works out
 * every amount from the order; staff choose the items, not the sums. Never changed or deleted.
 * `paidBy` says who carries the cost of the goods: the seller (it is taken from their next payment, and GreenFarm gives
 * back its percentage) or GreenFarm. Tax and a refunded delivery fee are never charged to the seller.
 */
import mongoose, { type InferSchemaType } from 'mongoose';

const money = { type: Number, required: true, min: 0, immutable: true } as const;
export const REFUND_BEARERS = ['seller', 'greenfarm'] as const;
const schema = new mongoose.Schema({
  order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, immutable: true },
  number: { type: String, required: true, immutable: true },
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true, immutable: true },
  // `line` is the item's place in the order, which never changes.
  items: { type: [new mongoose.Schema({
    line: { type: Number, required: true }, name: { type: String, required: true }, unit: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 }, amount: { type: Number, required: true }, commission: { type: Number, required: true },
  }, { _id: false })], default: [], immutable: true },
  goods: money, tax: money, deliveryFee: money, total: { ...money, min: 0.01 },
  // GreenFarm's percentage given back to the seller; 0 when GreenFarm pays.
  commission: money,
  paidBy: { type: String, enum: REFUND_BEARERS, required: true, immutable: true },
  method: { type: String, enum: ['cash', 'mobile-money'], required: true, immutable: true },
  reference: { type: String, trim: true, maxlength: 40, immutable: true },
  reason: { type: String, required: true, trim: true, maxlength: 300, immutable: true },
  by: { type: String, required: true, maxlength: 254, immutable: true },
  /**
   * A staff refund the seller pays (security audit GF-05): the seller is charged only once the Super Admin or another
   * finance administrator approves ("approved", services/refunds.ts approveSellerCharge). "declined": GreenFarm carries it
   * instead, and paidBy then says so. Missing for the Super Admin's own refunds and GreenFarm's, charged at once as before.
   */
  sellerCharge: { type: new mongoose.Schema({
    amount: { type: Number, required: true, min: 0.01 },
    state: { type: String, enum: ['waiting', 'approved', 'declined'], required: true },
    by: { type: String, maxlength: 254 },
    at: Date,
  }, { _id: false }) },
}, { timestamps: { updatedAt: false }, versionKey: false });

schema.index({ order: 1 });
schema.index({ createdAt: -1, _id: -1 });
schema.index({ 'sellerCharge.state': 1 }, { partialFilterExpression: { 'sellerCharge.state': 'waiting' } }); // the badge's count
schema.index({ reference: 1 }, { unique: true, partialFilterExpression: { reference: { $type: 'string' } } });
export type RefundFields = InferSchemaType<typeof schema>;
export default mongoose.model('Refund', schema);
