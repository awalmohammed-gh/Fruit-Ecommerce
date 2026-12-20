/**
 * Cash missing from a rider's hand-in, until it is repaid or GreenFarm lets it go. Module: delivery.
 * Created by services/riderPayments.ts handIn when the count is short, with the hand-in's reason. `left` is what is
 * still missing; each entry says what brought it down, who recorded it and when. The seller's money is never touched.
 */
import mongoose, { type InferSchemaType } from 'mongoose';

const schema = new mongoose.Schema({
  partner: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryPartner', required: true, immutable: true },
  handIn: { type: mongoose.Schema.Types.ObjectId, ref: 'RiderHandIn', required: true, immutable: true, unique: true },
  amount: { type: Number, required: true, min: 0.01, immutable: true },
  left: { type: Number, required: true, min: 0 },
  reason: { type: String, required: true, trim: true, maxlength: 300, immutable: true },
  entries: { type: [new mongoose.Schema({
    kind: { type: String, enum: ['repaid', 'let-go'], required: true }, amount: { type: Number, required: true, min: 0.01 },
    note: { type: String, trim: true, maxlength: 300, default: '' }, by: { type: String, required: true, maxlength: 254 }, at: { type: Date, required: true },
  }, { _id: false })], default: [] },
}, { timestamps: { updatedAt: false }, optimisticConcurrency: true });

schema.index({ left: -1, createdAt: -1 }); // still missing, for every rider
schema.index({ partner: 1, createdAt: -1 });
export type RiderShortageFields = InferSchemaType<typeof schema>;
export default mongoose.model('RiderShortage', schema);
