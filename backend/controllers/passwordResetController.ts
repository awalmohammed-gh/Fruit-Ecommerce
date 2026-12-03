import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import User from '../models/User.js';
import * as validate from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import { allowance, signInGuard } from '../middleware/rateLimit.js';
import { endAllSessions, endSession, isAdminEmail } from '../middleware/auth.js';
import { sendEmail } from '../services/email.js';
import { passwordResetEmail } from '../services/emailTemplates.js';
import { inBackground } from '../services/background.js';
import {
  RESET_MINUTES, checkResetToken, claimResetToken, createResetToken, releaseResetToken, resetPageUrl, resetProblem, revokeResetTokens,
} from '../services/passwordReset.js';
import type { AppConfig } from '../types.js';

// The same answer for every address, registered or not, so the form can't be used to find out who has an account.
export const RESET_REQUESTED = 'If an account exists with this email address, you will receive password reset instructions.';
const UNAVAILABLE = "Password reset by email isn't available right now. Please contact GreenFarm support for help signing in.";
const addressKey = (email: string) => createHash('sha256').update(email).digest('hex');

/**
 * Customer password reset:
 *   POST /api/auth/forgot-password          { email }            sends a reset link (always the same answer)
 *   POST /api/auth/reset-password/validate  { token }            whether a link can still be used
 *   POST /api/auth/reset-password           { token, password }  sets the new password, once per link
 *
 * Only customer accounts (User) can be reset here. The admin email is treated like an unknown address (the
 * admin is recovered by rotating ADMIN_PSD), and delivery partner accounts are separate records that a
 * customer link can never reach.
 */
export function passwordResetController(config: AppConfig) {
  const emailsPerAddress = allowance('password-reset-email', config.requestLimits.passwordResetEmail);
  // The sign-in lockout (authController's): a successful reset lifts it, so the customer can sign in at once.
  const signInAttempts = signInGuard('sign-in', config.loginLockout, config.accountLockout);
  const production = config.secureCookies;

  // Everything after the answer: looking the address up, creating the link and sending the email. Doing it in the
  // background means the answer takes the same time whether or not the address has an account.
  async function sendResetLink(email: string) {
    if (!config.email) return;
    if (!(await emailsPerAddress(addressKey(email)))) return;
    if (isAdminEmail(config, email)) return;
    const user = await User.findOne({ email }).select('fullName isActive');
    if (!user || !user.isActive) return;
    const page = resetPageUrl(config.siteUrl, production);
    if (!page) { console.error('Password reset email not sent: PUBLIC_SITE_URL must be an https:// address'); return; }
    const token = await createResetToken(user._id);
    await sendEmail(config.email, passwordResetEmail({
      to: email, name: user.fullName.trim().split(/\s+/)[0] ?? '', link: `${page}#token=${token}`, minutes: RESET_MINUTES,
    }));
  }

  return {
    requestReset: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const email = validate.email(req.body);
      // Not configured at all: say so rather than claim an email is on its way. This is the same for every
      // address, so it reveals nothing about any account.
      if (!config.email) throw new HttpError(503, UNAVAILABLE);
      inBackground('Password reset email', () => sendResetLink(email));
      res.json({ message: RESET_REQUESTED });
    },

    validateToken: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const { record } = await checkResetToken(req.body.token);
      res.json({ valid: true, expiresAt: record.expiresAt.toISOString() });
    },

    resetPassword: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      // The password rules are checked before the link is touched, so a rejected password never uses it up.
      const password = validate.password(req.body, 'password');
      const { record, user } = await checkResetToken(req.body.token);
      if (await bcrypt.compare(password, user.password)) throw new HttpError(400, 'Choose a different password from your current one');
      if (!(await claimResetToken(record._id))) {
        // Another request used (or replaced) the link in the meantime; checkResetToken now names why.
        await checkResetToken(req.body.token);
        throw resetProblem('used');
      }
      try {
        user.password = password;
        // A new token version ends every sign-in this account has, on every device, at once.
        user.tokenVersion += 1;
        await user.save();
      } catch (error) {
        await releaseResetToken(record._id);
        throw error;
      }
      await Promise.all([
        endAllSessions('customer', user._id),
        revokeResetTokens(user._id),
        signInAttempts.clearEverywhere(`customer:${user.email}`),
      ]);
      // This browser too: the customer signs in again with the new password.
      await endSession(req, res, config, 'customer');
      res.json({ message: 'Your password has been reset. Please sign in with your new password.' });
    },
  };
}
