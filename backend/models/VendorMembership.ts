/**
 * A grant to manage one vendor using an existing marketplace User identity. Membership is
 * checked on each private request so revocation or vendor suspension takes effect on the next request.
 */
import mongoose from 'mongoose';

export const vendorPermissions = ['catalog:read', 'catalog:write', 'orders:read', 'orders:write', 'analytics:read', 'settings:read', 'settings:write', 'activity:read', 'members:invite', 'earnings:read', 'payouts:write'] as const;
export type VendorPermission = typeof vendorPermissions[number];
export const permissionsByRole = {
  owner: vendorPermissions,
  // Only the owner decides where the money goes (payouts:write); a manager can be allowed to see what was earned.
  manager: ['catalog:read', 'catalog:write', 'orders:read', 'orders:write', 'analytics:read', 'settings:read', 'settings:write', 'activity:read', 'earnings:read'],
  catalog: ['catalog:read', 'catalog:write'],
  fulfilment: ['orders:read', 'orders:write'],
} as const satisfies Record<string, readonly VendorPermission[]>;
export type VendorRole = keyof typeof permissionsByRole;
// Keep the existing rights on older grants. Owners may explicitly assign the new operational actions.
export const defaultPermissionsByRole = {
  ...permissionsByRole,
  manager: ['catalog:read', 'catalog:write', 'orders:read', 'settings:read', 'settings:write', 'activity:read'],
  fulfilment: ['orders:read'],
} as const satisfies Record<VendorRole, readonly VendorPermission[]>;
export const isVendorRole = (value: unknown): value is VendorRole =>
  typeof value === 'string' && Object.hasOwn(permissionsByRole, value);

const invitation = new mongoose.Schema({
  invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  invitedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  acceptedAt: Date,
}, { _id: false });

const schema = new mongoose.Schema({
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true, immutable: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  active: { type: Boolean, required: true, default: true },
  role: { type: String, enum: Object.keys(permissionsByRole), default: 'manager', required: true },
  // Unset uses the role defaults. An explicit list can only narrow the role.
  permissions: { type: [{ type: String, enum: vendorPermissions }], default: undefined },
  status: { type: String, enum: ['invited', 'active', 'revoked'] },
  invitation: { type: invitation, select: false },
}, { timestamps: true, versionKey: false });

schema.pre('validate', function () {
  if (this.status) this.active = this.status === 'active';
  if (this.status === 'invited' && !this.invitation && (this.isNew || this.isModified('status')))
    this.invalidate('invitation', 'Invited memberships require invitation details');
  if (this.invitation?.expiresAt && this.invitation.invitedAt && this.invitation.expiresAt <= this.invitation.invitedAt)
    this.invalidate('invitation.expiresAt', 'Invitation expiry must follow its issue time');
  if (this.permissions && isVendorRole(this.role)) {
    const allowed: readonly VendorPermission[] = permissionsByRole[this.role];
    if (this.permissions.some(permission => !allowed.includes(permission as VendorPermission)))
      this.invalidate('permissions', 'Permissions must be allowed by the membership role');
  }
});

// A user may belong to several vendors, with exactly one grant per vendor.
schema.index({ vendorId: 1, userId: 1 }, { unique: true });
schema.index({ userId: 1, vendorId: 1 }); // seller dashboard discovery by authenticated user

export default mongoose.model('VendorMembership', schema);
