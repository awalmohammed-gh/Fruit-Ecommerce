/** Authorization for authenticated platform operators. Route guards never accept client-supplied roles or permissions. */
import type { RequestHandler } from 'express';
import type { PlatformPermission } from '../config/platformPermissions.js';
import { HttpError } from './errors.js';

export function requirePlatformPermission(...permissions: PlatformPermission[]): RequestHandler {
  return (req, _res, next) => {
    const admin = req.admin;
    if (!admin || (admin.platformRole !== 'super-admin' &&
      (admin.mustChangePassword || !permissions.some(permission => admin.permissions.includes(permission))))) {
      throw new HttpError(403, admin?.mustChangePassword ? 'Change your temporary password first' : 'This action is outside your platform permissions');
    }
    next();
  };
}

export const requireSuperAdmin: RequestHandler = (req, _res, next) => {
  if (req.admin?.platformRole !== 'super-admin') throw new HttpError(403, 'Only the platform super admin can manage administrators');
  next();
};

export const requirePlatformPasswordRotation: RequestHandler = (req, _res, next) => {
  if (!req.admin || req.admin.mustChangePassword) throw new HttpError(403, 'Change your temporary password first');
  next();
};
