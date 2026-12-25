/** Updates the authenticated operator's preferences and rotates credentials for that identity only. */
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import AdminSettings, { ADMIN_ALERT_KEYS, MAX_LOW_STOCK, type AdminSettingsDocument } from '../models/AdminSettings.js';
import { type AdminProfile, adminProfile, adminVersion, authenticateAdmin, endAllSessions, managedAdmin, startAdminSession, storedAdmin } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import * as validate from '../middleware/validate.js';
import { signInLock } from '../middleware/rateLimit.js';
import { notifyAdmin } from '../services/notifications.js';
import { twoStepStatus } from '../services/twoStep.js';
import type { AppConfig } from '../types.js';
import { fieldName } from '../middleware/fieldName.js';

const OPTIONS = {
  appearance: ['light', 'dark', 'system'], sidebar: ['expanded', 'collapsed'], tableDensity: ['comfortable', 'compact'],
  pageSize: [10, 20, 50, 100], dateFormat: ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'],
  timeFormat: ['12-hour', '24-hour'], currencyDisplay: ['symbol', 'code'],
} as const;

function onlyFields(body: unknown, allowed: readonly string[]) {
  validate.bodyObject(body);
  if (Object.keys(body).some((key) => !allowed.includes(key))) throw new HttpError(400, 'This form contains a field you cannot change');
}

export function adminSettingsController(config: AppConfig) {
  const attempts = signInLock('admin-password', config.loginLockout);
  // Neither form changes the second step; its state is read again so the profile stays exact.
  const profileOf = async (account: AdminSettingsDocument, role: AdminProfile['platformRole']) =>
    adminProfile(config, account, role, (await twoStepStatus(config, account.email)).on);
  return {
    profile: async (req: Request, res: Response) => {
      onlyFields(req.body, ['fullName', 'phone', 'avatar']);
      const fields = validate.profile(req.body, true, { linkedAvatar: true });
      if (!Object.keys(fields).length) throw new HttpError(400, 'There are no changes to save');
      const account = await AdminSettings.findOneAndUpdate({ email: req.admin.email }, { $set: fields }, { returnDocument: "after", runValidators: true });
      if (!account) throw new HttpError(404, 'Admin account not found');
      res.json({ message: 'Account updated successfully', admin: await profileOf(account, req.admin.platformRole) });
    },
    password: async (req: Request, res: Response) => {
      onlyFields(req.body, ['currentPassword', 'newPassword', 'confirmPassword']);
      const current = validate.password(req.body, 'currentPassword', false);
      const next = validate.password(req.body, 'newPassword');
      if (next !== req.body.confirmPassword) throw new HttpError(400, 'New passwords do not match');
      const key = req.admin.email;
      await attempts.check(res, key);
      const delegated = req.admin.platformRole === 'platform-admin';
      const account = delegated ? await managedAdmin(req.admin._id) : await storedAdmin(config);
      if (!account) throw new HttpError(404, 'Admin account not found');
      const identity = await authenticateAdmin(config, key, current);
      if (!identity || identity.kind !== req.admin.platformRole) {
        await attempts.fail(key);
        throw new HttpError(400, 'Current password is incorrect');
      }
      await attempts.clear(key);
      if (current === next) throw new HttpError(400, 'Choose a different new password');
      account.passwordHash = await bcrypt.hash(next, 12);
      if (delegated) {
        account.managed!.tokenVersion += 1;
        account.managed!.mustChangePassword = false;
      } else account.bootstrapVersion = adminVersion(config);
      await account.save();
      await endAllSessions('admin', req.admin._id);
      await startAdminSession(res, config, delegated ? account : undefined);
      // A record in the bell, so a change nobody expected is noticed. The password change itself has succeeded.
      await notifyAdmin('systemAlerts', { title: 'Admin password changed', message: 'A platform administrator changed their password and signed out their other sessions.' })
        .catch(() => console.error('Unable to record the admin password alert'));
      res.json({ message: 'Password changed. Other admin sessions have been signed out.', admin: await profileOf(account, req.admin.platformRole) });
    },
    preferences: async (req: Request, res: Response) => {
      const account = await AdminSettings.findOne({ email: req.admin.email });
      if (!account) throw new HttpError(404, 'Admin account not found');
      res.json({ preferences: account.preferences });
    },
    savePreferences: async (req: Request, res: Response) => {
      onlyFields(req.body, [...Object.keys(OPTIONS), 'lowStockThreshold', 'notifications']);
      const values: Record<string, unknown> = {};
      for (const [key, choices] of Object.entries(OPTIONS)) {
        if (req.body[key] === undefined) continue;
        if (!(choices as readonly unknown[]).includes(req.body[key])) throw new HttpError(400, `Choose a valid option for ${fieldName(key).toLowerCase()}`);
        values[`preferences.${key}`] = req.body[key];
      }
      const threshold = req.body.lowStockThreshold;
      if (threshold !== undefined) {
        if (!Number.isInteger(threshold) || threshold < 1 || threshold > MAX_LOW_STOCK) throw new HttpError(400, `Low-stock limit must be a whole number from 1 to ${MAX_LOW_STOCK}`);
        values['preferences.lowStockThreshold'] = threshold;
      }
      const alerts: unknown = req.body.notifications;
      if (alerts !== undefined) {
        if (!alerts || typeof alerts !== 'object' || Array.isArray(alerts)) throw new HttpError(400, 'Choose which notifications you want to receive');
        for (const [key, value] of Object.entries(alerts)) {
          if (!(ADMIN_ALERT_KEYS as readonly string[]).includes(key) || typeof value !== 'boolean') throw new HttpError(400, 'Choose which notifications you want to receive');
          values[`preferences.notifications.${key}`] = value;
        }
      }
      if (!Object.keys(values).length) throw new HttpError(400, 'There are no changes to save');
      const account = await AdminSettings.findOneAndUpdate({ email: req.admin.email }, { $set: values }, { returnDocument: "after", runValidators: true });
      if (!account) throw new HttpError(404, 'Admin account not found');
      res.json({ message: 'Preferences saved successfully', preferences: account.preferences });
    },
  };
}
