/**
 * Where one seller wants their money sent. Module: finance. One document per seller (_id is the vendor's ID).
 * Written only by the business's owner, who types their password again (controllers/sellerEarningsController.ts).
 * The full number is read by GreenFarm's finance staff only; the seller's own pages show its last digits, so a stolen
 * session can't read it. `changedAt` is shown to whoever pays, since a sudden change can mean a stolen account.
 * It also holds the seller's one open withdrawal `request` and the last one GreenFarm `refused` (services/withdrawals.ts).
 */
import mongoose from 'mongoose';
import { destination } from './SellerPayout.js';

const request = new mongoose.Schema({
  /** What was ready when they asked. The payment itself is worked out again. */
  amount: { type: Number, required: true, min: 0 },
  at: { type: Date, required: true },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { _id: false });
const refused = new mongoose.Schema({
  amount: { type: Number, required: true, min: 0 },
  reason: { type: String, required: true, maxlength: 300 },
  at: { type: Date, required: true },
}, { _id: false });

const schema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true },
  ...destination,
  changedAt: { type: Date, required: true },
  changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  request: { type: request, default: undefined },
  refused: { type: refused, default: undefined },
}, { timestamps: { updatedAt: false }, versionKey: false });

/** "0244000111" as its last three digits, for everyone but finance staff. */
export const maskedNumber = (number: string) => `•••• ${number.replace(/\s/g, '').slice(-3)}`;
export default mongoose.model('SellerPayoutDetails', schema);
