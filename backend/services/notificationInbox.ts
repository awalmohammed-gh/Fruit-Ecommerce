/**
 * The Notification Center's inbox, for the seller workspace and for management. Module: notifications.
 * It adds kinds (Orders, Store, Earnings…), counts, search and an unread filter on top of the feeds that already decide
 * who may see what: vendorFeed for a seller team member, visibleNotifications for an administrator. It never widens a
 * feed: every filter here is added to it, never put in its place.
 *
 * Kinds are worked out from the notice's type (and, for the seller agreement, its page), in the database, so the
 * filter, the counts and each notice's label always agree. A notice of a type no kind lists is "system".
 * Used by controllers/vendorNotificationsController.ts (seller) and controllers/notificationController.ts (admin inbox).
 */
import type { Request } from 'express';
import type { PipelineStage } from 'mongoose';
import Notification from '../models/Notification.js';
import { receiptLookup, type NotificationIdentity } from './notifications.js';
import { HttpError } from '../middleware/errors.js';

/** One kind: its key and the aggregation expression that is true for its notices. */
export interface InboxKind { key: string; when: Record<string, unknown> }

const typeIn = (types: readonly string[]) => ({ $in: ['$type', types] });
// "Please read the new seller agreement" is a money notice that opens the agreements page: it is GreenFarm's, not earnings.
const opensAgreements = { $regexMatch: { input: { $ifNull: ['$link', ''] }, regex: /\/agreements$/ } };

export const SELLER_KINDS: readonly InboxKind[] = [
  { key: 'orders', when: typeIn(['vendor-order']) },
  { key: 'store', when: typeIn(['vendor-stock', 'vendor-listing', 'vendor-team']) },
  { key: 'earnings', when: { $and: [typeIn(['vendor-money']), { $not: [opensAgreements] }] } },
  { key: 'promotions', when: typeIn(['vendor-promotion']) },
];

export const ADMIN_KINDS: readonly InboxKind[] = [
  { key: 'orders', when: typeIn(['new-order', 'order']) },
  { key: 'deliveries', when: typeIn(['delivery-failed', 'delivery-application']) },
  { key: 'stock', when: typeIn(['low-stock']) },
  { key: 'sellers', when: typeIn(['vendor-application']) },
  { key: 'alerts', when: typeIn(['system-alert', 'payment']) },
];

const OTHER = 'system';
/** The newest notices counted and searched. 90 days of notices stay far below this today; it keeps one request bounded. */
export const INBOX_SCAN = 5000;
export const INBOX_PAGE = 20;
const SEARCH_MAX = 80;

export interface InboxQuery { kind: string | null; unread: boolean; search: string; before: number | null }

const single = (req: Request, key: string) => {
  const value = req.query[key];
  if (value === undefined || value === '') return '';
  if (typeof value !== 'string') throw new HttpError(400, "We couldn't load your notifications. Please refresh the page.");
  return value;
};

/**
 * Reads ?kind, ?unread, ?q and ?before. Errors: 400 for an unknown kind, a cursor that isn't a positive whole number,
 * or a search longer than 80 characters.
 */
export function inboxQuery(req: Request, kinds: readonly InboxKind[]): InboxQuery {
  const kind = single(req, 'kind');
  if (kind && kind !== OTHER && !kinds.some((entry) => entry.key === kind)) throw new HttpError(400, "That kind of notification doesn't exist");
  const rawBefore = single(req, 'before');
  const before = rawBefore ? Number(rawBefore) : null;
  if (before !== null && (!Number.isSafeInteger(before) || before < 1)) throw new HttpError(400, "We couldn't load more notifications. Please refresh the page.");
  const search = single(req, 'q').trim();
  if (search.length > SEARCH_MAX) throw new HttpError(400, `Search with at most ${SEARCH_MAX} characters`);
  const unread = single(req, 'unread');
  return { kind: kind || null, unread: unread === '1' || unread === 'true', search, before };
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const kindOf = (kinds: readonly InboxKind[]) => ({ $switch: { branches: kinds.map(({ key, when }) => ({ case: when, then: key })), default: OTHER } });

export interface InboxNotice {
  _id: unknown; title: string; message: string; type: string; link: string; createdAt: Date; sequence: number; kind: string; isRead: boolean;
}
export interface InboxCounts { all: number; unread: number; kinds: Record<string, { total: number; unread: number }> }

/**
 * One page of the inbox and the counts for the chips.
 * @param feed the account's own feed filter (vendorFeed or visibleNotifications): nothing outside it is ever read
 * @param owner whose read and deleted marks apply
 * @returns notices (newest first, at most INBOX_PAGE), counts over everything not deleted (whatever the filter), and
 *   nextBefore (the cursor for the next page, or null)
 * Reads Notification and NotificationReceipt only.
 */
export async function inboxPage(feed: Record<string, unknown>, owner: NotificationIdentity, kinds: readonly InboxKind[], query: InboxQuery) {
  const pattern = query.search ? new RegExp(escapeRegex(query.search), 'i') : null;
  const shown = {
    ...(query.kind && { kind: query.kind }),
    ...(query.unread && { readAt: null }),
    ...(pattern && { $or: [{ title: pattern }, { message: pattern }] }),
    ...(query.before !== null && { sequence: { $lt: query.before } }),
  };
  const pipeline: PipelineStage[] = [
    { $match: feed }, { $sort: { sequence: -1 } }, { $limit: INBOX_SCAN },
    ...receiptLookup(owner), { $match: { dismissedAt: null } },
    { $set: { kind: kindOf(kinds) } },
    { $facet: {
      rows: [
        { $match: shown }, { $sort: { sequence: -1 } }, { $limit: INBOX_PAGE + 1 },
        { $project: { _id: 1, title: 1, message: 1, type: 1, link: 1, createdAt: 1, sequence: 1, kind: 1, isRead: { $ne: ['$readAt', null] } } },
      ],
      counts: [{ $group: { _id: '$kind', total: { $sum: 1 }, unread: { $sum: { $cond: [{ $eq: ['$readAt', null] }, 1, 0] } } } }],
    } },
  ];
  const [result] = await Notification.aggregate<{ rows: InboxNotice[]; counts: { _id: string; total: number; unread: number }[] }>(pipeline);
  const rows = result?.rows ?? [];
  const notices = rows.slice(0, INBOX_PAGE);
  const counts: InboxCounts = { all: 0, unread: 0, kinds: Object.fromEntries([...kinds.map(({ key }) => key), OTHER].map((key) => [key, { total: 0, unread: 0 }])) };
  for (const row of result?.counts ?? []) {
    counts.all += row.total;
    counts.unread += row.unread;
    counts.kinds[row._id] = { total: row.total, unread: row.unread };
  }
  return { notices, counts, nextBefore: rows.length > INBOX_PAGE ? notices.at(-1)!.sequence : null };
}
