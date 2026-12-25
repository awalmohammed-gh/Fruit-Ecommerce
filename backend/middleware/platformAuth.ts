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

const superAdminOnly = (what: string): RequestHandler => (req, _res, next) => {
  if (req.admin?.platformRole !== 'super-admin') throw new HttpError(403, `Only the platform super admin can ${what}`);
  next();
};
export const requireSuperAdmin: RequestHandler = superAdminOnly('manage administrators');
/** Percentages, tax, the rider's part and opening payments to sellers. No permission can be given for these. */
export const requireFinanceOwner: RequestHandler = superAdminOnly('change the finance rules');

/** Adverts from outside brands: what goes on the store is the owner's decision. No permission can be given for it. */
export const requireAdvertApproval: RequestHandler = superAdminOnly('approve adverts, send them back or set their prices');

/** The boost flyer on sellers' dashboards, and its picture. No permission can be given for it. */
export const requireFlyerOwner: RequestHandler = superAdminOnly("change the flyer on sellers' dashboards");

/** GreenFarm's mobile money number and the riders' cash limit. Customers send money to this number, so no permission can be given for it. */
export const requirePaymentOwner: RequestHandler = superAdminOnly("change GreenFarm's mobile money number and the cash limit");

/**
 * The delivery fee every customer pays: on or off, how it is worked out, the standard fee, the distance prices and free
 * delivery. No permission can be given for it; the price of one route stays with Delivery staff (delivery:write).
 */
export const requireDeliveryFeeOwner: RequestHandler = superAdminOnly('change the main delivery fee');

export const requirePlatformPasswordRotation: RequestHandler = (req, _res, next) => {
  if (!req.admin || req.admin.mustChangePassword) throw new HttpError(403, 'Change your temporary password first');
  next();
};
