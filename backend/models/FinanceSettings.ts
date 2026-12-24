/**
 * The money rules only the Super Admin sets: tax, the rider's part of the delivery fee, when GreenFarm starts taking its
 * percentage, and whether sellers are paid through GreenFarm. One document (_id "finance"); until it is first saved,
 * the values in FINANCE_START apply, which change nothing about how orders are priced.
 * Module: finance. Read by services/finance.ts and deliveryFees.ts, written by controllers/financeController.ts.
 * Audit: updatedBy and the last 20 changes are kept in `history`, like DeliverySettings. Placed orders keep the tax,
 * percentage and rider's part they were placed with.
 */
import mongoose from 'mongoose';
import { pricing } from '../config/pricing.js';
import { HISTORY_KEPT } from './DeliveryRate.js';

/** Percentages have at most two decimals. */
export const isPercent = (value: unknown, max = 100): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max && Math.round(value * 100) / 100 === value;
export const percent = (max: number) => ({
  type: Number, min: 0, max, validate: { validator: (value: unknown) => value == null || isPercent(value, max), message: 'Use a percentage with at most two decimal places' },
} as const);

export const MAX_TAX = 50;
export const MAX_COMMISSION = 50;
export const MAX_HOLD_DAYS = 60;

export interface FinanceValues {
  taxEnabled: boolean; taxRate: number;
  /** The percentage of each delivery fee that belongs to the rider. */
  riderShare: number;
  /** Orders placed from this moment carry GreenFarm's percentage. Null: GreenFarm takes nothing. */
  commissionStartsAt: Date | null;
  /** Sellers can be paid, and see what is ready for them. */
  payoutsOpen: boolean;
  /** Staff can have Paystack send a seller's money instead of sending it by hand (services/paystackTransfers.ts). */
  paystackPayouts: boolean;
  /** Days between a customer paying and the seller's money being ready, so problems are found first. */
  holdDays: number;
}
export const FINANCE_START: FinanceValues = {
  taxEnabled: true, taxRate: pricing.taxRate * 100, riderShare: 0, commissionStartsAt: null, payoutsOpen: false, paystackPayouts: false, holdDays: 2,
};

const values = {
  taxEnabled: { type: Boolean, required: true },
  taxRate: { ...percent(MAX_TAX), required: true },
  riderShare: { ...percent(100), required: true },
  commissionStartsAt: { type: Date, default: null },
  payoutsOpen: { type: Boolean, required: true },
  paystackPayouts: { type: Boolean, default: false },
  holdDays: { type: Number, required: true, min: 0, max: MAX_HOLD_DAYS, validate: Number.isInteger },
} as const;

const change = new mongoose.Schema({ ...values, by: { type: String, required: true, maxlength: 254 }, at: { type: Date, default: Date.now } }, { _id: false });

const schema = new mongoose.Schema({
  _id: { type: String, default: 'finance' },
  ...values,
  updatedBy: { type: String, required: true, maxlength: 254 },
  history: { type: [change], default: [], validate: (entries: unknown[]) => entries.length <= HISTORY_KEPT },
}, { timestamps: true, optimisticConcurrency: true });

export default mongoose.model('FinanceSettings', schema);
