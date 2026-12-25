/**
 * Seller notification feed (Phase 9; the Notification Center since 2026-12-25): the notices for one seller business,
 * read in its seller workspace.
 * Routes (routes/vendorRoutes.ts, any active member, suspended businesses included):
 *   GET   /api/vendors/:slug/notifications?before=&kind=&unread=1&q=   newest first, 20 at a time, with the counts
 *   GET   /api/vendors/:slug/notifications/unread-count
 *   PATCH /api/vendors/:slug/notifications/:id/read
 *   PATCH /api/vendors/:slug/notifications/:id/unread
 *   PATCH /api/vendors/:slug/notifications/read-all
 *   PATCH /api/vendors/:slug/notifications/dismiss       { ids } (at most 100): deleted for this member only
 *
 * Module: notifications / marketplace vendors. Dependencies: Notification, NotificationReceipt, the notification
 * service (vendorFeed, receiptLookup), the inbox service (kinds, counts, search), vendorAuth (authorizedVendor).
 * Notices are created by services/notifications.ts (notifyVendor): orders, stock, listing reviews, promotions and
 * boosts, money and team changes.
 *
 * Security and vendor isolation: the business and the member's permissions come only from req.vendorAccess, which
 * vendorAuth builds from the signed-in user's active membership; nothing in the URL or body selects them. vendorFeed
 * matches only notices with audience "vendor" for that business and a permission the member holds, so an order
 * notice never reaches a catalogue-only member. Read and deleted marks are per person (a NotificationReceipt for the
 * member's customer account), so one member reading or deleting a notice changes nothing for the rest of the team.
 * A notice ID from another business, or one the member can't see, is a 404 (one at a time) or skipped (several).
 */
import mongoose from 'mongoose';
import type { Request, Response } from 'express';
import Notification from '../models/Notification.js';
import NotificationReceipt from '../models/NotificationReceipt.js';
import Vendor from '../models/Vendor.js';
import { receiptLookup, vendorFeed, type NotificationIdentity } from '../services/notifications.js';
import { inboxPage, inboxQuery, SELLER_KINDS } from '../services/notificationInbox.js';
import { agreementsToAccept } from '../services/vendorAgreements.js';
import { authorizedVendor } from '../middleware/vendorAuth.js';
import { bodyObject, id } from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';

/** The member's feed filter and receipt identity, from the verified membership only. */
function scope(req: Request) {
  const { id: vendorId, permissions } = authorizedVendor(req);
  const owner: NotificationIdentity = { accountType: 'customer', accountId: String(req.user._id) };
  return { filter: vendorFeed(vendorId, permissions), owner, vendorId, permissions };
}

/** The member's unread notices for this business (the sidebar's Notifications count). Also used by "Needs Your Attention". */
export async function unreadForMember(req: Request) {
  return unread(req);
}
async function unread(req: Request) {
  const { filter, owner } = scope(req);
  const [result] = await Notification.aggregate<{ count: number }>([
    { $match: filter }, ...receiptLookup(owner), { $match: { readAt: null, dismissedAt: null } }, { $count: 'count' },
  ]);
  return result?.count ?? 0;
}

/** One notice this member can see, or 404. */
async function visibleNotice(req: Request) {
  const { filter } = scope(req);
  const notice = await Notification.findOne({ ...filter, _id: id(req.params.id, 'Notification ID') }).select('_id expiresAt').lean();
  if (!notice) throw new HttpError(404, 'Notification not found');
  return notice;
}

/** Sets this member's own mark on one notice (read, unread). */
async function mark(req: Request, readAt: Date | null) {
  const { owner } = scope(req);
  const notice = await visibleNotice(req);
  await NotificationReceipt.updateOne({ notification: notice._id, ...owner }, {
    $set: { readAt }, $setOnInsert: { expiresAt: notice.expiresAt },
  }, { upsert: true });
}

