/**
 * Live changes: lets open screens notice that someone else changed something, so they can load it again without a
 * refresh. Module: dashboards. Used by GET /api/admin/overview/changes and GET /api/vendors/:vendorSlug/changes.
 *
 * What it sends: one "change mark" per area the person may see. A mark is the time of the newest change in that area,
 * as a string of milliseconds ("0" when the area is empty). It carries no data: a screen that sees a mark move loads
 * its own data again through its normal, permission-checked request. Comparing two marks is all a screen does.
 *
 * Areas (phase 1: orders; phase 2: products; later phases add more keys to the same answer):
 * - orders. Admin: every order, for operators with the orders, delivery or finance duty (all three work from orders;
 *   the Super Admin always). Seller: the business's own orders, for members with orders:read.
 * - products (listings, their selling options, prices and stock, moderation decisions). Admin: every listing, GreenFarm's
 *   and sellers', for operators with the products duty (catalog:read or catalog:write). Seller: the business's own
 *   listings, for members with catalog:read. A checkout lowers stock, so it moves this mark too.
 *
 * Why it reads the records instead of keeping separate markers: every Order and Product already has `updatedAt`, which
 * Mongoose sets on every save and update (checkout, status changes, riders, payments, payouts, edits, stock, moderation). The
 * one-off data scripts that move listings between categories or selling options leave it alone on purpose; screens
 * catch up at the next real change or when they are opened again. Reading the newest one needs no extra
 * write on any save, so checkouts never compete for a shared marker record, and it only ever sees committed changes, so a
 * screen can't reload before a transaction finishes and then miss the result.
 *
 * Cost: one indexed read per area per check, run side by side and answered from the index alone ({ updatedAt: -1 } for
 * admins, { vendorId: 1, updatedAt: -1 } for a seller; models/Order.ts and models/Product.ts).
 * Screens check every 10 s, only while visible (frontend/src/utils/liveChanges.ts).
 *
 * Isolation: who may see which marks comes only from the verified session (the operator's permissions, the membership
 * vendorAuth checked), never from anything the browser sends.
 */
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import type { vendorData } from '../config/vendorOwnership.js';
import type { AdminProfile } from '../middleware/auth.js';
import { operatorCan } from './platformOverview.js';

/** The change marks of the areas this person may see. An area they may not see is left out (not even "0"). */
export interface ChangeMarks {
  orders?: string;
  products?: string;
}

type Scope = ReturnType<typeof vendorData>;

/** A mark: the newest updatedAt in milliseconds, or "0" when nothing matches. */
const mark = (newest: { updatedAt?: Date | null } | null) => (newest?.updatedAt ? String(new Date(newest.updatedAt).getTime()) : '0');
/** The mark of the newest order matching `where`. */
const newestOrder = async (where: Record<string, unknown>) =>
  mark(await Order.findOne(where, { updatedAt: 1, _id: 0 }).sort({ updatedAt: -1 }).lean());
/** The mark of the newest listing matching `where`. */
const newestProduct = async (where: Record<string, unknown>) =>
  mark(await Product.findOne(where, { updatedAt: 1, _id: 0 }).sort({ updatedAt: -1 }).lean());

/**
 * The marks for a platform operator: orders for the orders, delivery and finance duties; products for the products duty.
 * Reads: one indexed order and one indexed listing at most, side by side.
 */
export async function adminChanges(admin: AdminProfile): Promise<ChangeMarks> {
  const orders = operatorCan(admin, 'orders:read', 'orders:write', 'delivery:read', 'delivery:write', 'finance:read', 'finance:write');
  const products = operatorCan(admin, 'catalog:read', 'catalog:write');
  const [ordersMark, productsMark] = await Promise.all([orders ? newestOrder({}) : null, products ? newestProduct({}) : null]);
  return { ...(ordersMark !== null && { orders: ordersMark }), ...(productsMark !== null && { products: productsMark }) };
}

/**
 * The marks for one seller member, only the business's own: orders with orders:read, products with catalog:read.
 * Listings use the same ownership as the seller's Products and Stock pages (GreenFarm's include ones from before sellers).
 * Reads: one indexed order and one indexed listing at most, side by side.
 */
export async function sellerChanges(data: Scope, permissions: readonly string[]): Promise<ChangeMarks> {
  const [ordersMark, productsMark] = await Promise.all([
    permissions.includes('orders:read') ? newestOrder(data.where({})) : null,
    permissions.includes('catalog:read') ? newestProduct(data.where({}, true)) : null,
  ]);
  return { ...(ordersMark !== null && { orders: ordersMark }), ...(productsMark !== null && { products: productsMark }) };
}
