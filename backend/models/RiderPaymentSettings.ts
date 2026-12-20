/**
 * How riders take payment at the door: GreenFarm's own mobile money account and the cash limit. One document
 * (_id "rider-payments"); until it is first saved there is no mobile money account, so riders take cash only.
 * Module: delivery. Read by services/riderPayments.ts, written by controllers/riderPaymentController.ts (delivery:write).
 * Audit: updatedBy and the last 20 changes are kept in `history`, like DeliverySettings.
 */
import mongoose from 'mongoose';
import { HISTORY_KEPT } from './DeliveryRate.js';

export const MOMO_NETWORKS = { mtn: 'MTN MoMo', telecel: 'Telecel Cash', at: 'AT Money' } as const;
export type MomoNetwork = keyof typeof MOMO_NETWORKS;
export const DEFAULT_CASH_LIMIT = 1000;
export const MAX_CASH_LIMIT = 100_000;

// An empty number means mobile money isn't offered.
const values = {
  cashLimit: { type: Number, required: true, min: 0, max: MAX_CASH_LIMIT },
  momoNetwork: { type: String, enum: [...Object.keys(MOMO_NETWORKS), ''], default: '' },
  momoNumber: { type: String, trim: true, maxlength: 25, default: '' },
  momoName: { type: String, trim: true, maxlength: 80, default: '' },
} as const;

const change = new mongoose.Schema({ ...values, by: { type: String, required: true, maxlength: 254 }, at: { type: Date, default: Date.now } }, { _id: false });

const schema = new mongoose.Schema({
  _id: { type: String, default: 'rider-payments' },
  ...values,
  updatedBy: { type: String, required: true, maxlength: 254 },
  history: { type: [change], default: [], validate: (entries: unknown[]) => entries.length <= HISTORY_KEPT },
}, { timestamps: true, optimisticConcurrency: true });

export default mongoose.model('RiderPaymentSettings', schema);