export const vendorNotifications = {
  /**
   * The member's notices, newest first.
   * @param req.query.before the sequence of the last notice already shown (a positive whole number), for the next page
   * @param req.query.kind orders, store, earnings, promotions or system; unread=1 for unread only; q to search the words
   * @returns { notifications: [{ _id, title, message, type, link, createdAt, sequence, kind, isRead, actionRequired }],
   *   unreadCount, counts: { all, unread, kinds }, nextBefore }
   * actionRequired: the newest notice asking the owner to accept the seller agreement, while it isn't accepted (owners
   *   only). Older reminders about the same agreement are just for reading.
   * Reads Notification, NotificationReceipt and, when such a notice is on the page, the business's agreements.
   * Errors: 400 for a bad cursor, kind or search.
   */
  list: async (req: Request, res: Response) => {
    const { filter, owner, vendorId, permissions } = scope(req);
    const page = await inboxPage(filter, owner, SELLER_KINDS, inboxQuery(req, SELLER_KINDS));
    const asksToAccept = (link: string) => link.endsWith('/agreements');
    // Only the owner (payouts:write) can accept, so only they are asked to act.
    let ask: string | null = null;
    if (permissions.includes('payouts:write') && page.notices.some((notice) => asksToAccept(notice.link))) {
      const [vendor, newest] = await Promise.all([
        Vendor.findById(vendorId).select('administration.agreements').lean(),
        Notification.findOne({ ...filter, link: /\/agreements$/ }).sort({ sequence: -1 }).select('_id').lean(),
      ]);
      if (newest && agreementsToAccept(vendor?.administration?.agreements).length) ask = String(newest._id);
    }
    res.json({
      notifications: page.notices.map((notice) => ({ ...notice, actionRequired: String(notice._id) === ask })),
      unreadCount: page.counts.unread, counts: page.counts, nextBefore: page.nextBefore,
    });
  },

  /** @returns { unreadCount } for the sidebar badge. Reads only. */
  count: async (req: Request, res: Response) => {
    res.json({ unreadCount: await unread(req) });
  },

  /**
   * Marks one notice read for this member. Writes one NotificationReceipt (upsert).
   * Errors: 404 when the notice isn't one this member can see (another business, or a permission they lack).
   */
  read: async (req: Request, res: Response) => {
    await mark(req, new Date());
    res.json({ unreadCount: await unread(req) });
  },

  /** Marks one notice unread again for this member, as "Mark as unread" in the notice's menu. Errors: 404 as for read. */
  unread: async (req: Request, res: Response) => {
    await mark(req, null);
    res.json({ unreadCount: await unread(req) });
  },

  /**
   * Marks every notice this member can see as read (at most the 500 newest unread, which covers the 90-day feed).
   * Writes NotificationReceipts for this member only.
   */
  readAll: async (req: Request, res: Response) => {
    const { filter, owner } = scope(req);
    const rows = await Notification.aggregate<{ _id: mongoose.Types.ObjectId; expiresAt: Date }>([
      { $match: filter }, { $sort: { sequence: -1 } }, ...receiptLookup(owner), { $match: { readAt: null } }, { $limit: 500 },
      { $project: { _id: 1, expiresAt: 1 } },
    ]);
    const now = new Date();
    if (rows.length) await NotificationReceipt.bulkWrite(rows.map(row => ({ updateOne: {
      filter: { notification: row._id, ...owner },
      update: { $set: { readAt: now }, $setOnInsert: { expiresAt: row.expiresAt } }, upsert: true,
    } })));
    res.json({ unreadCount: await unread(req) });
  },

  /**
   * Deletes the chosen notices from this member's inbox ("Delete selected", or Delete in a notice's menu). The rest of
   * the team still has them, and every notice expires after 90 days anyway.
   * @param req.body.ids 1 to 100 notice IDs; those this member can't see are skipped
   * Writes NotificationReceipts for this member only. Errors: 400 for a missing or too long list, or a bad ID.
   */
  dismiss: async (req: Request, res: Response) => {
    const { filter, owner } = scope(req);
    bodyObject(req.body);
    const submitted: unknown = req.body.ids;
    if (!Array.isArray(submitted) || !submitted.length || submitted.length > 100) throw new HttpError(400, 'Choose between 1 and 100 notifications to delete');
    const ids = submitted.map((value: unknown) => new mongoose.Types.ObjectId(id(value, 'Notification ID')));
    const notices = await Notification.find({ ...filter, _id: { $in: ids } }).select('_id expiresAt').lean();
    const now = new Date();
    if (notices.length) await NotificationReceipt.bulkWrite(notices.map((notice) => ({ updateOne: {
      filter: { notification: notice._id, ...owner },
      update: { $set: { dismissedAt: now, readAt: now }, $setOnInsert: { expiresAt: notice.expiresAt } }, upsert: true,
    } })));
    res.json({ deleted: notices.length, unreadCount: await unread(req) });
  },
};
