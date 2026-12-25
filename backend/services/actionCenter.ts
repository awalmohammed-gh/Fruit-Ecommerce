/**
 * "Needs Your Attention": the list of work on each dashboard's front page (admin, seller, rider). Module: dashboards.
 *
 * Every item is worked out from the business record that decides it (an application, an order, a mobile money check,
 * a hand-in shortage, a listing report, a delivery), the same records the sidebar badges count (services/navBadges.ts).
 * No task records are kept, so a status can never disagree with the record: approving an application, confirming an
 * order or accepting a delivery moves the item by itself, and opening a page or this list changes nothing.
 *
 * Statuses (mapped onto the records' own workflows, which stay as they are):
 * - pending: someone has to act (a new application, an order to confirm, a payment to check, a delivery to accept).
 * - in-progress: someone has started and it isn't finished (an application under review, an order confirmed and being
 *   packed, a payment checked but not found yet, missing cash being repaid, a delivery assigned and waiting for the
 *   rider, a delivery on the road). Only where the record already has such a state.
 * - resolved ("Attended to"): finished in the last RECENT_DAYS days, with who did it and when where the record keeps it.
 *
 * Who sees what (only from the verified session, never from anything the browser sends):
 * - admin: only the duties the operator works in (operatorCan; the Super Admin has them all):
 *   vendors (seller applications), delivery (orders without a rider, rider applications, deliveries waiting for the
 *   rider to accept), orders (GreenFarm's own orders), finance (mobile money checks, missing hand-in cash,
 *   sellers who asked for their money and payments to sellers),
 *   catalogue (independent sellers' listings to review, shopper reports).
 * - seller: one business (vendorAuth's scope), by the member's permissions: orders and late pre-orders (orders:read),
 *   stock to restock (catalog:read). Seller links are relative to the workspace ("orders/<id>").
 * - rider: their own deliveries and their own missing hand-in cash.
 * Items carry no customer names, phone numbers or addresses; finance items carry no amounts.
 *
 * Performance: for the status shown, each source reads at most `limit` records, newest first (listing reports: the
 * serious ones and the others apart), with only the fields the item needs (one $in lookup for names, never one query
 * per item); the three tab counts are countDocuments on indexed fields. All of it runs at once. Nothing here writes.
 */
import type { Types } from 'mongoose';
import SellerApplication from '../models/SellerApplication.js';
import Order, { type OrderStatus } from '../models/Order.js';
import Product from '../models/Product.js';
import RiderShortage from '../models/RiderShortage.js';
import SellerPayout from '../models/SellerPayout.js';
import SellerPayoutDetails from '../models/SellerPayoutDetails.js';
import Vendor from '../models/Vendor.js';
import DeliveryAssignment, { type DeliveryStatus } from '../models/DeliveryAssignment.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import ListingReport, { type ReportReason } from '../models/ListingReport.js';
import AdminSettings from '../models/AdminSettings.js';
import { optionsOf } from '../models/productOptions.js';
import { isOverdue, preorderOf } from '../models/preorderOptions.js';
import { GREENFARM_VENDOR_ID, ownedByVendor, type vendorData } from '../config/vendorOwnership.js';
import type { AdminProfile } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import { operatorCan } from './platformOverview.js';
import { NEEDS_RIDER } from './staffOrders.js';
import { someOptionLow, someOptionOut } from './variants.js';
import { mutedAdminTypes, unreadCount } from './notifications.js';

