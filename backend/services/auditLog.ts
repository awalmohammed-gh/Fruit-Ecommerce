/**
 * Platform audit log (Phase 14). Module: platform administration.
 * One read-only, newest-first feed of what GreenFarm's administrators did and looked at, built from the records each
 * action already writes (nothing is copied, so the log can't disagree with them):
 * - "sellers": decisions on a seller recorded in VendorActivity by an operator (created, approved, rejected, suspended,
 *   reinstated, trusted-seller changes, team access changes);
 * - "listings": listing review decisions and promotion inclusions or removals;
 * - "access": an operator opening a seller's private details, documents, orders or performance, and order actions
 *   on a seller's orders (the platform-* actions);
 * - "applications": decisions on seller applications (SellerApplication.history entries made by an admin);
 * - "administrators": administrator accounts created, changed, reset or signed out (PlatformAccessEvent). Only the
 *   super admin sees these; for anyone else the kind is refused and left out of "all".
 * - "operations" (Phase 17): everything else an administrator changed or opened outside the seller area
 *   (PlatformOperation): customer accounts, GreenFarm's own catalogue and orders, categories, storefront content,
 *   delivery partners, delivery rates and broadcasts. A customer appears by account ID only.
 * Operator records in VendorActivity are told apart from a seller team's own records by the actor: operators are
 * stored by email, seller members by their user ID.
 *
 * Paging: `before` is the time of the oldest entry already shown. Each source returns its newest `limit` entries older
 * than that; the merged page keeps every entry that shares the last entry's time, so the next page skips none.
 * Security: platform-only; the route needs activity:read. Entries carry operator emails, seller names and addresses,
 * listing names, order numbers and stated reasons; never customer details, credentials or document storage IDs.
 */
import mongoose, { type PipelineStage, type Types } from 'mongoose';
import VendorActivity from '../models/VendorActivity.js';
import SellerApplication from '../models/SellerApplication.js';
import PlatformAccessEvent from '../models/PlatformAccessEvent.js';
import PlatformOperation from '../models/PlatformOperation.js';
import AdminSettings from '../models/AdminSettings.js';
import Vendor from '../models/Vendor.js';
import Product from '../models/Product.js';
import Order from '../models/Order.js';
import { HttpError } from '../middleware/errors.js';

export const auditKinds = ['sellers', 'listings', 'access', 'applications', 'administrators', 'operations'] as const;
export type AuditKind = typeof auditKinds[number];
const ACTIONS: Record<'sellers' | 'listings' | 'access', string[]> = {
  sellers: ['created', 'status-changed', 'trust-changed', 'member-granted', 'member-revoked', 'member-updated', 'preorders-suspended', 'preorders-allowed'],
  listings: ['product-moderated', 'promotion-included', 'promotion-removed'],
  access: ['platform-vendor-inspected', 'platform-document-viewed', 'platform-vendor-orders-viewed', 'platform-vendor-performance-viewed',
    'platform-order-created', 'platform-order-inspected', 'platform-order-status', 'platform-order-rider-notice', 'platform-order-handover',
    'platform-delivery-assigned', 'platform-delivery-inspected', 'platform-delivery-completed', 'platform-order-refunded'],
};
const KIND_OF = Object.fromEntries(Object.entries(ACTIONS).flatMap(([kind, actions]) => actions.map((action) => [action, kind]))) as Record<string, AuditKind>;
export const AUDIT_PAGE = 50;
const TIE_CAP = 200;

export interface AuditEntry {
  key: string;
  at: Date;
  kind: AuditKind;
  action: string;
  actor: string;
  seller?: { _id: string; name: string; slug: string } | null;
  product?: { _id: string; name: string } | null;
  order?: { _id: string; number: string } | null;
  application?: { _id: string; reference: string; businessName: string };
  administrator?: { _id: string; email: string; fullName: string } | null;
  /** What an operation was about (kind "operations"): its kind, ID and the label saved with it. */
  subject?: { kind: string; id: string; label: string };
  status?: string;
  operationalStatus?: string;
  moderationStatus?: string;
  trusted?: boolean;
  documentKind?: string;
  reason?: string;
}

type Range = { $lt: Date } | { $eq: Date };
interface Row { key: string; at: Date; kind: AuditKind; action: string; actor: string; vendorId?: Types.ObjectId; productId?: Types.ObjectId;
  orderId?: Types.ObjectId; operatorId?: Types.ObjectId; extra: Partial<AuditEntry> }

