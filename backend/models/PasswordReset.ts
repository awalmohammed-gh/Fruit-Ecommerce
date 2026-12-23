import mongoose, { type HydratedDocument, type InferSchemaType } from 'mongoose';

/**
 * One password reset link. Only a SHA-256 hash of the link's token is stored; the token itself exists only in
 * the email. A link works once (usedAt), stops working when a newer one is sent or the password changes
 * (revokedAt), and expires after 15 minutes (expiresAt, always checked by the query itself). MongoDB removes
 * records a day after they expire.
 *
 * accountType keeps each account kind apart: a customer's link can only ever change a customer password, and a delivery
 * partner's only theirs, also when both use the same email. The admin has no email reset (see AUTH_SECURITY.md).
 */
export const RESET_ACCOUNT_TYPES = ['customer', 'partner'] as const;
export type ResetAccount = (typeof RESET_ACCOUNT_TYPES)[number];

const schema = new mongoose.Schema({
  accountType: { type: String, enum: RESET_ACCOUNT_TYPES, required: true },
  accountId: { type: mongoose.Schema.Types.ObjectId, required: true },
  tokenHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true },
  usedAt: { type: Date, default: null },
  revokedAt: { type: Date, default: null },
}, { timestamps: { createdAt: true, updatedAt: false } });

// Finding an account's open links, to revoke them when a new one is sent or the password changes.
schema.index({ accountType: 1, accountId: 1, usedAt: 1, revokedAt: 1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

export type PasswordResetDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export default mongoose.model('PasswordReset', schema);
