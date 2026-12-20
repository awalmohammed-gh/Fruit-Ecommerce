/**
 * Seller team helpers (Phase 9): the staff roles an owner can give, what each role may do, and a plain-language
 * summary of a member's access for the Settings page.
 *
 * Module: pages/seller. Pure data and functions with type-only imports, so tests/seller-navigation.test.ts can run
 * them under Node. Used by: SellerSettings (team section).
 *
 * The role lists mirror permissionsByRole in backend/models/VendorMembership.ts. Inviting or changing a role sends
 * the role's full list, so a manager can see analytics and update orders, and fulfilment staff can update orders, as
 * the role descriptions say. Older grants without a list keep the narrower server defaults (OLDER_GRANT_DEFAULTS).
 *
 * Security: display only. The server validates every role and permission (a list can only narrow a role) and only
 * members with members:invite reach the team endpoints.
 */
import type { SellerMember, SellerStaffRole } from "../../../frontApisRoute/vendors";

export interface StaffRoleInfo { label: string; description: string; permissions: string[] }

export const STAFF_ROLES: Record<SellerStaffRole, StaffRoleInfo> = {
  manager: {
    label: "Manager",
    description: "Runs the business day to day: products, orders, sales figures, the business profile and settings. Can't manage the team.",
    permissions: ["catalog:read", "catalog:write", "orders:read", "orders:write", "analytics:read", "settings:read", "settings:write", "activity:read"],
  },
  catalog: {
    label: "Catalogue",
    description: "Adds and edits products, stock and discounts. Can't see orders or sales.",
    permissions: ["catalog:read", "catalog:write"],
  },
  fulfilment: {
    label: "Fulfilment",
    description: "Sees orders and confirms, packs or cancels them. Can't change products.",
    permissions: ["orders:read", "orders:write"],
  },
};

/** What a membership without its own list may do (older grants), mirroring defaultPermissionsByRole on the server. */
export const OLDER_GRANT_DEFAULTS: Record<SellerStaffRole, string[]> = {
  manager: ["catalog:read", "catalog:write", "orders:read", "settings:read", "settings:write", "activity:read"],
  catalog: STAFF_ROLES.catalog.permissions,
  fulfilment: ["orders:read"],
};

export const roleLabel = (role: SellerMember["role"]) => (role === "owner" ? "Owner" : STAFF_ROLES[role]?.label ?? role);

/**
 * A short, plain list of what a member can do, e.g. ["Products", "Orders (view)"].
 * @param member the role and its explicit permissions, if any (unset means the role's older defaults)
 */
export function accessSummary(member: Pick<SellerMember, "role" | "permissions">) {
  if (member.role === "owner") return ["Everything, including the team"];
  const granted = new Set(member.permissions ?? OLDER_GRANT_DEFAULTS[member.role] ?? []);
  const parts: string[] = [];
  if (granted.has("catalog:write")) parts.push("Products"); else if (granted.has("catalog:read")) parts.push("Products (view)");
  if (granted.has("orders:write")) parts.push("Orders"); else if (granted.has("orders:read")) parts.push("Orders (view)");
  if (granted.has("analytics:read")) parts.push("Sales");
  if (granted.has("earnings:read")) parts.push("Earnings (view)");
  if (granted.has("settings:write")) parts.push("Profile & settings"); else if (granted.has("settings:read")) parts.push("Settings (view)");
  return parts;
}
