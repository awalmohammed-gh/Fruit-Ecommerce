/**
 * The jobs the Super Admin can give an administrator, and the permissions each one needs. Module: pages/admin.
 * A job is only a name for a set of permissions: nothing else is saved, so a person's job always matches what they can
 * really do, and administrators added before jobs existed have one too. The server checks the permissions themselves
 * (backend/config/platformPermissions.ts) on every request.
 *
 * Each permission is in one job only, so nobody sees what another duty is doing. Percentages, tax, opening payments,
 * GreenFarm's mobile money number and the audit logs are in no job: they belong to the Super Admin.
 */
import type { AdminAccount } from "../../../frontApisRoute/auth";

export interface StaffJob { key: string; /** "Finance", for "Finance manager" and "Finance dashboard". */ name: string; does: string; permissions: string[] }

export const STAFF_JOBS: StaffJob[] = [
  { key: "finance", name: "Finance", does: "Pays sellers, records refunds, counts riders' cash, checks mobile money and confirms brands' payments. Percentages, tax and GreenFarm's mobile money number stay with you.", permissions: ["finance:read", "finance:write"] },
  { key: "vendors", name: "Vendors", does: "Checks applications, and approves, suspends or reinstates vendors.", permissions: ["vendors:read", "vendors:manage"] },
  { key: "products", name: "Products", does: "Looks after products, stock, categories and units, and checks vendors' products.", permissions: ["catalog:read", "catalog:write", "categories:manage"] },
  { key: "orders", name: "Orders", does: "Follows every order and pre-order, changes their status and cancels them.", permissions: ["orders:read", "orders:write"] },
  { key: "delivery", name: "Delivery", does: "Approves riders, gives them the orders that need one, follows deliveries and sets the price of each route.", permissions: ["delivery:read", "delivery:write"] },
  { key: "customers", name: "Customers", does: "Helps customers: sees their accounts with their own orders, and can suspend an account.", permissions: ["customers:read", "customers:write"] },
  { key: "marketing", name: "Marketing", does: "Runs promotions, boosts, brand adverts (you approve them), featured sellers, the home page and messages to customers.", permissions: ["marketplace:manage", "notifications:broadcast"] },
  { key: "reports", name: "Reports", does: "Sees the shop's total sales and revenue, and downloads reports. Changes nothing.", permissions: ["reports:read"] },
];

/** The jobs whose permissions are all there. */
export const jobsOf = (permissions: string[]) => STAFF_JOBS.filter((job) => job.permissions.every((key) => permissions.includes(key)));

/** Gives or takes away a job. No two jobs share a permission, so the person's other jobs are never touched. */
export function toggleJob(permissions: string[], job: StaffJob): string[] {
  if (!jobsOf(permissions).includes(job)) return [...new Set([...permissions, ...job.permissions])];
  return permissions.filter((key) => !job.permissions.includes(key));
}

/** Permissions that belong to none of the person's jobs, chosen one by one. */
export function extraPermissions(permissions: string[]): string[] {
  const covered = new Set(jobsOf(permissions).flatMap((job) => job.permissions));
  return permissions.filter((key) => !covered.has(key));
}

/** "Finance manager", "Orders and Delivery manager", or "Administrator" when their permissions make up no job. */
export function jobTitle(admin: Pick<AdminAccount, "platformRole" | "permissions">): string {
  if (admin.platformRole === "super-admin") return "Super Admin";
  const names = jobsOf(admin.permissions).map((job) => job.name);
  if (!names.length) return "Administrator";
  return `${names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`} manager`;
}