export const TASK_STATUSES = ['pending', 'in-progress', 'resolved'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
/** "Attended to" looks back this many days. */
export const RECENT_DAYS = 7;
/** Items shown on the front page, and the most "View all" lists (each tab's count is always the full number). */
export const DEFAULT_LIMIT = 6;
export const MAX_LIMIT = 50;

export interface ActionItem {
  /** `<kind>:<record id>`: unique, and stable while the record stays in this status. */
  id: string;
  kind: string;
  status: TaskStatus;
  /** Something is wrong or late, not only waiting. Urgent items come first. */
  urgent: boolean;
  title: string;
  description: string;
  /** The record it is about: an order number, an application reference, a listing's name. */
  reference: string;
  /** When it entered this status: received (pending), started (in progress), finished (attended to). */
  at: Date;
  /** Who started or finished it, where the record keeps that. */
  handledBy?: string;
  /** The reason or note recorded with it (a rejection reason, a check note). */
  note?: string;
  /** Where to act on it. Seller links are relative to the workspace. */
  action?: { label: string; to: string };
}
export interface ActionList {
  status: TaskStatus;
  counts: Record<TaskStatus, number>;
  items: ActionItem[];
  /** Unread notices for this account, counted apart from tasks (a notice is not work). */
  unread: number;
  recentDays: number;
}

/** One kind of item in one status: how many there are, and the newest `limit` of them. */
interface Source { count: () => Promise<number>; list: (limit: number) => Promise<ActionItem[]> }
type Sources = Record<TaskStatus, Source[]>;
const none = (): Sources => ({ pending: [], 'in-progress': [], resolved: [] });

/**
 * Reads ?status and ?limit. Errors: 400 for anything else, so a typo never shows an empty list.
 */
export function listQuery(query: Record<string, unknown>) {
  const { status = 'pending', limit = String(DEFAULT_LIMIT) } = query;
  if (typeof status !== 'string' || !(TASK_STATUSES as readonly string[]).includes(status)) throw new HttpError(400, 'Choose pending, in-progress or resolved');
  const size = Number(limit);
  if (typeof limit !== 'string' || !Number.isInteger(size) || size < 1 || size > MAX_LIMIT) throw new HttpError(400, `Limit must be a whole number from 1 to ${MAX_LIMIT}`);
  return { status: status as TaskStatus, limit: size };
}

/** All three counts, and the shown status's items: urgent first, then the newest. */
async function collect(sources: Sources, status: TaskStatus, limit: number, unread: Promise<number>): Promise<ActionList> {
  const sum = async (list: Source[]) => (await Promise.all(list.map((source) => source.count()))).reduce((total, n) => total + n, 0);
  const [pending, inProgress, resolved, found, unreadNotices] = await Promise.all([
    sum(sources.pending), sum(sources['in-progress']), sum(sources.resolved),
    Promise.all(sources[status].map((source) => source.list(limit))), unread,
  ]);
  const items = found.flat().sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.at.getTime() - a.at.getTime() || a.id.localeCompare(b.id));
  return { status, counts: { pending, 'in-progress': inProgress, resolved }, items: items.slice(0, limit), unread: unreadNotices, recentDays: RECENT_DAYS };
}

/** A shortage keeps only its creation time (timestamps without updatedAt), which the lean type leaves out. */
const createdOf = (row: object) => (row as { createdAt?: Date }).createdAt;
const recent = () => new Date(Date.now() - RECENT_DAYS * 86_400_000);
const orderRef = (order: { number?: string | null; _id: unknown }) => `#${order.number ?? String(order._id).slice(-8).toUpperCase()}`;
const lastStep = (order: { statusHistory?: { timestamp?: Date }[]; createdAt?: Date }) => order.statusHistory?.at(-1)?.timestamp ?? order.createdAt ?? new Date();
/** The order statuses after packing: the seller's (or GreenFarm's) part is done. */
const PACKED_OR_LATER: OrderStatus[] = ['Packed', 'Out for Delivery', 'Delivered'];
const packedTitle: Partial<Record<OrderStatus, string>> = { Packed: 'Order packed', 'Out for Delivery': 'Order on its way', Delivered: 'Order delivered' };

/**
 * Orders at the three stages of the seller's part: placed (pending), confirmed (in progress, to pack), packed or later
 * in the last days (attended to). Used for GreenFarm's own store (admin Orders duty) and for each seller.
 * @param link where one order is acted on.
 */
function orderSources(where: (filter: object) => object, link: (id: string) => string, placedText: string): Sources {
  const fields = { number: 1, createdAt: 1, status: 1, statusHistory: { $slice: -1 } };
  const placed = where({ status: 'Order Placed' }), confirmed = where({ status: 'Confirmed' });
  const done = where({ status: { $in: PACKED_OR_LATER }, statusHistory: { $elemMatch: { status: { $in: PACKED_OR_LATER }, timestamp: { $gte: recent() } } } });
  const read = (filter: object, limit: number) => Order.find(filter).select(fields).sort({ createdAt: -1, _id: -1 }).limit(limit).lean();
  return {
    pending: [{ count: () => Order.countDocuments(placed), list: async (limit) => (await read(placed, limit)).map((order) => ({
      id: `order:${order._id}`, kind: 'order', status: 'pending' as const, urgent: false, title: 'New order to confirm', description: placedText,
      reference: orderRef(order), at: order.createdAt ?? new Date(), action: { label: 'Open order', to: link(String(order._id)) },
    })) }],
    'in-progress': [{ count: () => Order.countDocuments(confirmed), list: async (limit) => (await read(confirmed, limit)).map((order) => ({
      id: `order:${order._id}`, kind: 'order', status: 'in-progress' as const, urgent: false, title: 'Confirmed: to pack',
      description: 'Confirmed. Pack it so a rider can collect it.', reference: orderRef(order), at: lastStep(order),
      action: { label: 'Open order', to: link(String(order._id)) },
    })) }],
    resolved: [{ count: () => Order.countDocuments(done), list: async (limit) => (await read(done, limit)).map((order) => ({
      id: `order:${order._id}`, kind: 'order', status: 'resolved' as const, urgent: false, title: packedTitle[order.status as OrderStatus] ?? 'Order packed',
      description: 'Packed and handed on for delivery.', reference: orderRef(order), at: lastStep(order),
      action: { label: 'Open order', to: link(String(order._id)) },
    })) }],
  };
}

