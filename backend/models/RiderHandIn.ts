/**
 * Rider hand-ins: one record each time the office counts cash a rider brings in. Module: delivery.
 * Written only by services/riderPayments.ts handIn (platform staff with delivery:write), never by a rider.
 *
 * `orders` are the delivered cash orders it covers; each of them points back here (Order.payment.handIn), which is what
 * takes it off the cash the rider still holds. `expected` is their total, `counted` what was really there, and a
 * difference always has a reason. Records are never changed or deleted.
 */
import mongoose, { type InferSchemaType } from 'mongoose';

const money = { type: Number, required: true, min: 0, immutable: true } as const;

const schema = new mongoose.Schema({
  partner: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryPartner', required: true, immutable: true },
  orders: { type: [new mongoose.Schema({
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true },
    number: { type: String, required: true },
    amount: { type: Number, required: true },
  }, { _id: false })], required: true, immutable: true },
  expected: money, counted: money,
  // counted minus expected: below zero is a shortage.
  difference: { type: Number, required: true, immutable: true },
  reason: { type: String, trim: true, maxlength: 300, default: '', immutable: true },
  // The staff member who counted it.
  by: { type: String, required: true, maxlength: 254, immutable: true },
}, { timestamps: { updatedAt: false }, versionKey: false });

// The hand-in history, newest first, for every rider or one of them.
schema.index({ createdAt: -1, _id: -1 });
schema.index({ partner: 1, createdAt: -1 });

export type RiderHandInFields = InferSchemaType<typeof schema>;
export default mongoose.model('RiderHandIn', schema);