/** Operator actions from the seller activity log. Seller members are stored by user ID, operators by email. */
async function activityRows(kinds: AuditKind[], range: Range, limit: number): Promise<Row[]> {
  const actions = kinds.flatMap((kind) => (kind in ACTIONS ? ACTIONS[kind as keyof typeof ACTIONS] : []));
  if (!actions.length) return [];
  const rows = await VendorActivity.find({ action: { $in: actions as never[] }, createdAt: range, actor: { $regex: "@" } })
    .sort({ createdAt: -1, _id: -1 }).limit(limit)
    .select('vendorId actor action targetProductId targetOrderId status operationalStatus moderationStatus trusted reason documentKind createdAt')
    .lean<{ _id: Types.ObjectId; vendorId: Types.ObjectId; actor: string; action: string; targetProductId?: Types.ObjectId; targetOrderId?: Types.ObjectId;
      status?: string; operationalStatus?: string; moderationStatus?: string; trusted?: boolean; reason?: string; documentKind?: string; createdAt: Date }[]>();
  return rows.map((row) => ({
    key: `activity:${row._id}`, at: row.createdAt, kind: KIND_OF[row.action]!, action: row.action, actor: row.actor, vendorId: row.vendorId,
    ...(row.targetProductId && { productId: row.targetProductId }), ...(row.targetOrderId && { orderId: row.targetOrderId }),
    extra: {
      ...(row.status && { status: row.status }), ...(row.operationalStatus && { operationalStatus: row.operationalStatus }),
      ...(row.moderationStatus && { moderationStatus: row.moderationStatus }), ...(row.trusted !== undefined && { trusted: row.trusted }),
      ...(row.reason && { reason: row.reason }), ...(row.documentKind && { documentKind: row.documentKind }),
    },
  }));
}

/** Admin decisions on seller applications (their history entries). */
async function applicationRows(range: Range, limit: number): Promise<Row[]> {
  const stages: PipelineStage[] = [
    { $match: { history: { $elemMatch: { actor: 'admin', at: range } } } },
    { $unwind: { path: '$history', includeArrayIndex: 'position' } },
    { $match: { 'history.actor': 'admin', 'history.at': range } },
    { $sort: { 'history.at': -1, _id: -1, position: -1 } },
    { $limit: limit },
    { $project: { reference: 1, 'business.name': 1, vendorId: 1, position: 1, history: 1 } },
  ];
  const rows = await SellerApplication.aggregate<{ _id: Types.ObjectId; reference?: string; business?: { name?: string }; vendorId?: Types.ObjectId; position: number;
    history: { action: string; actorEmail?: string; at: Date; reason?: string; documentKind?: string; to?: string } }>(stages);
  return rows.map((row) => ({
    key: `application:${row._id}:${row.position}`, at: row.history.at, kind: 'applications' as const, action: `application-${row.history.action}`,
    actor: row.history.actorEmail || 'GreenFarm admin', ...(row.vendorId && { vendorId: row.vendorId }),
    extra: {
      application: { _id: String(row._id), reference: row.reference ?? '', businessName: row.business?.name ?? '' },
      ...(row.history.to && { status: row.history.to }), ...(row.history.reason && { reason: row.history.reason }),
      ...(row.history.documentKind && { documentKind: row.history.documentKind }),
    },
  }));
}

/** Administrator account changes (super admin only). */
async function administratorRows(range: Range, limit: number): Promise<Row[]> {
  const rows = await PlatformAccessEvent.find({ createdAt: range }).sort({ createdAt: -1, _id: -1 }).limit(limit)
    .lean<{ _id: Types.ObjectId; actorEmail: string; operatorId: Types.ObjectId; action: string; createdAt: Date }[]>();
  return rows.map((row) => ({
    key: `administrator:${row._id}`, at: row.createdAt, kind: 'administrators' as const, action: `administrator-${row.action}`,
    actor: row.actorEmail, operatorId: row.operatorId, extra: {},
  }));
}

/** Platform operations outside the seller area (Phase 17). Orders and products are joined like the other sources. */
async function operationRows(range: Range, limit: number): Promise<Row[]> {
  const rows = await PlatformOperation.find({ createdAt: range }).sort({ createdAt: -1, _id: -1 }).limit(limit)
    .lean<{ _id: Types.ObjectId; actorEmail: string; action: string; subject: { kind: string; id: string; label?: string }; status?: string; reason?: string; createdAt: Date }[]>();
  const linked = (kind: string, row: typeof rows[number]) =>
    row.subject.kind === kind && mongoose.isObjectIdOrHexString(row.subject.id) ? new mongoose.Types.ObjectId(row.subject.id) : undefined;
  return rows.map((row) => {
    const orderId = linked('order', row);
    const productId = linked('product', row);
    return {
      key: `operation:${row._id}`, at: row.createdAt, kind: 'operations' as const, action: row.action, actor: row.actorEmail,
      ...(orderId && { orderId }), ...(productId && { productId }),
      extra: { subject: { kind: row.subject.kind, id: row.subject.id, label: row.subject.label ?? '' }, ...(row.status && { status: row.status }), ...(row.reason && { reason: row.reason }) },
    };
  });
}