// ---------- Admin ----------

const reportReasonText: Record<ReportReason, string> = {
  'wrong-information': 'wrong information', 'wrong-photo': 'wrong photo', 'misleading-price': 'misleading price', 'unsafe-food': 'unsafe food',
  'prohibited-item': 'prohibited item', counterfeit: 'counterfeit', offensive: 'offensive content', 'pre-order': 'a pre-order problem', other: 'another problem',
};
/** Reports that may harm a shopper or break the rules: these come first. */
const SERIOUS_REPORTS: ReportReason[] = ['unsafe-food', 'prohibited-item', 'counterfeit'];

function sellerApplications(sources: Sources) {
  const decided = () => ({ status: { $in: ['approved', 'rejected'] as ('approved' | 'rejected')[] }, 'decision.decidedAt': { $gte: recent() } });
  const name = (application: { business?: { name?: string | null } | null }) => application.business?.name || 'A business';
  const open = (id: unknown) => `/admin/seller-applications/${id}`;
  sources.pending.push({
    count: () => SellerApplication.countDocuments({ status: 'pending' }),
    list: async (limit) => (await SellerApplication.find({ status: 'pending' }).select('reference business.name submittedAt createdAt').sort({ submittedAt: -1, _id: -1 }).limit(limit).lean())
      .map((application) => ({ id: `seller-application:${application._id}`, kind: 'seller-application', status: 'pending' as const, urgent: false,
        title: 'New seller application', description: `${name(application)} wants to sell on GreenFarm.`, reference: application.reference ?? 'Seller application',
        at: application.submittedAt ?? application.createdAt ?? new Date(), action: { label: 'Review application', to: open(application._id) } })),
  });
  sources['in-progress'].push({
    count: () => SellerApplication.countDocuments({ status: 'under_review' }),
    list: async (limit) => (await SellerApplication.find({ status: 'under_review' }).select({ reference: 1, 'business.name': 1, reviewStartedAt: 1, submittedAt: 1, history: { $slice: -10 } })
      .sort({ submittedAt: -1, _id: -1 }).limit(limit).lean())
      .map((application) => {
        const started = application.history?.filter((entry) => entry.action === 'review-started').at(-1);
        return { id: `seller-application:${application._id}`, kind: 'seller-application', status: 'in-progress' as const, urgent: false,
          title: 'Seller application being reviewed', description: `${name(application)}: the review has started, no decision yet.`,
          reference: application.reference ?? 'Seller application', at: application.reviewStartedAt ?? started?.at ?? application.submittedAt ?? new Date(),
          ...(started?.actorEmail && { handledBy: started.actorEmail }), action: { label: 'Continue review', to: open(application._id) } };
      }),
  });
  sources.resolved.push({
    count: () => SellerApplication.countDocuments(decided()),
    list: async (limit) => (await SellerApplication.find(decided()).select('reference business.name decision').sort({ 'decision.decidedAt': -1, _id: -1 }).limit(limit).lean())
      .map((application) => {
        const approved = application.decision?.outcome === 'approved';
        return { id: `seller-application:${application._id}`, kind: 'seller-application', status: 'resolved' as const, urgent: false,
          title: approved ? 'Seller application approved' : 'Seller application turned down',
          description: approved ? `${name(application)} can now sell on GreenFarm.` : `${name(application)} was told why.`,
          reference: application.reference ?? 'Seller application', at: application.decision?.decidedAt ?? new Date(),
          ...(application.decision?.decidedByEmail && { handledBy: application.decision.decidedByEmail }),
          ...(!approved && application.decision?.reason && { note: application.decision.reason }),
          action: { label: 'View application', to: open(application._id) } };
      }),
  });
}

