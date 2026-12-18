/** Allowlist for delegated platform operations. Administrator management is reserved to the bootstrap super admin. */
export const platformPermissions = [
  'vendors:read', 'vendors:manage', 'catalog:read', 'catalog:write', 'categories:manage',
  'customers:read', 'customers:write', 'orders:read', 'orders:write',
  'delivery:read', 'delivery:write', 'reports:read', 'marketplace:manage',
  'notifications:broadcast', 'activity:read',
] as const;

export type PlatformPermission = typeof platformPermissions[number];
export const isPlatformPermission = (value: unknown): value is PlatformPermission =>
  platformPermissions.some(permission => permission === value);
