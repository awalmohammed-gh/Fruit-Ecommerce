import mongoose from 'mongoose';
import type { Request, Response } from 'express';
import Notification, { NotificationCounter } from '../models/Notification.js';
import NotificationReceipt from '../models/NotificationReceipt.js';
import type { AccountType } from '../models/Session.js';
import AdminSettings from '../models/AdminSettings.js';
import { visibleNotifications, receiptLookup, unreadCount, createNotification, notificationLink, mutedAdminTypes, type NotificationIdentity } from '../services/notifications.js';
import { bodyObject, id, text } from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import { fieldName } from '../middleware/fieldName.js';
import { recordOperation } from '../models/PlatformOperation.js';
import { ADMIN_KINDS, inboxPage, inboxQuery } from '../services/notificationInbox.js';

export function notificationIdentity(req: Request, accountType: AccountType): NotificationIdentity {
  return { accountType, accountId: String(accountType === 'customer' ? req.user._id : accountType === 'admin' ? req.admin._id : req.deliveryPartner._id) };
}
const field = (req: Request, key: string) => {
  const value = req.query[key];
  if (value === undefined) return '';
  if (typeof value !== 'string') throw new HttpError(400, `${fieldName(key)} isn't valid`);
  return value;
};
function number(req: Request, key: string, fallback: number, max = Number.MAX_SAFE_INTEGER) {
  const value = Number(field(req, key) || fallback);
  if (!Number.isSafeInteger(value) || value < 0 || value > max) throw new HttpError(400, `${fieldName(key)} isn't valid`);
  return value;
}
const publicFields = { _id: 1, title: 1, message: 1, type: 1, link: 1, createdAt: 1, expiresAt: 1, sequence: 1, readAt: 1, isRead: { $ne: ['$readAt', null] } };