function deliveryWork(sources: Sources) {
  sources.pending.push({
    count: () => Order.countDocuments(NEEDS_RIDER),
    list: async (limit) => (await Order.find(NEEDS_RIDER).select({ number: 1, createdAt: 1, statusHistory: { $slice: -1 } }).sort({ createdAt: -1, _id: -1 }).limit(limit).lean())
      .map((order) => ({ id: `needs-rider:${order._id}`, kind: 'needs-rider', status: 'pending' as const, urgent: true, title: 'Order waiting for a rider',
        description: 'Ready to go, but no rider has it yet.', reference: orderRef(order), at: lastStep(order),
        action: { label: 'Assign a rider', to: '/admin/delivery/assignments?status=waiting' } })),
  });
  const applying = { applicationStatus: 'Pending' as const };
  sources.pending.push({
    count: () => DeliveryPartner.countDocuments(applying),
    list: async (limit) => (await DeliveryPartner.find(applying).select('fullName createdAt').sort({ createdAt: -1, _id: -1 }).limit(limit).lean())
      .map((rider) => ({ id: `rider-application:${rider._id}`, kind: 'rider-application', status: 'pending' as const, urgent: false, title: 'New rider application',
        description: `${rider.fullName} wants to deliver for GreenFarm.`, reference: 'Rider application', at: rider.createdAt ?? new Date(),
        action: { label: 'Review application', to: '/admin/delivery/applications?status=Pending' } })),
  });
  // Given to a rider who hasn't accepted yet: Delivery's work is under way but not done.
  const waitingForRider = { active: true, status: 'Assigned' as DeliveryStatus };
  sources['in-progress'].push({
    count: () => DeliveryAssignment.countDocuments(waitingForRider),
    list: async (limit) => {
      const rows = await DeliveryAssignment.find(waitingForRider).select('order deliveryPartner assignedBy assignedAt').sort({ assignedAt: -1, _id: -1 }).limit(limit)
        .populate<{ order: { _id: Types.ObjectId; number?: string } | null; deliveryPartner: { fullName?: string } | null }>([{ path: 'order', select: 'number' }, { path: 'deliveryPartner', select: 'fullName' }]).lean();
      return rows.map((row) => ({ id: `assignment:${row._id}`, kind: 'assignment', status: 'in-progress' as const, urgent: false, title: 'Waiting for the rider to accept',
        description: `Given to ${row.deliveryPartner?.fullName ?? 'a rider'}, who hasn't accepted it yet.`, reference: row.order ? orderRef(row.order) : 'Delivery',
        at: row.assignedAt ?? new Date(), handledBy: row.assignedBy, action: { label: 'Open deliveries', to: '/admin/delivery/assignments?status=open' } }));
    },
  });
  const decided = () => ({ applicationStatus: { $in: ['Approved', 'Rejected'] as ('Approved' | 'Rejected')[] }, statusHistory: { $elemMatch: { status: { $in: ['Approved', 'Rejected'] }, at: { $gte: recent() } } } });
  sources.resolved.push({
    count: () => DeliveryPartner.countDocuments(decided()),
    list: async (limit) => (await DeliveryPartner.find(decided()).select({ fullName: 1, applicationStatus: 1, rejectionReason: 1, statusHistory: { $slice: -5 } }).sort({ updatedAt: -1, _id: -1 }).limit(limit).lean())
      .map((rider) => {
        const decision = rider.statusHistory?.filter((entry) => entry.status === 'Approved' || entry.status === 'Rejected').at(-1);
        const approved = rider.applicationStatus === 'Approved';
        return { id: `rider-application:${rider._id}`, kind: 'rider-application', status: 'resolved' as const, urgent: false,
          title: approved ? 'Rider application approved' : 'Rider application turned down', description: `${rider.fullName} was told the decision.`,
          reference: 'Rider application', at: decision?.at ?? new Date(), ...(decision?.by && { handledBy: decision.by }),
          ...(!approved && rider.rejectionReason && { note: rider.rejectionReason }), action: { label: 'View applications', to: `/admin/delivery/applications?status=${rider.applicationStatus}` } };
      }),
  });
}

