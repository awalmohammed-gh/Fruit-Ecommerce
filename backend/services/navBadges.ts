/**
 * Sidebar badges: how many things wait for someone's action, for the three dashboards. Module: dashboards.
 * Read-only: it counts the records that decide the work (the business records themselves), so a badge can never
 * disagree with them. Approving an application, accepting a delivery or checking a payment lowers the count by itself,
 * and opening a page changes nothing. No task records are kept, and no amounts of money are sent.
 *
 * What each number counts (the page a badge links to shows the same records):
 * - admin, by duty (operatorCan; the Super Admin gets them all):
 *   - vendorApplications (vendors): seller applications waiting for a decision, new (`waiting`) or being looked at
 *     (`inReview`). Ones sent back to the applicant wait for the applicant, so they are not counted.
 *   - needsRider (delivery): orders ready to go that nobody carries (services/staffOrders.ts NEEDS_RIDER). Urgent.
 *   - ordersToConfirm (orders): GreenFarm's own orders to confirm or pack. Other sellers confirm their own.
 *   - riderPayments (finance): mobile money payments a rider recorded that wait for the office's check (`toCheck`),
 *     those the office could not find (`problems`), and hand-ins with cash still missing (`missing`). The last two are urgent.
 *   - brandAdverts (marketing): requests from brands nobody has read (`enquiries`) and, for the Super Admin, adverts
 *     waiting for approval (`toApprove`). brandPayments (finance): approved adverts whose money is still to be confirmed.
 *   - withdrawals (finance): sellers who asked for their money and haven't been paid or refused yet.
 *   - approvals (finance): a staff member's payments to sellers (`payouts`) and refund charges to sellers (`refunds`)
 *     that wait for a second person's approval (security audit GF-05).
 * - seller (one business, by the member's permissions):
 *   - orders (orders:read): orders to confirm or pack, the same as "To confirm or prepare" on the Orders page.
 *   - latePreorders (orders:read): options on pre-order whose last expected day is over with customers still waiting,
 *     the "Late" ones on the Pre-orders page.
 *   - restock (catalog:read): listings with an option on sale that is low (`low`) or sold out (`out`), by the business's
 *     own low-stock limit: "Needs restocking" on the Stock page. Archived listings are left out.
 * - rider: toAccept, the rider's own deliveries given to them and not yet accepted.
 *
 * Isolation: whose counts these are comes only from the verified session (the operator's permissions, the seller
 * membership vendorAuth checked, the signed-in rider), never from anything the browser sends.
 * Performance: each number is one count on an indexed query, all run at once; nothing is loaded except, for late
 * pre-orders, the one business's products on pre-order (their dates live in each option).
 */
import type { Types } from 'mongoose';
import SellerApplication from '../models/SellerApplication.js';
import Order, { type OrderStatus } from '../models/Order.js';
import Product from '../models/Product.js';
import Refund from '../models/Refund.js';
import RiderShortage from '../models/RiderShortage.js';
import SellerPayout from '../models/SellerPayout.js';
import SellerPayoutDetails from '../models/SellerPayoutDetails.js';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import { optionsOf } from '../models/productOptions.js';
import { isOverdue, preorderOf } from '../models/preorderOptions.js';
import { GREENFARM_VENDOR_ID, ownedByVendor, type vendorData } from '../config/vendorOwnership.js';
import type { AdminProfile } from '../middleware/auth.js';
import { operatorCan } from './platformOverview.js';
import { NEEDS_RIDER } from './staffOrders.js';
import { brandPaymentsWaiting, brandWork } from './brandAdverts.js';
import { someOptionLow, someOptionOut } from './variants.js';

type Scope = ReturnType<typeof vendorData>;
/** Orders waiting on whoever sells them: placed (confirm it) or confirmed (pack it). */
const TO_CONFIRM_OR_PACK = { $in: ['Order Placed', 'Confirmed'] as OrderStatus[] };
/** Products on pre-order one business can have read for its late count: far more than any seller lists. */
const PREORDER_PRODUCTS_READ = 1000;

export interface AdminBadges {
  vendorApplications?: { waiting: number; inReview: number };
  needsRider?: number;
  ordersToConfirm?: number;
  riderPayments?: { toCheck: number; problems: number; missing: number };
  brandAdverts?: { enquiries: number; toApprove: number };
  brandPayments?: number;
  withdrawals?: number;
  approvals?: { payouts: number; refunds: number };
}

/**
 * The admin sidebar's counts, only for the duties this operator holds.
 * @returns one entry per duty the operator works in; nothing for the others (not even a zero).
 * Reads: seller applications, orders, rider shortages, brand requests and brand campaigns (counts only).
 */
