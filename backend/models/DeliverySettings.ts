/**
 * The delivery charges that apply everywhere: whether GreenFarm charges for delivery at all, the fee for routes
 * without their own rate, and the order value above which delivery is free.
 *
 * Purpose: lets administrators switch the delivery fee on or off and change it without a deployment. One document
 * (_id "delivery"); until it is first saved, the starting values in config/pricing.ts apply.
 * Module: delivery. Read by services/deliveryFees.ts, written by controllers/deliveryRateController.ts (delivery:write).
 * Audit: updatedBy and the last 20 changes are kept in `history`, like DeliveryRate. Placed orders keep the fee they
 * were placed with.
 * extraPickupFee (since 2026-12-22): added to a trip's delivery fee for each seller after the first, because the rider
 * collects from each of them (services/oneCheckout.ts). 0 until administrators set it.
 */
import mongoose, { type InferSchemaType } from 'mongoose';
import { HISTORY_KEPT, MAX_DELIVERY_RATE } from './DeliveryRate.js';

export const MAX_FREE_DELIVERY_OVER = 100_000;
const money = (max: number) => ({
  type: Number, required: true, min: 0, max,
  validate: { validator: (value: number) => Number.isFinite(value) && Math.round(value * 100) / 100 === value, message: 'Use an amount with at most two decimal places' },
} as const);

const values = {
  // Off: delivery is free on every order, whatever the route's rate.
  feeEnabled: { type: Boolean, required: true },
  deliveryFee: money(MAX_DELIVERY_RATE),
  freeDeliveryEnabled: { type: Boolean, required: true },
  freeDeliveryOver: money(MAX_FREE_DELIVERY_OVER),
  // Not required: settings and history saved before it existed have none, which means 0.
  extraPickupFee: { ...money(MAX_DELIVERY_RATE), required: false, default: 0 },
} as const;

const change = new mongoose.Schema({ ...values, by: { type: String, required: true, maxlength: 254 }, at: { type: Date, default: Date.now } }, { _id: false });

const schema = new mongoose.Schema({
  _id: { type: String, default: 'delivery' },
  ...values,
  updatedBy: { type: String, required: true, maxlength: 254 },
  history: { type: [change], default: [], validate: (entries: unknown[]) => entries.length <= HISTORY_KEPT },
}, { timestamps: true, optimisticConcurrency: true });

export type DeliverySettingsFields = InferSchemaType<typeof schema>;
export default mongoose.model('DeliverySettings', schema);