function financeWork(sources: Sources) {
  const momo = (state: 'pending' | 'problem' | 'confirmed', extra: object = {}) => ({ 'payment.method': 'mobile-money' as const, 'payment.check.state': state, ...extra });
  const read = (filter: object, sort: Record<string, 1 | -1>, limit: number) => Order.find(filter).select('number payment.at payment.check').sort(sort).limit(limit).lean();
  const toCheck = { label: 'Check payments', to: '/admin/delivery/cash?tab=mobile-money' };
  sources.pending.push({
    count: () => Order.countDocuments(momo('pending')),
    list: async (limit) => (await read(momo('pending'), { 'payment.at': -1, _id: -1 }, limit)).map((order) => ({
      id: `momo:${order._id}`, kind: 'momo', status: 'pending' as const, urgent: false, title: 'Mobile money payment to check',
      description: 'A rider recorded a mobile money payment. Find it on the statement.', reference: orderRef(order), at: order.payment?.at ?? new Date(), action: toCheck,
    })),
  });
  sources['in-progress'].push({
    count: () => Order.countDocuments(momo('problem')),
    list: async (limit) => (await read(momo('problem'), { 'payment.at': -1, _id: -1 }, limit)).map((order) => ({
      id: `momo:${order._id}`, kind: 'momo', status: 'in-progress' as const, urgent: true, title: 'Payment not found yet',
      description: 'Checked, but not on the statement yet. Follow it up with the rider.', reference: orderRef(order), at: order.payment?.check?.at ?? order.payment?.at ?? new Date(),
      ...(order.payment?.check?.by && { handledBy: order.payment.check.by }), ...(order.payment?.check?.note && { note: order.payment.check.note }), action: toCheck,
    })),
  });
  const confirmed = () => momo('confirmed', { 'payment.check.at': { $gte: recent() } });
  sources.resolved.push({
    count: () => Order.countDocuments(confirmed()),
    list: async (limit) => (await read(confirmed(), { 'payment.check.at': -1, _id: -1 }, limit)).map((order) => ({
      id: `momo:${order._id}`, kind: 'momo', status: 'resolved' as const, urgent: false, title: 'Mobile money payment confirmed',
      description: 'Found on the statement.', reference: orderRef(order), at: order.payment?.check?.at ?? new Date(),
      ...(order.payment?.check?.by && { handledBy: order.payment.check.by }), action: toCheck,
    })),
  });
  const missing = { label: 'See missing cash', to: '/admin/delivery/cash?tab=missing' };
  const shortages = (filter: object, sort: Record<string, 1 | -1>, limit: number) => RiderShortage.find(filter).select('partner reason left entries createdAt').sort(sort).limit(limit)
    .populate<{ partner: { fullName?: string } | null }>({ path: 'partner', select: 'fullName' }).lean();
  const untouched = { left: { $gt: 0 }, 'entries.0': { $exists: false } }, repaying = { left: { $gt: 0 }, 'entries.0': { $exists: true } };
  sources.pending.push({
    count: () => RiderShortage.countDocuments(untouched),
    list: async (limit) => (await shortages(untouched, { createdAt: -1, _id: -1 }, limit)).map((row) => ({
      id: `shortage:${row._id}`, kind: 'shortage', status: 'pending' as const, urgent: true, title: 'Cash missing from a hand-in',
      description: row.reason, reference: row.partner?.fullName ?? 'Rider', at: createdOf(row) ?? new Date(), action: missing,
    })),
  });
  sources['in-progress'].push({
    count: () => RiderShortage.countDocuments(repaying),
    list: async (limit) => (await shortages(repaying, { createdAt: -1, _id: -1 }, limit)).map((row) => {
      const last = row.entries.at(-1);
      return { id: `shortage:${row._id}`, kind: 'shortage', status: 'in-progress' as const, urgent: true, title: 'Missing cash being repaid',
        description: row.reason, reference: row.partner?.fullName ?? 'Rider', at: last?.at ?? createdOf(row) ?? new Date(), ...(last && { handledBy: last.by }), action: missing };
    }),
  });
  const settled = () => ({ left: 0, 'entries.at': { $gte: recent() } });
  sources.resolved.push({
    count: () => RiderShortage.countDocuments(settled()),
    list: async (limit) => (await shortages(settled(), { createdAt: -1, _id: -1 }, limit)).map((row) => {
      const last = row.entries.at(-1);
      return { id: `shortage:${row._id}`, kind: 'shortage', status: 'resolved' as const, urgent: false, title: 'Missing cash settled',
        description: last?.kind === 'let-go' ? 'The rest was let go.' : 'Repaid in full.', reference: row.partner?.fullName ?? 'Rider',
        at: last?.at ?? new Date(), ...(last && { handledBy: last.by }), ...(last?.note && { note: last.note }), action: missing };
    }),
  });
}

