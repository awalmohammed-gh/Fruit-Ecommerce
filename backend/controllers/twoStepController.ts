/**
 * An administrator's own second sign-in step (services/twoStep.ts): see whether it is on, turn it on, turn it off.
 * Module: authentication. Routes: /api/admin/account/two-step (routes/adminRoutes.ts). Always for the signed-in
 * administrator only; nobody can read or change another's here.
 * Turning it on needs the password, then a first code. Turning it off needs the password and a code, so somebody at an
 * unlocked computer can do neither.
 */
import type { Request, Response } from 'express';
import { endAllSessions, managedAdmin, startAdminSession, twoStepRequired } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import { signInLock } from '../middleware/rateLimit.js';
import { passwordProof } from '../middleware/recentPassword.js';
import * as validate from '../middleware/validate.js';
import { notifyAdmin } from '../services/notifications.js';
import { beginTwoStep, disableTwoStep, enableTwoStep, twoStepStatus, useCode } from '../services/twoStep.js';
import type { AppConfig } from '../types.js';

export const WRONG_CODE = "That code isn't right, or it was already used. Enter the newest code in your app.";
/** A record in the bell, so a change nobody expected is noticed. The change itself has succeeded. */
const tell = (title: string, message: string) => notifyAdmin('systemAlerts', { title, message }).catch(() => console.error('Unable to record the two-step alert'));

export function twoStepController(config: AppConfig) {
  // The password shares its count with the change-password form; codes have their own, so neither can reset the other.
  const provePassword = passwordProof(config), codes = signInLock('admin-code', config.loginLockout);
  const required = (req: Request) => twoStepRequired(config, req.admin.platformRole, req.admin.permissions);
  return {
    // `required`: this account may only work with the step on (middleware/auth.ts twoStepRequired), so turning it off locks the dashboard.
    status: async (req: Request, res: Response) => { res.json({ ...await twoStepStatus(config, req.admin.email), required: required(req) }); },
    begin: async (req: Request, res: Response) => {
      if (req.admin.mustChangePassword) throw new HttpError(403, 'Change your temporary password first');
      if ((await twoStepStatus(config, req.admin.email)).on) throw new HttpError(409, 'The second step is already on. Turn it off first to use another phone.');
      await provePassword(req, res);
      res.json(await beginTwoStep(config, req.admin.email));
    },
    enable: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const { email, _id, platformRole, fullName } = req.admin;
      const backupCodes = await enableTwoStep(config, email, validate.text(req.body, 'code', { max: 20 }).replace(/\s/g, ''));
      if (!backupCodes) throw new HttpError(400, "That code isn't right. Enter the newest code in your app, and check that your phone's time is set automatically.");
      // Sign-ins made with a password alone end here, on every other browser.
      await endAllSessions('admin', _id);
      await startAdminSession(res, config, platformRole === 'platform-admin' ? await managedAdmin(_id) ?? undefined : undefined);
      await tell('Second sign-in step turned on', `${fullName} now needs a code from their phone to sign in.`);
      // The profile too, so a dashboard that was waiting for the step opens without signing in again.
      res.json({ backupCodes, admin: { ...req.admin, mustTurnOnSecondStep: false } });
    },
    disable: async (req: Request, res: Response) => {
      const { email, fullName } = req.admin;
      await provePassword(req, res);
      await codes.check(res, email);
      if (!await useCode(config, email, validate.text(req.body, 'code', { max: 20 }))) {
        await codes.fail(email);
        throw new HttpError(400, WRONG_CODE);
      }
      await codes.clear(email);
      await disableTwoStep(email);
      await tell('Second sign-in step turned off', `${fullName} can now sign in with a password only. If this wasn't them, change the password now.`);
      // Allowed even where the step is required, to move to another phone: the dashboard then waits until it is on again.
      res.json({ on: false, backupCodesLeft: 0, required: required(req), admin: { ...req.admin, mustTurnOnSecondStep: required(req) } });
    },
  };
}
