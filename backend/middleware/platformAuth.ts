/** Authorization for authenticated platform operators. Route guards never accept client-supplied roles or permissions. */
import type { RequestHandler } from 'express';
import type { PlatformPermission } from '../config/platformPermissions.js';
import type { AdminProfile } from './auth.js';
import { HttpError } from './errors.js';

/**
 * What the administrator must do before any work opens: change a temporary password, then turn on the second sign-in step
 * (security audit GF-02; middleware/auth.ts adminProfile). Until then only their own account pages answer: /account,
 * /preferences, their dashboard (empty for them) and signing out. `code` lets the dashboard send them to the right page.
 */
export function adminLock(admin: AdminProfile) {
  if (admin.mustChangePassword) return new HttpError(403, 'Change your temporary password first', { code: 'password-change-needed' });
  if (admin.mustTurnOnSecondStep) return new HttpError(403, 'Turn on the second sign-in step first, under Settings, Security', { code: 'two-step-needed' });
  return null;
}
const unlocked = (admin: AdminProfile | undefined): AdminProfile => {
  if (!admin) throw new HttpError(403, 'This action is outside your platform permissions');
  const locked = adminLock(admin);
  if (locked) throw locked;
  return admin;
};

export function requirePlatformPermission(...permissions: PlatformPermission[]): RequestHandler {
  return (req, _res, next) => {
    const admin = unlocked(req.admin);
    if (admin.platformRole !== 'super-admin' && !permissions.some(permission => admin.permissions.includes(permission))) {
      throw new HttpError(403, 'This action is outside your platform permissions');
    }
    next();
  };
}

const superAdminOnly = (what: string): RequestHandler => (req, _res, next) => {
  if (unlocked(req.admin).platformRole !== 'super-admin') throw new HttpError(403, `Only the platform super admin can ${what}`);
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

/** Any signed-in administrator who has done what adminLock asks (the admin's bell uses it). */
export const requirePlatformPasswordRotation: RequestHandler = (req, _res, next) => {
  unlocked(req.admin);
  next();
};