/** Sellers' money: who asked for theirs (pending), payments being sent (in progress), and payments recorded as sent (attended to). */
function sellerPaymentWork(sources: Sources) {
  const open = (vendorId: Types.ObjectId) => ({ label: 'Open the seller', to: `/admin/finance/sellers/${vendorId}` });
  const names = async (ids: Types.ObjectId[]) => new Map((await Vendor.find({ _id: { $in: ids } }).select('name').lean()).map((vendor) => [String(vendor._id), vendor.name]));
  // A request whose payment was started is counted as that payment, not twice.
  const asked = async () => ({ request: { $exists: true }, _id: { $nin: await SellerPayout.distinct('vendorId', { open: true }) } });
  sources.pending.push({
    count: async () => SellerPayoutDetails.countDocuments(await asked()),
    list: async (limit) => {
      const rows = await SellerPayoutDetails.find(await asked()).select('request').sort({ 'request.at': -1 }).limit(limit).lean(), sellers = await names(rows.map((row) => row._id));
      return rows.map((row) => ({
        id: `withdrawal:${row._id}`, kind: 'seller-payment', status: 'pending' as const, urgent: false, title: 'A seller asks for their money',
        description: 'Check the seller, then pay them or say why not.', reference: sellers.get(String(row._id)) ?? 'Seller', at: row.request?.at ?? new Date(), action: open(row._id),
      }));
    },
  });
  const payments = async (filter: object, sort: Record<string, 1 | -1>, limit: number) => {
    const rows = await SellerPayout.find(filter).select('vendorId via startedBy finishedBy finishedAt createdAt').sort(sort).limit(limit).lean(), sellers = await names(rows.map((row) => row.vendorId));
    return rows.map((row) => ({ row, id: `seller-payment:${row._id}`, kind: 'seller-payment', urgent: false, reference: sellers.get(String(row.vendorId)) ?? 'Seller', action: open(row.vendorId) }));
  };
  sources['in-progress'].push({
    count: () => SellerPayout.countDocuments({ open: true }),
    list: async (limit) => (await payments({ open: true }, { createdAt: -1 }, limit)).map(({ row, ...item }) => ({
      ...item, status: 'in-progress' as const, title: 'Payment to a seller started', description: row.via === 'paystack' ? 'Paystack is sending it. Check that it arrived.' : 'Send the money, then record its transaction ID.', at: createdOf(row) ?? new Date(), handledBy: row.startedBy,
    })),
  });
  const paid = () => ({ status: 'paid' as const, finishedAt: { $gte: recent() } });
  sources.resolved.push({
    count: () => SellerPayout.countDocuments(paid()),
    list: async (limit) => (await payments(paid(), { finishedAt: -1 }, limit)).map(({ row, ...item }) => ({
      ...item, status: 'resolved' as const, title: 'Seller paid', description: 'The money was sent.', at: row.finishedAt ?? new Date(), ...(row.finishedBy && { handledBy: row.finishedBy }),
    })),
  });
}

function catalogueWork(sources: Sources) {
  // Independent sellers' published listings waiting for GreenFarm's check (the Vendors Products "Waiting for review" tab).
  const inReview = { vendorId: { $nin: [GREENFARM_VENDOR_ID, null] }, publicationStatus: 'published' as const, moderationStatus: 'pending' as const };
  sources.pending.push({
    count: () => Product.countDocuments(inReview),
    list: async (limit) => (await Product.find(inReview).select('name vendorId updatedAt').sort({ updatedAt: -1, _id: -1 }).limit(limit)
      .populate<{ vendorId: { name?: string } | null }>({ path: 'vendorId', select: 'name' }).lean())
      .map((product) => ({ id: `listing:${product._id}`, kind: 'listing', status: 'pending' as const, urgent: false, title: 'Listing waiting for review',
        description: `${product.vendorId?.name ?? 'A seller'} published it. Check it before it goes live.`, reference: product.name, at: product.updatedAt ?? new Date(),
        action: { label: 'Review listings', to: '/admin/marketplace/products?state=review' } })),
  });
  const reports = (filter: object, sort: Record<string, 1 | -1>, limit: number) => ListingReport.find(filter).select('productId reason status resolvedBy resolvedAt resolution createdAt').sort(sort).limit(limit)
    .populate<{ productId: { name?: string } | null }>({ path: 'productId', select: 'name' }).lean();
  const reported = { label: 'See reported listings', to: '/admin/marketplace/products?state=reported' };
  sources.pending.push({
    count: () => ListingReport.countDocuments({ status: 'open' as const }),
    // Read apart, so newer small reports never push a serious one off the list.
    list: async (limit) => (await Promise.all([{ $in: SERIOUS_REPORTS }, { $nin: SERIOUS_REPORTS }]
      .map((reason) => reports({ status: 'open' as const, reason }, { createdAt: -1, _id: -1 }, limit)))).flat().map((report) => ({
      id: `report:${report._id}`, kind: 'report', status: 'pending' as const, urgent: SERIOUS_REPORTS.includes(report.reason), title: 'Listing reported',
      description: `A shopper reported ${reportReasonText[report.reason]}.`, reference: report.productId?.name ?? 'Listing', at: report.createdAt ?? new Date(), action: reported,
    })),
  });
  const handled = () => ({ status: { $in: ['dismissed', 'actioned'] as ('dismissed' | 'actioned')[] }, resolvedAt: { $gte: recent() } });
  sources.resolved.push({
    count: () => ListingReport.countDocuments(handled()),
    list: async (limit) => (await reports(handled(), { resolvedAt: -1, _id: -1 }, limit)).map((report) => ({
      id: `report:${report._id}`, kind: 'report', status: 'resolved' as const, urgent: false,
      title: report.status === 'actioned' ? 'Reported listing dealt with' : 'Report dismissed', description: `Reported for ${reportReasonText[report.reason]}.`,
      reference: report.productId?.name ?? 'Listing', at: report.resolvedAt ?? new Date(), ...(report.resolvedBy && { handledBy: report.resolvedBy }),
      ...(report.resolution && { note: report.resolution }), action: reported,
    })),
  });
}

