/**
 * Where one seller wants their money sent. Module: finance. One document per seller (_id is the vendor's ID).
 * Written only by the business's owner, who types their password again (controllers/sellerEarningsController.ts).
 * The full number is read by GreenFarm's finance staff only; the seller's own pages show its last digits, so a stolen
 * session can't read it. `changedAt` is shown to whoever pays, since a sudden change can mean a stolen account.
 */
import mongoose from 'mongoose';
import { destination } from './SellerPayout.js';

const schema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true },
  ...destination,
  changedAt: { type: Date, required: true },
  changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: { updatedAt: false }, versionKey: false });

/** "0244000111" as its last three digits, for everyone but finance staff. */
export const maskedNumber = (number: string) => `•••• ${number.replace(/\s/g, '').slice(-3)}`;
export default mongoose.model('SellerPayoutDetails', schema);
