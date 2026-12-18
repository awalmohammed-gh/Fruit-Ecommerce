/**
 * Authorizes a signed-in marketplace user for the selected vendor. Vendor URLs carry a
 * selector, and the registry and membership records supply authority for the request.
 */
import type { Request, RequestHandler } from "express";
import type { Types } from "mongoose";
import Vendor, { availableVendorStatus, vendorSlug } from "../models/Vendor.js";
import VendorMembership, { defaultPermissionsByRole, isVendorRole, permissionsByRole, type VendorPermission } from "../models/VendorMembership.js";
import { HttpError } from "./errors.js";
import { vendorData } from "../config/vendorOwnership.js";

export interface VendorAccess {
  readonly id: Types.ObjectId;
  readonly lowStockThreshold: number;
  readonly permissions: readonly VendorPermission[];
  readonly data: ReturnType<typeof vendorData>;
}

declare global {
  namespace Express {
    interface Request {
      vendorAccess?: VendorAccess;
    }
  }
}

/** Computes action grants from an authenticated membership, including Phase 2 legacy roles. */
export function membershipPermissions(membership: { role?: string | null; permissions?: readonly string[] | null }): readonly VendorPermission[] {
  const role = membership.role ?? 'manager';
  if (!isVendorRole(role)) return [];
  const allowed: readonly VendorPermission[] = permissionsByRole[role];
  const restrictions = membership.permissions;
  return restrictions === undefined ? defaultPermissionsByRole[role] : allowed.filter(permission => Array.isArray(restrictions) && restrictions.includes(permission));
}

/**
 * Resolves the URL selector and checks the current membership, vendor lifecycle and route permission
 * before attaching private data scope. Only the dedicated history route accepts suspended vendors.
 * @param permission the action the route needs. null admits any active member: use it only for routes
 *   such as the dashboard overview that check req.vendorAccess.permissions per section themselves.
 */
export function vendorAuth(permission: VendorPermission | null, mode: 'workspace' | 'history' | 'selling' = 'workspace'): RequestHandler {
  return async (req, _res, next) => {
    if (!req.user) throw new HttpError(401, 'Sign in to access a vendor');
    const slug = req.params.vendorSlug;
    if (typeof slug !== "string" || slug.length > 60 || !vendorSlug.test(slug))
      throw new HttpError(404, "Vendor not found");
    const vendor = await Vendor.findOne({ slug })
      .select("_id status lowStockThreshold")
      .lean();
    if (!vendor) throw new HttpError(404, "Vendor not found");
    const data = vendorData(vendor._id);
    const membership = await VendorMembership.findOne(data.where({
      userId: req.user._id, active: true,
      // Grants created in Phase 2 had no status or role and map to the manager role.
      status: { $in: ['active', null] },
    })).select('role permissions').lean();
    if (!membership) throw new HttpError(404, "Vendor not found");
    if (vendor.status !== 'approved' && !(mode === 'history' && vendor.status === 'suspended'))
      throw new HttpError(404, 'Vendor not found');
    // Check eligibility before dispatch. Listing writes repeat the guard atomically within their transaction.
    if (mode === 'selling' && !(await Vendor.exists({ _id: vendor._id, ...availableVendorStatus })))
      throw new HttpError(409, 'Complete your seller profile and make sure your business is active before editing listings');
    const permissions = membershipPermissions(membership);
    if (permission !== null && !permissions.includes(permission)) throw new HttpError(403, 'This action is outside your vendor permissions');
    req.vendorAccess = Object.freeze({
      id: vendor._id,
      data,
      lowStockThreshold: vendor.lowStockThreshold,
      permissions: Object.freeze(permissions),
    });
    next();
  };
}

/** Private handlers fail closed if a route was wired without the vendor guard. */
export function authorizedVendor(req: Request): VendorAccess {
  if (!req.vendorAccess) throw new HttpError(403, "Vendor access is required");
  return req.vendorAccess;
}