/**
 * The admin list: only the duties this operator works in.
 * @returns counts for each status, the shown status's newest items, and the operator's unread notices.
 */
export async function adminActions(admin: AdminProfile, status: TaskStatus, limit: number): Promise<ActionList> {
  const sources = none();
  if (operatorCan(admin, 'vendors:read', 'vendors:manage')) sellerApplications(sources);
  if (operatorCan(admin, 'delivery:read', 'delivery:write')) deliveryWork(sources);
  if (operatorCan(admin, 'orders:read', 'orders:write')) {
    const own = orderSources((filter) => ({ ...ownedByVendor(GREENFARM_VENDOR_ID), ...filter }), () => '/admin/orders?stage=pending&store=greenfarm', "A customer ordered from GreenFarm's own store.");
    for (const key of TASK_STATUSES) sources[key].push(...own[key]);
  }
  if (operatorCan(admin, 'finance:read', 'finance:write')) { financeWork(sources); sellerPaymentWork(sources); }
  if (operatorCan(admin, 'catalog:read', 'catalog:write')) catalogueWork(sources);
  // The same unread count as the operator's bell, with the notice types they switched off left out.
  const unread = (async () => {
    const settings = await AdminSettings.findOne({ email: admin.email }).select('preferences.notifications').lean();
    return unreadCount({ accountType: 'admin', accountId: String(admin._id), mutedTypes: mutedAdminTypes(settings?.preferences?.notifications) });
  })();
  return collect(sources, status, limit, unread);
}

// ---------- Seller ----------

type Scope = ReturnType<typeof vendorData>;
/** Products on pre-order read for the late ones: far more than any seller lists (as services/navBadges.ts). */
const PREORDER_PRODUCTS_READ = 1000;
const dayFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Accra', day: 'numeric', month: 'long' });

/**
 * One business's list, by the member's permissions.
 * @param data the business scope from vendorAuth (never a vendor named by the browser).
 * @param unread the member's unread notices for this business (vendorNotificationsController's count).
 */
export async function sellerActions(data: Scope, permissions: readonly string[], threshold: number, status: TaskStatus, limit: number, unread: Promise<number>): Promise<ActionList> {
  const sources = none();
  if (permissions.includes('orders:read')) {
    const own = orderSources((filter) => data.where(filter), (id) => `orders/${id}`, 'A customer placed an order. Confirm it so it can be packed.');
    for (const key of TASK_STATUSES) sources[key].push(...own[key]);
    // Late pre-orders: their dates live inside each option, so the business's products on pre-order are read once.
    let lateRead: Promise<ActionItem[]> | undefined;
    const readLate = async () => {
      const products = await Product.find(data.where({ 'variants.availability': 'pre-order' }, true)).select('name price stock unit variants').limit(PREORDER_PRODUCTS_READ).lean();
      const now = new Date();
      return products.flatMap((product) => optionsOf(product).flatMap((option) => {
        const preorder = preorderOf(option);
        if (!preorder || !isOverdue(preorder, now)) return [];
        const due = preorder.expectedTo ?? preorder.expectedFrom;
        return [{ id: `preorder:${product._id}:${String(option._id)}`, kind: 'preorder', status: 'pending' as const, urgent: true, title: 'Pre-order late',
          description: `Customers are waiting: the goods were expected by ${dayFormat.format(due)}. Record the goods or change the date.`,
          reference: option.label ? `${product.name} · ${option.label}` : product.name, at: new Date(due), action: { label: 'Open pre-orders', to: 'preorders' } }];
      }));
    };
    // The count and the list share one read.
    const late = () => (lateRead ??= readLate());
    sources.pending.push({ count: async () => (await late()).length, list: async (limit) => (await late()).sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit) });
  }
  if (permissions.includes('catalog:read')) {
    // One item for all stock to restock (the Stock page lists them); urgent when something is sold out.
    const onSale = { publicationStatus: { $ne: 'archived' as const } };
    const low = data.where({ ...onSale, $expr: { $and: [someOptionLow(threshold), { $not: [someOptionOut] }] } }, true);
    const out = data.where({ ...onSale, $expr: someOptionOut }, true);
    const counts = async () => Promise.all([Product.countDocuments(low), Product.countDocuments(out)]);
    sources.pending.push({
      count: async () => (((await counts()).reduce((a, b) => a + b, 0)) > 0 ? 1 : 0),
      list: async () => {
        const [lowCount, outCount] = await counts();
        if (!lowCount && !outCount) return [];
        const newest = await Product.findOne({ $or: [low, out] }).select('updatedAt').sort({ updatedAt: -1 }).lean();
        const total = lowCount + outCount;
        return [{ id: 'restock', kind: 'restock', status: 'pending' as const, urgent: outCount > 0,
          title: `${total} ${total === 1 ? 'product needs' : 'products need'} restocking`,
          description: [outCount && `${outCount} sold out`, lowCount && `${lowCount} running low`].filter(Boolean).join(', ') + '.',
          reference: 'Stock', at: newest?.updatedAt ?? new Date(), action: { label: 'Update stock', to: 'inventory?stock=restock' } }];
      },
    });
  }
  return collect(sources, status, limit, unread);
}

