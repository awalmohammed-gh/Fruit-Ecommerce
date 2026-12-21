/**
 * Live changes: lets open screens notice that someone else changed something, so they can load it again without a
 * refresh. Module: dashboards. Used by GET /api/admin/overview/changes, GET /api/vendors/:vendorSlug/changes,
 * GET /api/vendors/mine/changes and GET /api/delivery/changes.
 *
 * What it sends: one "change mark" per area the person may see. A mark is the time of the newest change in that area,
 * as a string of milliseconds ("0" when the area is empty). It carries no data: a screen that sees a mark move loads
 * its own data again through its normal, permission-checked request. Comparing two marks is all a screen does.
 *
 * Areas:
 * - orders (phase 1). Admin: every order, for operators with the orders, delivery or finance duty (all three work from
 *   orders; the Super Admin always). Seller: the business's own orders, for members with orders:read.
 * - products (phase 2: listings, their selling options, prices and stock, moderation decisions). Admin: every listing,
 *   GreenFarm's and sellers', for operators with the products duty (catalog:read or catalog:write). Seller: the
 *   business's own listings, for members with catalog:read. A checkout lowers stock, so it moves this mark too.
 * - deliveries (phase 3). Admin, delivery duty: every delivery assignment and every rider record (applications,
 *   approvals, suspensions). Rider: their own deliveries only.
 * - sellers (phase 3). Admin, vendors duty: submitted seller applications (drafts an applicant is still filling in are
 *   left out, so their saves never reload anyone's screen) and seller businesses (approvals, suspensions, profiles).
 * - business (phase 3). A signed-in member, any business status: their own memberships and the businesses they belong
 *   to, so an approval, a suspension or a change of role reaches their open workspace.
 *
 * Why it reads the records instead of keeping separate markers: every record above already has `updatedAt`, which
 * Mongoose sets on every save and update (checkout, status changes, riders, payments, payouts, edits, stock, moderation,
 * approvals). The one-off data scripts that move listings between categories or selling options leave it alone on
 * purpose; screens catch up at the next real change or when they are opened again. Reading the newest one needs no extra
 * write on any save, so checkouts never compete for a shared marker record, and it only ever sees committed changes, so
 * a screen can't reload before a transaction finishes and then miss the result.
 *
 * Cost: one indexed read per record type per check, run side by side and answered from an index alone ({ updatedAt: -1 }
 * or { owner: 1, updatedAt: -1 } on each collection; { status: 1, updatedAt: -1 } for applications). The business mark
 * reads the member's own few memberships and businesses by their indexes. Screens check every 10 s, only while visible
 * (frontend/src/utils/liveChanges.ts).
 *
 * Isolation: who may see which marks comes only from the verified session (the operator's permissions, the membership
 * vendorAuth checked, the signed-in user, the signed-in rider), never from anything the browser sends.
 */
import type { Types } from 'mongoose';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import SellerApplication, { applicationStatuses } from '../models/SellerApplication.js';
import Vendor from '../models/Vendor.js';
import VendorMembership from '../models/VendorMembership.js';
import type { vendorData } from '../config/vendorOwnership.js';
import type { AdminProfile } from '../middleware/auth.js';
import { operatorCan } from './platformOverview.js';

/** The change marks of the areas this person may see. An area they may not see is left out (not even "0"). */
export interface ChangeMarks {
  orders?: string;
  products?: string;
  deliveries?: string;
  sellers?: string;
  business?: string;
}

type Scope = ReturnType<typeof vendorData>;
type Stamped = { updatedAt?: Date | null } | null;

