/**
 * Money changes need the administrator's password again. Module: authentication.
 * requireRecentPassword is the lock on those routes (routes/adminRoutes.ts); confirmPassword opens it.
 *
 * Why: an administrator stays signed in all day, so somebody who finds the computer unlocked could pay money out or
 * change where it goes. With this they also need the password, unless it was typed within the last ten minutes.
 * The time is kept in this browser's own Session record, so typing the password on one computer opens nothing on another.
 * Signing in counts, as the password was typed then. The website asks for it when a request answers `password-needed`
 * (frontend/src/components/admin/PasswordPrompt.tsx), so no page has to know which actions are locked.
 */
import type { Request, RequestHandler, Response } from 'express';
import Session from '../models/Session.js';
import type { AppConfig } from '../types.js';
import { authenticateAdmin } from './auth.js';
import { HttpError } from './errors.js';
import { signInLock } from './rateLimit.js';
import * as validate from './validate.js';

export const RECENT_MS = 10 * 60_000;

/** Goes after the permission check, so somebody who may not do this anyway isn't asked for a password first. */
export const requireRecentPassword: RequestHandler = (req, _res, next) => {
  const typedAt = req.adminSession.passwordAt?.getTime() ?? 0;
  // 428: something else has to happen before this request. Not 403, which the security log records as a refusal.
  if (Date.now() - typedAt > RECENT_MS) throw new HttpError(428, 'Nothing was changed. Enter your password to do this.', { code: 'password-needed' });
  next();
};

/** Checks the signed-in administrator's own password (`password` in the body). Five wrong ones pause it for 15 minutes. */
export function passwordProof(config: AppConfig) {
  // The same count as the change-password form, so guessing can't be spread over both.
  const attempts = signInLock('admin-password', config.loginLockout);
  return async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const password = validate.password(req.body, 'password', false), { email, platformRole } = req.admin;
    await attempts.check(res, email);
    if ((await authenticateAdmin(config, email, password))?.kind !== platformRole) {
      await attempts.fail(email);
      throw new HttpError(400, 'Your password is incorrect');
    }
    await attempts.clear(email);
  };
}

/** POST /api/admin/account/confirm-password: opens the lock for this sign-in for ten minutes. */
export function confirmPassword(config: AppConfig): RequestHandler {
  const provePassword = passwordProof(config);
  return async (req, res) => {
    await provePassword(req, res);
    await Session.updateOne({ _id: req.adminSession._id }, { passwordAt: new Date() });
    res.json({ confirmed: true });
  };
}
