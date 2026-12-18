/**
 * Notification: one in-app notice, kept for 90 days. Module: notifications (customers, delivery partners, the admin
 * and, from Phase 9, seller teams). Read and dismissal state live in NotificationReceipt, per account.
 *
 * Audiences: "individual" (one account), "customers" and "all" (broadcasts), and "vendor" (Phase 9): a notice for
 * one seller business, shown in its seller workspace to the active members whose permissions include `permission`
 * (every member when it is null). A vendor notice never has a private recipient, and other audiences never carry a
 * vendorId, so a seller notice cannot reach a customer's bell or another business (see services/notifications.ts).
 * NotificationCounter gives each notice its feed sequence.
 */
import mongoose, { type HydratedDocument, type InferSchemaType } from 'mongoose';
import { ACCOUNT_TYPES } from './Session.js';
import { vendorPermissions } from './VendorMembership.js';

export const NOTIFICATION_RETENTION_MS = 90 * 86_400_000;
const schema = new mongoose.Schema({
  audience: { type: String, enum: ['individual', 'customers', 'all', 'vendor'], required: true },
  // Vendor notices only: the business, and the membership permission needed to see the notice (null: every member).
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', default: undefined },
  permission: { type: String, enum: [...vendorPermissions, null], default: undefined },
  // The existing environment admin has ID "admin"; customers and partners use MongoDB IDs.
  recipient: { type: String, default: null },
  recipientAccount: { type: String, enum: ACCOUNT_TYPES, default: null },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  message: { type: String, required: true, trim: true, maxlength: 1000 },
  type: { type: String, required: true, trim: true, maxlength: 40, default: 'system' },
  link: { type: String, default: '', maxlength: 500 },
  createdBy: { type: String, default: null },
  sequence: { type: Number, required: true, unique: true },
  createdAt: { type: Date, default: Date.now, required: true },
  expiresAt: { type: Date, default: () => new Date(Date.now() + NOTIFICATION_RETENTION_MS), required: true },
}, { toJSON: { versionKey: false } });

schema.pre('validate', function () {
  if (this.audience === 'individual' && (!this.recipient || !this.recipientAccount))
    this.invalidate('recipient', 'Individual notifications require a recipient and account type');
  if (this.audience !== 'individual' && (this.recipient || this.recipientAccount))
    this.invalidate('recipient', 'Broadcast notifications cannot have a private recipient');
  if (this.audience === 'vendor' && !this.vendorId)
    this.invalidate('vendorId', 'Seller notifications require a business');
  if (this.audience !== 'vendor' && (this.vendorId || this.permission))
    this.invalidate('vendorId', 'Only seller notifications can name a business');
});
schema.index({ audience: 1, sequence: -1 });
schema.index({ vendorId: 1, sequence: -1 }, { partialFilterExpression: { audience: 'vendor' } });
schema.index({ recipientAccount: 1, recipient: 1, sequence: -1 });
schema.index({ audience: 1, createdAt: -1 });
schema.index({ recipient: 1, createdAt: -1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export type NotificationDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export default mongoose.model('Notification', schema);

// Incremented inside the same transaction as notification creation. Committed sequences cannot arrive
// behind a polling cursor, even when two order transactions commit in a different order.
const counterSchema = new mongoose.Schema({ _id: String, value: { type: Number, default: 0, required: true } });
export const NotificationCounter = mongoose.model('NotificationCounter', counterSchema);
