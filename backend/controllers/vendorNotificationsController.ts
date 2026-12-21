/**
 * Seller notification feed (Phase 9): the notices for one seller business, read in its seller workspace.
 * Routes (routes/vendorRoutes.ts, any active member, suspended businesses included):
 *   GET   /api/vendors/:slug/notifications?before=   newest first, 20 at a time, with the unread count
 *   GET   /api/vendors/:slug/notifications/unread-count
 *   PATCH /api/vendors/:slug/notifications/:id/read
 *   PATCH /api/vendors/:slug/notifications/read-all
 *
 * Module: notifications / marketplace vendors. Dependencies: Notification, NotificationReceipt, the notification
 * service (vendorFeed, receiptLookup), vendorAuth (authorizedVendor).
 * Notices are created by services/notifications.ts (notifyVendor): new, cancelled and delivered orders, stock running
 * low or out, and GreenFarm's listing review decisions.
 *
 * Security and vendor isolation: the business and the member's permissions come only from req.vendorAccess, which
 * vendorAuth builds from the signed-in user's active membership; nothing in the URL or body selects them. vendorFeed
 * matches only notices with audience "vendor" for that business and a permission the member holds, so an order
 * notice never reaches a catalogue-only member. Read state is per person (a NotificationReceipt for the member's
 * customer account), so one member reading a notice doesn't mark it read for the rest of the team. A notice ID from
 * another business, or one the member can't see, is a 404.
 */
import mongoose from 'mongoose';
import type { Request, Response } from 'express';
import Notification from '../models/Notification.js';
import NotificationReceipt from '../models/NotificationReceipt.js';
import { receiptLookup, vendorFeed, type NotificationIdentity } from '../services/notifications.js';
import { authorizedVendor } from '../middleware/vendorAuth.js';
import { id } from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';

const PAGE = 20;
const fields = { _id: 1, title: 1, message: 1, type: 1, link: 1, createdAt: 1, sequence: 1, isRead: { $ne: ['$readAt', null] } };

/** The member's feed filter and receipt identity, from the verified membership only. */
function scope(req: Request) {
  const { id: vendorId, permissions } = authorizedVendor(req);
  const owner: NotificationIdentity = { accountType: 'customer', accountId: String(req.user._id) };
  return { filter: vendorFeed(vendorId, permissions), owner };
}

/** Unread notices for this member: visible to them and without a read receipt of theirs. */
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

export const vendorNotifications = {
  /**
   * The member's notices, newest first.
   * @param req.query.before the sequence of the last notice already shown (a positive whole number), for the next page
   * @returns { notifications: [{ _id, title, message, type, link, createdAt, sequence, isRead }], unreadCount, nextBefore }
   * Reads Notification and NotificationReceipt. Errors: 400 for a bad cursor.
   */
  list: async (req: Request, res: Response) => {
    const { filter, owner } = scope(req);
    const raw = req.query.before;
    const before = raw === undefined ? undefined : Number(raw);
    if (before !== undefined && (typeof raw !== 'string' || !Number.isSafeInteger(before) || before < 1))
      throw new HttpError(400, "We couldn't load more notifications. Please refresh the page.");
    const rows = await Notification.aggregate([
      { $match: { ...filter, ...(before !== undefined && { sequence: { $lt: before } }) } },
      { $sort: { sequence: -1 } },
      { $limit: PAGE + 1 },
      ...receiptLookup(owner), { $match: { dismissedAt: null } },
      { $project: fields },
    ]);
    const notifications = rows.slice(0, PAGE);
    res.json({
      notifications, unreadCount: await unread(req),
      nextBefore: rows.length > PAGE ? notifications.at(-1)!.sequence : null,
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
    const { filter, owner } = scope(req);
    const notice = await Notification.findOne({ ...filter, _id: id(req.params.id, 'Notification ID') }).select('_id expiresAt').lean();
    if (!notice) throw new HttpError(404, 'Notification not found');
    await NotificationReceipt.updateOne({ notification: notice._id, ...owner }, {
      $set: { readAt: new Date() }, $setOnInsert: { expiresAt: notice.expiresAt },
    }, { upsert: true });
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
};
