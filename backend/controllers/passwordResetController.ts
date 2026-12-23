import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import type { ResetAccount } from '../models/PasswordReset.js';
import * as validate from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import { allowance, signInGuard } from '../middleware/rateLimit.js';
import { endAllSessions, endSession, isAdminEmail } from '../middleware/auth.js';
import { sendEmail } from '../services/email.js';
import { passwordResetEmail } from '../services/emailTemplates.js';
import { inBackground } from '../services/background.js';
import {
  RESET_MINUTES, checkResetToken, claimResetToken, createResetToken, releaseResetToken, resetPageUrl, resetProblem, resettableAccount, revokeResetTokens,
} from '../services/passwordReset.js';
import type { AppConfig } from '../types.js';

// The same answer for every address, registered or not, so the form can't be used to find out who has an account.
export const RESET_REQUESTED = 'If an account exists with this email address, you will receive password reset instructions.';
const UNAVAILABLE = "Password reset by email isn't available right now. Please contact GreenFarm support for help signing in.";
const addressKey = (email: string) => createHash('sha256').update(email).digest('hex');

/**
 * Password reset by email, for customers (under /api/auth) and delivery partners (under /api/delivery):
 *   POST …/forgot-password          { email }            sends a reset link (always the same answer)
 *   POST …/reset-password/validate  { token }            whether a link can still be used
 *   POST …/reset-password           { token, password }  sets the new password, once per link
 *
 * `account` is the one kind these three endpoints work for. Somebody who shops and delivers with the same email has two
 * accounts, and each form reaches only its own. The admin email is treated like an unknown address among customers
 * (the admin is recovered by rotating ADMIN_PSD).
 */
export function passwordResetController(config: AppConfig, account: ResetAccount) {
  const emailsPerAddress = allowance('password-reset-email', config.requestLimits.passwordResetEmail);
  // The sign-in lockout (authController's): a successful reset lifts it, so they can sign in at once.
  const signInAttempts = signInGuard('sign-in', config.loginLockout, config.accountLockout);
  const production = config.secureCookies;

  // Everything after the answer: looking the address up, creating the link and sending the email. Doing it in the
  // background means the answer takes the same time whether or not the address has an account.
  async function sendResetLink(email: string) {
    if (!config.email) return;
    if (!(await emailsPerAddress(addressKey(account === 'customer' ? email : `${account}:${email}`)))) return;
    if (account === 'customer' && isAdminEmail(config, email)) return;
    const owner = await resettableAccount(account, email);
    if (!owner) return;
    const page = resetPageUrl(config.siteUrl, production, account);
    if (!page) { console.error('Password reset email not sent: PUBLIC_SITE_URL must be an https:// address'); return; }
    const token = await createResetToken(account, owner._id);
    await sendEmail(config.email, passwordResetEmail({
      to: email, account, name: owner.fullName.trim().split(/\s+/)[0] ?? '', link: `${page}#token=${token}`, minutes: RESET_MINUTES,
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
      const { record } = await checkResetToken(account, req.body.token);
      res.json({ valid: true, expiresAt: record.expiresAt.toISOString() });
    },

    resetPassword: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      // The password rules are checked before the link is touched, so a rejected password never uses it up.
      const password = validate.password(req.body, 'password');
      const { record, owner } = await checkResetToken(account, req.body.token);
      if (await bcrypt.compare(password, owner.password ?? '')) throw new HttpError(400, 'Choose a different password from your current one');
      if (!(await claimResetToken(record._id))) {
        // Another request used (or replaced) the link in the meantime; checkResetToken now names why.
        await checkResetToken(account, req.body.token);
        throw resetProblem('used');
      }
      try {
        owner.password = password;
        // A new token version ends every sign-in this account has, on every device, at once.
        owner.tokenVersion += 1;
        await owner.save();
      } catch (error) {
        await releaseResetToken(record._id);
        throw error;
      }
      await Promise.all([
        endAllSessions(account, owner._id),
        revokeResetTokens(account, owner._id),
        signInAttempts.clearEverywhere(`${account}:${owner.email}`),
      ]);
      // This browser too: they sign in again with the new password.
      await endSession(req, res, config, account);
      res.json({ message: 'Your password has been reset. Please sign in with your new password.' });
    },
  };
}