async function rowsIn(kinds: AuditKind[], range: Range, limit: number) {
  const parts = await Promise.all([
    activityRows(kinds, range, limit),
    kinds.includes('applications') ? applicationRows(range, limit) : [],
    kinds.includes('administrators') ? administratorRows(range, limit) : [],
    kinds.includes('operations') ? operationRows(range, limit) : [],
  ]);
  return parts.flat();
}

const newestFirst = (a: Row, b: Row) => b.at.getTime() - a.at.getTime() || (a.key < b.key ? 1 : a.key > b.key ? -1 : 0);
const objectIds = (ids: (Types.ObjectId | undefined)[]) =>
  [...new Set(ids.filter(Boolean).map(String))].map((id) => new mongoose.Types.ObjectId(id));

/**
 * One page of the audit log, newest first.
 * @param query - kind (one of auditKinds, or all) and before (an ISO time from the previous page's nextBefore).
 * @param superAdmin - Whether the reader is the super admin: only they see administrator account changes.
 * @param pageSize - Entries per page (the dashboard asks for a few; the log page for AUDIT_PAGE).
 * @returns { entries, nextBefore } (nextBefore is null at the end).
 * @throws 400 for an unknown kind or cursor; 403 for the administrators kind without super admin.
 */
export async function auditLog(query: Record<string, unknown>, superAdmin: boolean, pageSize = AUDIT_PAGE) {
  const kind = typeof query.kind === 'string' && query.kind ? query.kind : 'all';
  if (kind !== 'all' && !auditKinds.includes(kind as AuditKind)) throw new HttpError(400, 'Choose a valid kind of activity');
  if (kind === 'administrators' && !superAdmin) throw new HttpError(403, 'Only the platform super admin can see administrator changes');
  const before = typeof query.before === 'string' && query.before ? new Date(query.before) : new Date(Date.now() + 1000);
  if (Number.isNaN(before.getTime())) throw new HttpError(400, "We couldn't read that page. Please reload the log.");
  const kinds = kind === 'all' ? auditKinds.filter((entry) => entry !== 'administrators' || superAdmin) : [kind as AuditKind];

  const candidates = (await rowsIn(kinds, { $lt: before }, pageSize + 1)).sort(newestFirst);
  let page = candidates.slice(0, pageSize);
  const more = candidates.length > pageSize;
  if (more) {
    const boundary = page[page.length - 1]!.at;
    const seen = new Set(page.map((row) => row.key));
    page = [...page, ...(await rowsIn(kinds, { $eq: boundary }, TIE_CAP)).filter((row) => !seen.has(row.key))].sort(newestFirst);
  }

  const [vendors, products, orders, operators] = await Promise.all([
    Vendor.find({ _id: { $in: objectIds(page.map((row) => row.vendorId)) } }).select('name slug').lean(),
    Product.find({ _id: { $in: objectIds(page.map((row) => row.productId)) } }).select('name').lean(),
    Order.find({ _id: { $in: objectIds(page.map((row) => row.orderId)) } }).select('number').lean(),
    AdminSettings.find({ _id: { $in: objectIds(page.map((row) => row.operatorId)) } }).select('email fullName').lean(),
  ]);
  const vendorOf = new Map(vendors.map((vendor) => [String(vendor._id), { _id: String(vendor._id), name: vendor.name, slug: vendor.slug }]));
  const productOf = new Map(products.map((product) => [String(product._id), { _id: String(product._id), name: product.name }]));
  const orderOf = new Map(orders.map((order) => [String(order._id), { _id: String(order._id), number: String(order.number ?? '') }]));
  const operatorOf = new Map(operators.map((operator) => [String(operator._id), { _id: String(operator._id), email: operator.email, fullName: operator.fullName ?? '' }]));

  const entries: AuditEntry[] = page.map((row) => ({
    key: row.key, at: row.at, kind: row.kind, action: row.action, actor: row.actor,
    ...(row.vendorId && { seller: vendorOf.get(String(row.vendorId)) ?? null }),
    ...(row.productId && { product: productOf.get(String(row.productId)) ?? null }),
    ...(row.orderId && { order: orderOf.get(String(row.orderId)) ?? null }),
    ...(row.operatorId && { administrator: operatorOf.get(String(row.operatorId)) ?? null }),
    ...row.extra,
  }));
  return { entries, nextBefore: more ? page[page.length - 1]!.at.toISOString() : null };
}
