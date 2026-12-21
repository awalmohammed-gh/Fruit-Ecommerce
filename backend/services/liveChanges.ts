/**
 * Live changes: lets open screens notice that someone else changed something, so they can load it again without a
 * refresh. Module: dashboards. Used by GET /api/admin/overview/changes and GET /api/vendors/:vendorSlug/changes.
 *
 * What it sends: one "change mark" per area the person may see. A mark is the time of the newest change in that area,
 * as a string of milliseconds ("0" when the area is empty). It carries no data: a screen that sees a mark move loads
 * its own data again through its normal, permission-checked request. Comparing two marks is all a screen does.
 *
 * Areas (phase 1: orders only; later phases add more keys to the same answer):
 * - orders. Admin: every order, for operators with the orders, delivery or finance duty (all three work from orders;
 *   the Super Admin always). Seller: the business's own orders, for members with orders:read.
 *
 * Why it reads the records instead of keeping separate markers: every Order already has `updatedAt`, which Mongoose sets
 * on every save and update (checkout, status changes, riders, payments, payouts). Reading the newest one needs no extra
 * write on any save, so checkouts never compete for a shared marker record, and it only ever sees committed changes, so a
 * screen can't reload before a transaction finishes and then miss the result.
 *
 * Cost: one indexed read per area per check, answered from the index alone ({ updatedAt: -1 } for admins,
 * { vendorId: 1, updatedAt: -1 } for a seller; models/Order.ts). Screens check every 10 s, only while visible
 * (frontend/src/utils/liveChanges.ts).
 *
 * Isolation: who may see which marks comes only from the verified session (the operator's permissions, the membership
 * vendorAuth checked), never from anything the browser sends.
 */
import Order from '../models/Order.js';
import type { vendorData } from '../config/vendorOwnership.js';
import type { AdminProfile } from '../middleware/auth.js';
import { operatorCan } from './platformOverview.js';

/** The change marks of the areas this person may see. An area they may not see is left out (not even "0"). */
export interface ChangeMarks {
  orders?: string;
}

type Scope = ReturnType<typeof vendorData>;

/** The mark of the newest order matching `where`: its updatedAt in milliseconds, or "0" when none matches. */
async function newestOrder(where: Record<string, unknown>) {
  const newest = await Order.findOne(where, { updatedAt: 1, _id: 0 }).sort({ updatedAt: -1 }).lean();
  return newest?.updatedAt ? String(new Date(newest.updatedAt).getTime()) : '0';
}

/** The marks for a platform operator. Orders for the orders, delivery and finance duties. Reads: one indexed order. */
export async function adminChanges(admin: AdminProfile): Promise<ChangeMarks> {
  const orders = operatorCan(admin, 'orders:read', 'orders:write', 'delivery:read', 'delivery:write', 'finance:read', 'finance:write');
  return orders ? { orders: await newestOrder({}) } : {};
}

/** The marks for one seller member. Orders with orders:read, only the business's own. Reads: one indexed order. */
export async function sellerChanges(data: Scope, permissions: readonly string[]): Promise<ChangeMarks> {
  return permissions.includes('orders:read') ? { orders: await newestOrder(data.where({})) } : {};
}
