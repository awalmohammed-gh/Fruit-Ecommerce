/**
 * Asks a seller for their password again before something that touches their money. Module: authentication.
 * Used by controllers/sellerEarningsController.ts (changing where the money goes, and asking for it).
 * Being signed in is not enough: somebody could pick up an unlocked phone. Five wrong passwords pause both for
 * 15 minutes, counted together, so guessing can't be spread over the two forms.
 */
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import User from '../models/User.js';
import { HttpError } from './errors.js';
import { failureLock } from './rateLimit.js';

const wrongPasswords = failureLock('seller-money-password', 5, (minutes) => `Too many wrong passwords. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`);

/** Checks `password` in the body against the signed-in person's own. Errors: 400 when wrong, 429 while paused. */
export async function requireOwnPassword(req: Request, res: Response) {
  const id = String(req.user._id), { password } = req.body as { password?: unknown };
  await wrongPasswords.check(res, id);
  const user = await User.findById(id).select('+password').lean();
  if (!user || typeof password !== 'string' || !(await bcrypt.compare(password, user.password))) {
    await wrongPasswords.fail(id);
    throw new HttpError(400, "That password isn't right. Enter the password you sign in with.");
  }
  await wrongPasswords.clear(id);
}