/** A mark: the newest updatedAt in milliseconds, or "0" when nothing matches. */
const mark = (newest: Stamped) => (newest?.updatedAt ? String(new Date(newest.updatedAt).getTime()) : '0');
/** The later of several marks. */
const latest = (...marks: string[]) => String(Math.max(...marks.map(Number)));
const newestFirst = { updatedAt: -1 } as const, onlyTime = { updatedAt: 1, _id: 0 } as const;
const newestOrder = async (where: Record<string, unknown>) => mark(await Order.findOne(where, onlyTime).sort(newestFirst).lean());
const newestProduct = async (where: Record<string, unknown>) => mark(await Product.findOne(where, onlyTime).sort(newestFirst).lean());
const newestAssignment = async (where: Record<string, unknown>) => mark(await DeliveryAssignment.findOne(where, onlyTime).sort(newestFirst).lean());
const newestRider = async () => mark(await DeliveryPartner.findOne({}, onlyTime).sort(newestFirst).lean());
const newestVendor = async () => mark(await Vendor.findOne({}, onlyTime).sort(newestFirst).lean());
/** Applications the vendors duty works with: everything but drafts an applicant is still filling in. */
const SUBMITTED = applicationStatuses.filter((status) => status !== 'draft' && status !== 'changes_requested');
const newestApplication = async () => mark(await SellerApplication.findOne({ status: { $in: SUBMITTED } }, onlyTime).sort(newestFirst).lean());

/** Puts the marks that were asked for (not null) into one answer. */
function marks(entries: Record<keyof ChangeMarks, Promise<string> | null>): Promise<ChangeMarks> {
  const asked = Object.entries(entries).filter((entry): entry is [keyof ChangeMarks, Promise<string>] => entry[1] !== null);
  return Promise.all(asked.map(([, value]) => value)).then((values) => Object.fromEntries(asked.map(([key], index) => [key, values[index]])));
}

/**
 * The marks for a platform operator: orders for the orders, delivery and finance duties; products for the products
 * duty; deliveries for the delivery duty; sellers for the vendors duty. Reads: at most one indexed record per type, all
 * side by side.
 */
export function adminChanges(admin: AdminProfile): Promise<ChangeMarks> {
  const can = (...permissions: Parameters<typeof operatorCan>[1][]) => operatorCan(admin, ...permissions);
  return marks({
    orders: can('orders:read', 'orders:write', 'delivery:read', 'delivery:write', 'finance:read', 'finance:write') ? newestOrder({}) : null,
    products: can('catalog:read', 'catalog:write') ? newestProduct({}) : null,
    deliveries: can('delivery:read', 'delivery:write') ? Promise.all([newestAssignment({}), newestRider()]).then((both) => latest(...both)) : null,
    sellers: can('vendors:read', 'vendors:manage') ? Promise.all([newestApplication(), newestVendor()]).then((both) => latest(...both)) : null,
    business: null,
  });
}

/**
 * The marks for one seller member, only the business's own: orders with orders:read, products with catalog:read.
 * Listings use the same ownership as the seller's Products and Stock pages (GreenFarm's include ones from before sellers).
 * Reads: one indexed order and one indexed listing at most, side by side.
 */
export function sellerChanges(data: Scope, permissions: readonly string[]): Promise<ChangeMarks> {
  return marks({
    orders: permissions.includes('orders:read') ? newestOrder(data.where({})) : null,
    products: permissions.includes('catalog:read') ? newestProduct(data.where({}, true)) : null,
    deliveries: null, sellers: null, business: null,
  });
}

/**
 * The business mark for a signed-in user: the newest change to their own memberships (any status, so a removal counts)
 * and to the businesses they belong to (approval, suspension, profile). Works whatever the business's status, so a
 * pending or suspended workspace hears about its own approval or reinstatement. Reads: the user's memberships and
 * those businesses, by their indexes (a handful of records).
 */
export async function memberChanges(userId: Types.ObjectId): Promise<ChangeMarks> {
  const memberships = await VendorMembership.find({ userId }).select('vendorId updatedAt').lean();
  const vendors = memberships.length
    ? await Vendor.find({ _id: { $in: memberships.map((member) => member.vendorId) } }).select('updatedAt').lean()
    : [];
  return { business: latest('0', ...memberships.map(mark), ...vendors.map(mark)) };
}

/** The deliveries mark for a signed-in rider: their own deliveries only. Reads: one indexed assignment. */
export async function riderChanges(partnerId: Types.ObjectId): Promise<ChangeMarks> {
  return { deliveries: await newestAssignment({ deliveryPartner: partnerId }) };
}