export async function adminBadges(admin: AdminProfile): Promise<AdminBadges> {
  const vendors = operatorCan(admin, 'vendors:read', 'vendors:manage');
  const delivery = operatorCan(admin, 'delivery:read', 'delivery:write');
  const orders = operatorCan(admin, 'orders:read', 'orders:write');
  const finance = operatorCan(admin, 'finance:read', 'finance:write');
  const marketing = operatorCan(admin, 'marketplace:manage');
  const momo = (state: 'pending' | 'problem') => Order.countDocuments({ 'payment.method': 'mobile-money', 'payment.check.state': state });
  const [waiting, inReview, needsRider, ordersToConfirm, toCheck, problems, missing, brandAdverts, brandPayments, withdrawals, payoutApprovals, refundApprovals] = await Promise.all([
    vendors ? SellerApplication.countDocuments({ status: 'pending' }) : null,
    vendors ? SellerApplication.countDocuments({ status: 'under_review' }) : null,
    delivery ? Order.countDocuments(NEEDS_RIDER) : null,
    orders ? Order.countDocuments({ ...ownedByVendor(GREENFARM_VENDOR_ID), status: TO_CONFIRM_OR_PACK }) : null,
    finance ? momo('pending') : null,
    finance ? momo('problem') : null,
    finance ? RiderShortage.countDocuments({ left: { $gt: 0 } }) : null,
    marketing ? brandWork(admin.platformRole === 'super-admin') : null,
    finance ? brandPaymentsWaiting() : null,
    finance ? SellerPayoutDetails.countDocuments({ request: { $exists: true } }) : null,
    finance ? SellerPayout.countDocuments({ waitsForApproval: true }) : null,
    finance ? Refund.countDocuments({ 'sellerCharge.state': 'waiting' }) : null,
  ]);
  return {
    ...(vendors && { vendorApplications: { waiting: waiting ?? 0, inReview: inReview ?? 0 } }),
    ...(delivery && { needsRider: needsRider ?? 0 }),
    ...(orders && { ordersToConfirm: ordersToConfirm ?? 0 }),
    ...(finance && { riderPayments: { toCheck: toCheck ?? 0, problems: problems ?? 0, missing: missing ?? 0 } }),
    ...(finance && { brandPayments: brandPayments ?? 0, withdrawals: withdrawals ?? 0, approvals: { payouts: payoutApprovals ?? 0, refunds: refundApprovals ?? 0 } }),
    ...(brandAdverts && { brandAdverts }),
  };
}

export interface SellerBadges {
  orders?: number;
  latePreorders?: number;
  restock?: { low: number; out: number };
}

/** How many of one business's pre-order options are late (the Pre-orders page's "Late"). */
async function latePreorders(data: Scope, now = new Date()) {
  const products = await Product.find(data.where({ 'variants.availability': 'pre-order' }, true))
    .select('price stock unit variants').limit(PREORDER_PRODUCTS_READ).lean();
  return products.reduce((late, product) =>
    late + optionsOf(product).filter((option) => { const preorder = preorderOf(option); return !!preorder && isOverdue(preorder, now); }).length, 0);
}

/**
 * One business's sidebar counts, only those the member's permissions cover.
 * @param data the business scope from vendorAuth (never a vendor named by the browser).
 * @param threshold the business's own low-stock limit.
 * Reads: the business's orders and products (counts, and its products on pre-order).
 */
export async function sellerBadges(data: Scope, permissions: readonly string[], threshold: number): Promise<SellerBadges> {
  const orders = permissions.includes('orders:read'), catalogue = permissions.includes('catalog:read');
  const onSale = { publicationStatus: { $ne: 'archived' as const } };
  const [toHandle, late, low, out] = await Promise.all([
    orders ? Order.countDocuments(data.where({ status: TO_CONFIRM_OR_PACK })) : null,
    orders ? latePreorders(data) : null,
    // A listing counts once, as sold out when any option is (the urgent one), otherwise as low.
    catalogue ? Product.countDocuments(data.where({ ...onSale, $expr: { $and: [someOptionLow(threshold), { $not: [someOptionOut] }] } }, true)) : null,
    catalogue ? Product.countDocuments(data.where({ ...onSale, $expr: someOptionOut }, true)) : null,
  ]);
  return {
    ...(orders && { orders: toHandle ?? 0, latePreorders: late ?? 0 }),
    ...(catalogue && { restock: { low: low ?? 0, out: out ?? 0 } }),
  };
}

/** The signed-in rider's own deliveries waiting to be accepted. */
export async function riderBadges(partner: Types.ObjectId) {
  return { toAccept: await DeliveryAssignment.countDocuments({ deliveryPartner: partner, active: true, status: 'Assigned' }) };
}
