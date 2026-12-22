/**
 * VendorStanding: a store's follower count and its measured performance, one document per seller with the seller's
 * ID as its own _id. Module: following stores and seller scores (services/vendorStanding.ts, services/followers.ts).
 *
 * Kept apart from Vendor on purpose: these numbers change often (every follow, every finished order), and a change
 * to a Vendor document would move its updatedAt, which open screens watch for (services/liveChanges.ts). Here they
 * change nothing else. Reads and writes go by _id, so no extra index is needed.
 *
 * Fields:
 * - followers: how many customers follow the store (changed with each VendorFollow row, in the same transaction).
 * - performance: worked out from the store's last 90 days of orders (services/vendorStanding.ts measureStanding):
 *   finished (orders that count towards quality: delivered, or cancelled by the seller or for not being confirmed),
 *   good (delivered without a refund the seller paid for), timed (delivered orders whose packing time is known) and
 *   readyHours (the middle packing time, order placed to packed, in hours; null when none were timed).
 *   cancelled is how many of the finished orders the seller cancelled or didn't confirm in time; missing on figures
 *   saved before 2026-12-22, which are worked out again the next time someone looks.
 *   measuredAt is when it was worked out; an old one is worked out again when someone looks.
 * - announcedAt: when the store's followers were last told about a new product (at most one message every few hours).
 */
import mongoose, { type InferSchemaType } from 'mongoose';

const performance = new mongoose.Schema({
  finished: { type: Number, required: true, min: 0 },
  good: { type: Number, required: true, min: 0 },
  cancelled: { type: Number, min: 0 },
  timed: { type: Number, required: true, min: 0 },
  readyHours: { type: Number, default: null, min: 0 },
  measuredAt: { type: Date, required: true },
}, { _id: false });

const schema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true },
  followers: { type: Number, default: 0, min: 0 },
  performance: { type: performance, default: undefined },
  announcedAt: { type: Date, default: undefined },
}, { versionKey: false });

export type VendorStandingRecord = InferSchemaType<typeof schema>;
export default mongoose.model('VendorStanding', schema);