// ---------- Rider ----------

const riderStep: Partial<Record<DeliveryStatus, string>> = { Accepted: 'Accepted: collect it', 'Picked Up': 'Picked up: on to the customer', 'On The Way': 'On the way to the customer' };

/** The signed-in rider's own list: deliveries to accept, deliveries on the road, finished ones, and missing hand-in cash. */
export async function riderActions(partner: Types.ObjectId, status: TaskStatus, limit: number): Promise<ActionList> {
  const sources = none();
  const mine = { deliveryPartner: partner };
  const open = (id: unknown) => ({ label: 'Open delivery', to: `/delivery-partner/deliveries/${id}` });
  const read = (filter: object, sort: Record<string, 1 | -1>, limit: number) => DeliveryAssignment.find(filter).select('order status assignedAt updatedAt completedAt').sort(sort).limit(limit)
    .populate<{ order: { _id: Types.ObjectId; number?: string } | null }>({ path: 'order', select: 'number' }).lean();
  const toAccept = { ...mine, active: true, status: 'Assigned' as DeliveryStatus };
  const moving = { ...mine, active: true, status: { $in: ['Accepted', 'Picked Up', 'On The Way'] as DeliveryStatus[] } };
  const finished = () => ({ ...mine, status: { $in: ['Delivered', 'Failed Delivery'] as DeliveryStatus[] }, completedAt: { $gte: recent() } });
  sources.pending.push({
    count: () => DeliveryAssignment.countDocuments(toAccept),
    list: async (limit) => (await read(toAccept, { assignedAt: -1, _id: -1 }, limit)).map((row) => ({
      id: `delivery:${row._id}`, kind: 'delivery', status: 'pending' as const, urgent: false, title: 'New delivery to accept',
      description: 'Accept it, or decline it so it can go to another rider.', reference: row.order ? orderRef(row.order) : 'Delivery', at: row.assignedAt ?? new Date(), action: open(row._id),
    })),
  });
  const short = { partner, left: { $gt: 0 } };
  sources.pending.push({
    count: () => RiderShortage.countDocuments(short),
    list: async (limit) => (await RiderShortage.find(short).select('reason createdAt').sort({ createdAt: -1, _id: -1 }).limit(limit).lean()).map((row) => ({
      id: `shortage:${row._id}`, kind: 'shortage', status: 'pending' as const, urgent: true, title: 'Cash missing from a hand-in',
      description: `${row.reason}. Speak to the GreenFarm office about it.`, reference: 'Cash hand-in', at: createdOf(row) ?? new Date(),
    })),
  });
  sources['in-progress'].push({
    count: () => DeliveryAssignment.countDocuments(moving),
    list: async (limit) => (await read(moving, { updatedAt: -1, _id: -1 }, limit)).map((row) => ({
      id: `delivery:${row._id}`, kind: 'delivery', status: 'in-progress' as const, urgent: false, title: riderStep[row.status] ?? 'Delivery under way',
      description: 'Under way. Finish it at the customer\'s door.', reference: row.order ? orderRef(row.order) : 'Delivery', at: row.updatedAt ?? new Date(), action: open(row._id),
    })),
  });
  sources.resolved.push({
    count: () => DeliveryAssignment.countDocuments(finished()),
    list: async (limit) => (await read(finished(), { completedAt: -1, _id: -1 }, limit)).map((row) => ({
      id: `delivery:${row._id}`, kind: 'delivery', status: 'resolved' as const, urgent: false,
      title: row.status === 'Delivered' ? 'Delivered' : 'Delivery not completed', description: row.status === 'Delivered' ? 'Handed to the customer.' : 'Returned as not delivered.',
      reference: row.order ? orderRef(row.order) : 'Delivery', at: row.completedAt ?? new Date(), action: open(row._id),
    })),
  });
  return collect(sources, status, limit, unreadCount({ accountType: 'partner', accountId: String(partner) }));
}
