import { createHash, randomBytes } from 'node:crypto';
import type { Types } from 'mongoose';
import PasswordReset from '../models/PasswordReset.js';
import User from '../models/User.js';
import { HttpError } from '../middleware/errors.js';

/**
 * Customer password reset links.
 *
 * A link carries 32 random bytes (crypto.randomBytes, base64url). Only the token's SHA-256 hash is stored, so the
 * database can't be used to reset anyone's password. The token travels in the link's #fragment, which browsers
 * never send to a server: it stays out of request logs, analytics and Referer headers.
 */
export const RESET_MINUTES = 15;
const TOKEN_BYTES = 32;
// base64url of 32 bytes: exactly 43 characters. Anything else is rejected before touching the database.
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Why a link can't be used: unknown, past its 15 minutes, already used, or superseded by a newer link. */
export type ResetProblem = 'invalid' | 'expired' | 'used' | 'replaced';
const PROBLEMS: Record<ResetProblem, string> = {
  invalid: 'This password reset link is not valid. Please request a new one.',
  expired: 'This password reset link has expired. Please request a new one.',
  used: 'This password reset link has already been used. Please request a new one if you still need to reset your password.',
  replaced: 'A newer password reset link has been sent, so this one no longer works. Please use the latest email, or request a new link.',
};
export const resetProblem = (reason: ResetProblem) => new HttpError(400, PROBLEMS[reason], { reason });

/**
 * The address reset links point at: the storefront's configured public address (PUBLIC_SITE_URL, or the first
 * CLIENT_ORIGIN), never the request's Host header, so a forged Host can't send links to another site. HTTPS is
 * required in production. Null when the address isn't usable; the caller then sends no email.
 */
export function resetPageUrl(siteUrl: string, production: boolean) {
  let url: URL;
  try { url = new URL(siteUrl); } catch { return null; }
  if (url.protocol !== 'https:' && (production || url.protocol !== 'http:')) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}/reset-password`;
}

/**
 * A new single-use link for a customer. Every older open link for the account stops working: those created
 * before this one are revoked after it is stored, so two requests at the same moment still leave exactly one
 * working link (the newer one).
 */
export async function createResetToken(accountId: Types.ObjectId) {
  const token = randomBytes(TOKEN_BYTES).toString('base64url');
  const now = new Date();
  const record = await PasswordReset.create({
    accountType: 'customer', accountId, tokenHash: hashToken(token), expiresAt: new Date(now.getTime() + RESET_MINUTES * 60_000),
  });
  await PasswordReset.updateMany(
    { accountType: 'customer', accountId, usedAt: null, revokedAt: null, _id: { $lt: record._id } },
    { $set: { revokedAt: now } },
  );
  return token;
}

/** The open link behind `token` and its customer; a 400 naming the problem otherwise. Changes nothing. */
export async function checkResetToken(token: unknown) {
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) throw resetProblem('invalid');
  const record = await PasswordReset.findOne({ tokenHash: hashToken(token), accountType: 'customer' });
  if (!record) throw resetProblem('invalid');
  if (record.usedAt) throw resetProblem('used');
  if (record.revokedAt) throw resetProblem('replaced');
  // Checked here even though MongoDB also deletes old records: its cleanup runs about once a minute, and keeps
  // records for a day after they expire.
  if (record.expiresAt.getTime() <= Date.now()) throw resetProblem('expired');
  const user = await User.findById(record.accountId).select('+password +tokenVersion');
  if (!user || !user.isActive) throw resetProblem('invalid');
  return { record, user };
}

/**
 * Marks the link used, atomically: of several requests with the same link at the same moment, exactly one
 * gets true. The query repeats every condition, so a link that expired or was replaced in the meantime fails too.
 */
export async function claimResetToken(recordId: Types.ObjectId) {
  const claimed = await PasswordReset.updateOne(
    { _id: recordId, usedAt: null, revokedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { usedAt: new Date() } },
  );
  return claimed.modifiedCount === 1;
}
/** Gives a claimed link back when the password couldn't be saved, so the customer can try again with it. */
export const releaseResetToken = (recordId: Types.ObjectId) => PasswordReset.updateOne({ _id: recordId, revokedAt: null }, { $set: { usedAt: null } });

/** Every open link for a customer stops working, e.g. once the password has changed. */
export const revokeResetTokens = (accountId: Types.ObjectId) =>
  PasswordReset.updateMany({ accountType: 'customer', accountId, usedAt: null, revokedAt: null }, { $set: { revokedAt: new Date() } });