export function notificationController(accountType: AccountType) {
  // Each account's switched-off notification types are hidden from its own feed and unread count.
  const identity = async (req: Request): Promise<NotificationIdentity> => {
    const owner = notificationIdentity(req, accountType);
    if (accountType === 'admin') {
      const settings = await AdminSettings.findOne({ email: req.admin.email }).select('preferences.notifications').lean();
      return { ...owner, mutedTypes: mutedAdminTypes(settings?.preferences?.notifications) };
    }
    const preferences = accountType === 'customer' ? req.user.preferences?.notifications : undefined;
    const mutedTypes: string[] = [];
    if (preferences?.order === false) mutedTypes.push('order', 'payment');
    for (const key of ['account', 'promotion', 'system'] as const) if (preferences?.[key] === false) mutedTypes.push(key);
    // Off until the customer turns it on (services/followers.ts).
    if (accountType === 'customer' && preferences?.followedStores !== true) mutedTypes.push('followed-store');
    return { ...owner, mutedTypes };
  };
  const allowed = async (req: Request) => {
    const notification = await Notification.findOne({ ...visibleNotifications(await identity(req)), _id: id(req.params.id, 'Notification ID') });
    if (!notification) throw new HttpError(404, 'Notification not found');
    return notification;
  };
  const reply = async (req: Request, res: Response) => res.json({ unreadCount: await unreadCount(await identity(req)) });
  // Applies a receipt change to up to 100 submitted IDs, limited to the notices this account can see.
  const forSelected = async (req: Request, change: (now: Date) => Record<string, Date>, required = false) => {
    const owner = await identity(req);
    bodyObject(req.body);
    const submitted: unknown = req.body.ids;
    if (!Array.isArray(submitted) || submitted.length > 100 || (required && !submitted.length)) throw new HttpError(400, "We couldn't update your notifications. Please refresh the page and try again.");
    const ids = submitted.map((value: unknown) => new mongoose.Types.ObjectId(id(value, 'Notification ID')));
    const notifications = await Notification.find({ ...visibleNotifications(owner), _id: { $in: ids } }).select('_id expiresAt');
    const now = new Date();
    if (notifications.length) await NotificationReceipt.bulkWrite(notifications.map((notification) => ({ updateOne: {
      filter: { notification: notification._id, accountType: owner.accountType, accountId: owner.accountId },
      update: { $set: change(now), $setOnInsert: { expiresAt: notification.expiresAt } }, upsert: true,
    } })));
  };
  return {
    list: async (req: Request, res: Response) => {
      const owner = await identity(req);
      const incremental = req.query.since !== undefined;
      const since = number(req, 'since', 0);
      const before = number(req, 'before', Number.MAX_SAFE_INTEGER);
      const limit = number(req, 'limit', 20, 50);
      const page = number(req, 'page', 1, 10000);
      if (!limit || !page || (incremental && req.query.before !== undefined)) throw new HttpError(400, "We couldn't load more notifications. Please refresh the page and try again.");
      const watermark = (await NotificationCounter.findById('feed').lean())?.value ?? 0;
      const sequence = incremental ? { $gt: since, $lte: watermark } : { $lt: before, $lte: watermark };
      const rows = await Notification.aggregate([
        { $match: { ...visibleNotifications(owner), sequence } },
        { $sort: { sequence: incremental ? 1 : -1 } },
        ...receiptLookup(owner), { $match: { dismissedAt: null } },
        ...(incremental ? [] : [{ $skip: (page - 1) * limit }]),
        { $limit: limit + 1 }, { $project: publicFields },
      ]);
      const hasMore = rows.length > limit;
      const notifications = rows.slice(0, limit);
      // Metadata for the bounded list already in this browser synchronizes reads/dismissals in other tabs.
      const knownRaw = field(req, 'known');
      const known = knownRaw ? knownRaw.split(',') : [];
      if (known.length > 100) throw new HttpError(400, "We couldn't check your notifications. Please refresh the page and try again.");
      const knownIds = known.map((value) => new mongoose.Types.ObjectId(id(value, 'Notification ID')));
      const states = knownIds.length ? await Notification.aggregate([
        { $match: { ...visibleNotifications(owner), _id: { $in: knownIds } } }, ...receiptLookup(owner),
        { $match: { dismissedAt: null } }, { $project: { _id: 1, readAt: 1, isRead: { $ne: ['$readAt', null] } } },
      ]) : [];
      res.json({
        ownerId: owner.accountId, notifications, states,
        removedIds: known.filter((value) => !states.some((state) => String(state._id) === value)),
        unreadCount: await unreadCount(owner), hasMore,
        cursor: incremental && hasMore ? notifications[notifications.length - 1]!.sequence : watermark,
        nextBefore: notifications.length ? notifications[notifications.length - 1]!.sequence : null,
      });
    },
    count: reply,
    /**
     * Management's Notification Center inbox: GET /api/admin/notifications/inbox?before=&kind=&unread=1&q=.
     * The same notices as the bell (switched-off kinds stay hidden), with kinds, counts and search.
     * @returns { notifications: [{ _id, title, message, type, link, createdAt, sequence, kind, isRead }], unreadCount,
     *   counts: { all, unread, kinds }, nextBefore }. Errors: 400 for a bad cursor, kind or search.
     */
    inbox: async (req: Request, res: Response) => {
      const owner = await identity(req);
      const page = await inboxPage(visibleNotifications(owner) as Record<string, unknown>, owner, ADMIN_KINDS, inboxQuery(req, ADMIN_KINDS));
      res.json({ notifications: page.notices, unreadCount: page.counts.unread, counts: page.counts, nextBefore: page.nextBefore });
    },
    // "Mark as unread" in a notice's menu: only this account's own mark changes.
    unread: async (req: Request, res: Response) => {
      const notification = await allowed(req);
      const owner = await identity(req);
      await NotificationReceipt.updateOne({ notification: notification._id, accountType: owner.accountType, accountId: owner.accountId }, {
        $set: { readAt: null }, $setOnInsert: { expiresAt: notification.expiresAt },
      }, { upsert: true });
      await reply(req, res);
    },
    read: async (req: Request, res: Response) => {
      const notification = await allowed(req);
      const owner = await identity(req);
      await NotificationReceipt.updateOne({ notification: notification._id, accountType: owner.accountType, accountId: owner.accountId }, {
        $set: { readAt: new Date() }, $setOnInsert: { expiresAt: notification.expiresAt },
      }, { upsert: true });
      await reply(req, res);
    },
    // { ids }: the notices in this browser (the bell). { all: true }: everything unread (the Notification Center), at most
    // the 500 newest, which covers the 90-day feed.
    readAll: async (req: Request, res: Response) => {
      if (req.body && typeof req.body === 'object' && (req.body as { all?: unknown }).all === true) {
        const owner = await identity(req);
        const rows = await Notification.aggregate<{ _id: mongoose.Types.ObjectId; expiresAt: Date }>([
          { $match: visibleNotifications(owner) }, { $sort: { sequence: -1 } }, ...receiptLookup(owner),
          { $match: { readAt: null, dismissedAt: null } }, { $limit: 500 }, { $project: { _id: 1, expiresAt: 1 } },
        ]);
        const now = new Date();
        if (rows.length) await NotificationReceipt.bulkWrite(rows.map((row) => ({ updateOne: {
          filter: { notification: row._id, accountType: owner.accountType, accountId: owner.accountId },
          update: { $set: { readAt: now }, $setOnInsert: { expiresAt: row.expiresAt } }, upsert: true,
        } })));
      } else await forSelected(req, (now) => ({ readAt: now }));
      await reply(req, res);
    },
    // Deletes the selected notices for this account only: a broadcast stays for everyone else, and the notice
    // itself expires with the rest after 90 days. IDs the account can't see are skipped, never an error.
    dismissMany: async (req: Request, res: Response) => {
      await forSelected(req, (now) => ({ dismissedAt: now, readAt: now }), true);
      await reply(req, res);
    },
    dismiss: async (req: Request, res: Response) => {
      const notification = await allowed(req);
      const owner = await identity(req);
      await NotificationReceipt.updateOne({ notification: notification._id, accountType: owner.accountType, accountId: owner.accountId }, {
        $set: { dismissedAt: new Date(), readAt: new Date() }, $setOnInsert: { expiresAt: notification.expiresAt },
      }, { upsert: true });
      await reply(req, res);
    },
    broadcast: async (req: Request, res: Response) => {
      if (accountType !== 'admin') throw new HttpError(403, 'Only management can send broadcast notifications');
      bodyObject(req.body);
      const audience = req.body.audience;
      if (audience !== 'customers' && audience !== 'all') throw new HttpError(400, 'Choose who receives this notification: customers or everyone');
      const notification = await createNotification({
        audience, title: text(req.body, 'title', { required: true, max: 120 }),
        message: text(req.body, 'message', { required: true, max: 1000 }),
        type: text(req.body, 'type', { required: true, max: 40 }),
        link: notificationLink(text(req.body, 'link', { max: 500 })), createdBy: (await identity(req)).accountId,
      });
      await recordOperation(req.admin, 'broadcast-sent', { kind: 'broadcast', id: String(notification._id), label: notification.title }, audience);
      res.status(201).json({ message: 'Notification sent', notification: { _id: notification._id, audience, title: notification.title } });
    },
  };
}
