/**
 * Push notification settings for the signed-in account's current browser. Module: push notifications. Mounted under
 * each account's notification routes (routes/notificationRoutes.ts): /api/notifications/push (customers and seller
 * teams), /api/admin/notifications/push and /api/delivery/notifications/push, behind that account's sign-in.
 *
 * POST  /push/status       whether push is available, the public VAPID key, and this browser's state and choices
 * POST  /push/subscribe    saves this browser's subscription for the signed-in account (201 new, 200 updated)
 * PATCH /push/preferences  this browser's category choices
 * POST  /push/unsubscribe  removes this browser's subscription for the signed-in account
 * POST  /push/test         sends one test message to this browser
 *
 * The account always comes from the sign-in, never from the request, and every change is filtered by it, so nobody
 * can read, change or remove another account's devices. The browser identifies itself by its own endpoint, sent in
 * the body (not the address, which ends up in logs). Endpoints are only accepted from the known push services, since
 * the server later sends to them: an arbitrary address would make the server call any site. Subscriptions are never
 * returned. Status is a POST so the endpoint stays out of addresses, and answers are never cached.
 */
import type { Request, Response } from 'express';
import PushSubscription, { PUSH_DEVICES_PER_ACCOUNT, PUSH_SUBSCRIPTION_LIFETIME_MS } from '../models/PushSubscription.js';
import type { AccountType } from '../models/Session.js';
import { HttpError } from '../middleware/errors.js';
import { notificationIdentity } from './notificationController.js';
import { categoriesFor } from '../config/pushCategories.js';
import { pushOn, vapidPublicKey } from '../services/pushConfig.js';
import { sendTest } from '../services/pushDelivery.js';

// Chrome, Samsung Internet, Opera and other Chromium browsers (Google), Firefox (Mozilla), Safari (Apple), Edge (Microsoft).
const PUSH_SERVICES = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/,
  /^(?:[a-z0-9-]+\.)*push\.apple\.com$/, /^(?:[a-z0-9-]+\.)*notify\.windows\.com$/];

/** A browser's push endpoint on a known push service; anything else is refused. */
export function pushEndpoint(value: unknown) {
  let url: URL | null = null;
  if (typeof value === 'string' && value.length <= 2048) try { url = new URL(value); } catch { /* refused below */ }
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port || !PUSH_SERVICES.some((service) => service.test(url!.hostname)))
    throw new HttpError(400, "This browser's push service isn't supported. Try another browser, or keep using the notification bell.");
  return value as string;
}
/** The endpoint a request names, for reading or removing: any string the browser could have; never sent to. */
const ownEndpoint = (value: unknown) => {
  if (typeof value !== 'string' || !value || value.length > 2048) throw new HttpError(400, 'Say which browser this is');
  return value;
};
/** A subscription key: URL-safe Base64 of the length the Web Push standard sets. */
function subscriptionKey(value: unknown, bytes: number, first?: number) {
  const decoded = typeof value === 'string' && /^[A-Za-z0-9_-]+={0,2}$/.test(value) ? Buffer.from(value, 'base64url') : null;
  if (!decoded || decoded.length !== bytes || (first !== undefined && decoded[0] !== first)) throw new HttpError(400, 'This browser sent a subscription GreenFarm cannot use');
  return value as string;
}

/** "Chrome on Android": enough for a person to tell their devices apart; nothing else is kept from the User-Agent. */
export function deviceLabel(agent = '') {
  const browser = /Edg(?:e|A|iOS)?\//.test(agent) ? 'Edge' : /OPR\//.test(agent) ? 'Opera' : /SamsungBrowser\//.test(agent) ? 'Samsung Internet'
    : /Firefox\/|FxiOS\//.test(agent) ? 'Firefox' : /Chrome\/|CriOS\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'Browser';
  const system = /Android/.test(agent) ? 'Android' : /iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) ? 'iPad' : /Windows/.test(agent) ? 'Windows'
    : /Mac OS X|Macintosh/.test(agent) ? 'Mac' : /CrOS/.test(agent) ? 'ChromeOS' : /Linux/.test(agent) ? 'Linux' : '';
  return system ? `${browser} on ${system}` : browser;
}

type Choices = { off: string[]; promotions: boolean };
/**
 * Applies `{ key: true|false }` for this account's categories to a device's choices. An opt-in category (offers) is
 * kept as `promotions`; the others as the list of keys turned off. Unknown keys are refused.
 */
function applyChoices(account: AccountType, value: unknown, current: Choices): Choices {
  if (value === undefined) return current;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'Choose from the categories shown');
  const categories = categoriesFor(account);
  const next = { off: new Set(current.off), promotions: current.promotions };
  for (const [key, on] of Object.entries(value)) {
    const category = categories.find((item) => item.key === key);
    if (!category || typeof on !== 'boolean') throw new HttpError(400, 'Choose from the categories shown');
    if (category.optIn) next.promotions = on;
    else if (on) next.off.delete(key); else next.off.add(key);
  }
  return { off: [...next.off], promotions: next.promotions };
}

