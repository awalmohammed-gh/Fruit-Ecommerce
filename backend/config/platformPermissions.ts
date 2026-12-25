/**
 * Allowlist for delegated platform operations. Administrator management is reserved to the bootstrap super admin, and so
 * are the finance rules (percentages, tax, the rider's part, opening payments): finance:write pays sellers and records refunds.
 */
export const platformPermissions = [
  'vendors:read', 'vendors:manage', 'catalog:read', 'catalog:write', 'categories:manage',
  'customers:read', 'customers:write', 'orders:read', 'orders:write',
  'delivery:read', 'delivery:write', 'finance:read', 'finance:write', 'reports:read', 'marketplace:manage',
  'notifications:broadcast', 'activity:read',
] as const;

export type PlatformPermission = typeof platformPermissions[number];

/**
 * Duties that move money or decide over sellers and customers. An administrator holding any of them, and the super admin,
 * must have the second sign-in step on before the dashboard opens (security audit GF-02; middleware/platformAuth.ts).
 */
export const twoStepPermissions: readonly PlatformPermission[] = ['finance:write', 'vendors:manage', 'customers:write'];
export const isPlatformPermission = (value: unknown): value is PlatformPermission =>
  platformPermissions.some(permission => permission === value);
