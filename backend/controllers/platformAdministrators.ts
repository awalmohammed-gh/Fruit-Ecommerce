/** Super-admin provisioning, permission changes and targeted session revocation for managed platform operators. */
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import type { Request, Response } from 'express';
import { isPlatformPermission, platformPermissions } from '../config/platformPermissions.js';
import AdminSettings, { type AdminSettingsDocument } from '../models/AdminSettings.js';
import Session from '../models/Session.js';
import PushSubscription from '../models/PushSubscription.js';
import PlatformAccessEvent from '../models/PlatformAccessEvent.js';
import { isAdminEmail } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import { bodyObject, email, id, password, text } from '../middleware/validate.js';
import type { AppConfig } from '../types.js';

function permissions(value: unknown) {
  if (!Array.isArray(value) || value.length > platformPermissions.length || !value.every(isPlatformPermission))
    throw new HttpError(400, 'Choose valid platform permissions');
  return [...new Set(value)];
}

function operatorSummary(operator: AdminSettingsDocument) {
  return { _id: operator._id, email: operator.email, fullName: operator.fullName, isActive: operator.isActive,
    permissions: operator.managed!.permissions, mustChangePassword: operator.managed!.mustChangePassword, lastLoginAt: operator.lastLoginAt };
}

// State, session invalidation and the audit record must commit together.
async function changeOperator(
  req: Request, config: AppConfig,
  change: (account: AdminSettingsDocument) => 'changed' | 'credentials-reset' | 'sessions-revoked' | undefined,
) {
  const operatorId = id(req.params.operatorId, 'Administrator ID');
  return mongoose.connection.transaction(async session => {
    const account = await AdminSettings.findOne({ _id: operatorId, managed: { $type: 'object' } }).session(session).select('+passwordHash +twoStep');
    if (!account?.managed || isAdminEmail(config, account.email)) throw new HttpError(404, 'Administrator not found');
    const action = change(account);
    if (action) {
      account.managed.tokenVersion += 1;
      await account.save({ session });
      const theirs = { accountType: 'admin' as const, accountId: String(account._id) };
      await Session.deleteMany(theirs).session(session);
      // Signed out everywhere, given a new password (perhaps for a lost phone) or deactivated: their phone stops showing the
      // shop's notices too (middleware/auth.ts endAllAccess). They turn it on again after signing in.
      if (action !== 'changed' || !account.isActive) await PushSubscription.deleteMany(theirs).session(session);
      await PlatformAccessEvent.create([{ actorEmail: req.admin.email, operatorId: account._id, action }], { session });
    }
    return operatorSummary(account);
  });
}

export function platformAdministrators(config: AppConfig) {
  return {
    list: async (req: Request, res: Response) => {
      const before = req.query.before === undefined ? {} : { _id: { $lt: id(req.query.before, 'Administrator cursor') } };
      const rows = await AdminSettings.find({
        managed: { $type: 'object' }, ...(config.admin ? { email: { $ne: config.admin.email } } : {}), ...before,
      }).sort({ _id: -1 }).limit(51);
      const administrators = rows.slice(0, 50).map(operatorSummary);
      res.json({ administrators, nextCursor: rows.length > 50 ? administrators.at(-1)!._id : null });
    },
    activity: async (_req: Request, res: Response) => {
      const activity = await PlatformAccessEvent.find().sort({ _id: -1 }).limit(100).lean();
      res.json({ activity });
    },
    create: async (req: Request, res: Response) => {
      bodyObject(req.body);
      const address = email(req.body);
      if (isAdminEmail(config, address)) throw new HttpError(409, 'This address is reserved for the platform super admin');
      const grants = permissions(req.body.permissions);
      const fullName = text(req.body, 'fullName', { required: true, max: 100 });
      const passwordHash = await bcrypt.hash(password(req.body, 'temporaryPassword'), 12);
      const administrator = await mongoose.connection.transaction(async session => {
        const account = await new AdminSettings({ email: address, fullName, passwordHash, bootstrapVersion: 'managed',
          managed: { permissions: grants } }).save({ session });
        await PlatformAccessEvent.create([{ actorEmail: req.admin.email, operatorId: account._id, action: 'created' }], { session });
        return operatorSummary(account);
      });
      res.status(201).json({ administrator });
    },
    update: async (req: Request, res: Response) => {
      bodyObject(req.body);
      const { active, temporaryPassword, permissions: rawPermissions } = req.body;
      if (active !== undefined && typeof active !== 'boolean') throw new HttpError(400, 'Choose whether the administrator is active');
      const grants = rawPermissions === undefined ? undefined : permissions(rawPermissions);
      const passwordHash = temporaryPassword === undefined ? undefined : await bcrypt.hash(password(req.body, 'temporaryPassword'), 12);
      if (active === undefined && !grants && !passwordHash) throw new HttpError(400, 'Choose an administrator change');
      const administrator = await changeOperator(req, config, account => {
        if (active !== undefined) account.isActive = active;
        if (grants) account.managed!.permissions = grants;
        if (passwordHash) {
          account.passwordHash = passwordHash;
          account.managed!.mustChangePassword = true;
          account.set('twoStep', undefined); // also the way back in for somebody who lost their phone
          return 'credentials-reset';
        }
        return account.isModified() ? 'changed' : undefined;
      });
      res.json({ administrator });
    },
    revoke: async (req: Request, res: Response) => {
      await changeOperator(req, config, () => 'sessions-revoked');
      res.json({ message: 'Administrator sessions revoked' });
    },
  };
}
