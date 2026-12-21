/**
 * PushSubscription: one browser on one device that receives push notifications for one signed-in account. Module: push
 * notifications. Written by controllers/pushController.ts (the account's own requests only) and by
 * services/pushDelivery.ts (delivery outcomes, and removing a subscription the push service says is gone).
 *
 * - One record per browser and account type: the same laptop can receive for a customer (and seller) account and for a
 *   rider account, but a second customer signing in on that browser takes the record over, so the first person's
 *   notices stop appearing there.
 * - accountId matches Notification.recipient: a customer's or rider's ID, or "admin" for the super admin.
 * - endpoint and keys are what the browser's push service needs; they are private (anyone holding them could send to
 *   that browser), so they are never returned by an API.
 * - off: the categories (config/pushCategories.ts) this device doesn't want by push; promotions: offers by push, which
 *   need this device's own consent and are off until it is given.
 * - expiresAt: pushed forward whenever the app confirms the subscription, so devices no longer used disappear on
 *   their own (TTL index), as do ones the push service reports gone (deleted at once).
 */
import mongoose, { type InferSchemaType } from 'mongoose';
import { ACCOUNT_TYPES } from './Session.js';

/** How long a subscription is kept without the app confirming it (opening a page that checks it). */
export const PUSH_SUBSCRIPTION_LIFETIME_MS = 120 * 86_400_000;
/** The most devices one account keeps: the oldest goes when another is added. */
export const PUSH_DEVICES_PER_ACCOUNT = 10;

const schema = new mongoose.Schema({
  accountType: { type: String, enum: ACCOUNT_TYPES, required: true },
  accountId: { type: String, required: true, maxlength: 64 },
  endpoint: { type: String, required: true, maxlength: 2048 },
  keys: {
    p256dh: { type: String, required: true, maxlength: 200 },
    auth: { type: String, required: true, maxlength: 64 },
  },
  // "Chrome on Android", from the User-Agent, so a person can tell their devices apart.
  device: { type: String, default: '', maxlength: 60 },
  off: { type: [{ type: String, maxlength: 40 }], default: [] },
  promotions: { type: Boolean, default: false },
  lastSuccessAt: { type: Date, default: null },
  lastFailureAt: { type: Date, default: null },
  // Failures in a row; reset by a delivery that works. A device that keeps failing is removed (services/pushDelivery.ts).
  failures: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true, default: () => new Date(Date.now() + PUSH_SUBSCRIPTION_LIFETIME_MS) },
}, { timestamps: true, versionKey: false });

// One record per browser per account type (the endpoint identifies the browser's subscription).
schema.index({ endpoint: 1, accountType: 1 }, { unique: true });
// The devices of the accounts a notice is for: one query per account type for a whole batch of notices.
schema.index({ accountType: 1, accountId: 1, updatedAt: -1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type PushSubscriptionRecord = InferSchemaType<typeof schema> & { _id: mongoose.Types.ObjectId };
export default mongoose.model('PushSubscription', schema);