export function pushController(account: AccountType) {
  const owner = (req: Request) => { const { accountType, accountId } = notificationIdentity(req, account); return { accountType, accountId }; };
  /** The account's categories with whether each is on for this device (or would be, for a device not yet subscribed). */
  const choices = (device: Choices | null) => categoriesFor(account).map(({ key, label, description, group, optIn }) => ({
    key, label, description, group, optIn: !!optIn, on: optIn ? !!device?.promotions : !(device?.off ?? []).includes(key),
  }));
  const fresh = { off: [] as string[], promotions: false };
  const noStore = (res: Response) => res.set('Cache-Control', 'private, no-store');

  return {
    status: async (req: Request, res: Response) => {
      const endpoint = typeof req.body?.endpoint === 'string' && req.body.endpoint.length <= 2048 ? req.body.endpoint : null;
      const device = endpoint ? await PushSubscription.findOne({ ...owner(req), endpoint }).select('device off promotions expiresAt').lean() : null;
      // Still in use: keep it, at most one write a week.
      if (device && device.expiresAt.getTime() - Date.now() < PUSH_SUBSCRIPTION_LIFETIME_MS - 7 * 86_400_000)
        await PushSubscription.updateOne({ _id: device._id }, { $set: { expiresAt: new Date(Date.now() + PUSH_SUBSCRIPTION_LIFETIME_MS) } });
      noStore(res).json({ available: pushOn(), publicKey: vapidPublicKey(), subscribed: !!device, device: device?.device ?? null, categories: choices(device) });
    },

    subscribe: async (req: Request, res: Response) => {
      if (!pushOn()) throw new HttpError(503, 'Push notifications are not available right now. Your notification bell still works.');
      const subscription = req.body?.subscription;
      const endpoint = pushEndpoint(subscription?.endpoint);
      const keys = { p256dh: subscriptionKey(subscription?.keys?.p256dh, 65, 4), auth: subscriptionKey(subscription?.keys?.auth, 16) };
      const who = owner(req);
      const save = async () => {
        const existing = await PushSubscription.findOne({ endpoint, accountType: who.accountType }).select('accountId off promotions').lean();
        // Another person on this browser starts with their own, fresh choices.
        const mine = existing?.accountId === who.accountId;
        const picked = applyChoices(account, req.body?.choices, mine ? { off: existing.off, promotions: existing.promotions } : fresh);
        const saved = await PushSubscription.findOneAndUpdate({ endpoint, accountType: who.accountType }, { $set: {
          accountId: who.accountId, keys, device: deviceLabel(req.get('user-agent')), ...picked,
          failures: 0, expiresAt: new Date(Date.now() + PUSH_SUBSCRIPTION_LIFETIME_MS),
        } }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, runValidators: true }).lean();
        return { saved: saved!, created: !existing };
      };
      // Two tabs subscribing at the same moment: the second finds the first's record.
      const { saved, created } = await save().catch((error: { code?: number }) => { if (error?.code === 11000) return save(); throw error; });
      // The newest devices are kept.
      const extra = await PushSubscription.find({ accountType: who.accountType, accountId: who.accountId }).sort({ updatedAt: -1 }).skip(PUSH_DEVICES_PER_ACCOUNT).select('_id').lean();
      if (extra.length) await PushSubscription.deleteMany({ _id: { $in: extra.map(({ _id }) => _id) } });
      noStore(res).status(created ? 201 : 200).json({ message: 'Notifications are on for this device.', subscribed: true, device: saved.device, categories: choices(saved) });
    },

    preferences: async (req: Request, res: Response) => {
      const filter = { ...owner(req), endpoint: ownEndpoint(req.body?.endpoint) };
      const device = await PushSubscription.findOne(filter).select('off promotions').lean();
      if (!device) throw new HttpError(404, 'Notifications are not on for this device. Turn them on first.');
      const picked = applyChoices(account, req.body?.choices, { off: device.off, promotions: device.promotions });
      await PushSubscription.updateOne({ _id: device._id }, { $set: picked });
      noStore(res).json({ message: 'Saved for this device.', categories: choices(picked) });
    },

    unsubscribe: async (req: Request, res: Response) => {
      await PushSubscription.deleteOne({ ...owner(req), endpoint: ownEndpoint(req.body?.endpoint) });
      noStore(res).json({ message: 'Notifications are off for this device.', subscribed: false });
    },

    test: async (req: Request, res: Response) => {
      if (!pushOn()) throw new HttpError(503, 'Push notifications are not available right now.');
      const device = await PushSubscription.findOne({ ...owner(req), endpoint: ownEndpoint(req.body?.endpoint) })
        .select('accountType accountId endpoint keys off promotions lastSuccessAt failures').lean();
      if (!device) throw new HttpError(404, 'Notifications are not on for this device. Turn them on first.');
      const { outcome } = await sendTest(device as Parameters<typeof sendTest>[0]);
      if (outcome === 'gone') throw new HttpError(410, "This browser's subscription has expired. Turn notifications off and on again.");
      if (outcome === 'failed') throw new HttpError(502, "The browser's push service didn't take the message. Try again in a minute.");
      noStore(res).json({ message: 'Test notification sent. It should appear in a few seconds.' });
    },
  };
}
