/**
 * Web push delivery: sends each saved in-app notice to the devices of the people it is for. Module: push notifications.
 *
 * How a notice gets here: createNotification (services/notifications.ts) calls pushWhenSaved with the notice's ID and
 * the business transaction's session. Nothing is sent while that transaction runs. When the session ends, the IDs are
 * looked up again: a notice whose transaction was rolled back (or retried) no longer exists, so only notices that were
 * really saved are pushed, and a notice is pushed once however many attempts the transaction took. The sending runs in
 * the background (services/background.ts, Vercel's waitUntil), so a slow or failing push service never holds up or
 * undoes an order, a payment or a delivery: the business change and the in-app notice are already saved.
 *
 * Who gets it follows the in-app inbox exactly: one account for a private notice (the rider named on it, so a rider a
 * delivery was taken from no longer gets its notices); for a seller notice, the business's active members holding
 * its permission; broadcasts go to customer (or all) devices, offers only to devices that opted in. A customer's or an
 * administrator's own bell switches stop the push for what they hide, and each device can turn categories off
 * (config/pushCategories.ts).
 *
 * What is sent is short and safe for a lock screen: the title, a shortened message without payment references, phone
 * numbers or codes (payment and payout notices get a general line instead), a page on this site and the notice's ID.
 * Never amounts of a payment, OTPs, tokens or anything the bell doesn't already show to that person.
 *
 * Failures: a subscription the push service reports gone (404, 410) is deleted, that device only. A busy service or
 * network error is tried once more after a second, then recorded on the device; a device that fails many times in a
 * row is removed. No queue or retry loop outlives the request: the bell stays the record, and a missed push is only
 * a missed shortcut. Large broadcasts are capped (BROADCAST_DEVICE_CAP) and sent a few at a time.
 */
import mongoose, { type ClientSession } from 'mongoose';
import { sendNotification, type PushSubscription as BrowserSubscription, type RequestOptions } from 'web-push';
import Notification from '../models/Notification.js';
import PushSubscription, { PUSH_SUBSCRIPTION_LIFETIME_MS } from '../models/PushSubscription.js';
import User from '../models/User.js';
import VendorMembership, { type VendorPermission } from '../models/VendorMembership.js';
import AdminSettings from '../models/AdminSettings.js';
import type { AccountType } from '../models/Session.js';
import { membershipPermissions } from '../middleware/vendorAuth.js';
import { categoryOf } from '../config/pushCategories.js';
import { inBackground } from './background.js';
import { pushOn } from './pushConfig.js';
import { mutedAdminTypes } from './notifications.js';

/** What the service worker receives (frontend/pwa/service-worker.js). */
export interface PushPayload { id: string; title: string; body: string; link: string; type: string }
type Device = { _id: mongoose.Types.ObjectId; accountType: AccountType; accountId: string; endpoint: string; keys: { p256dh: string; auth: string };
  off: string[]; promotions: boolean; lastSuccessAt: Date | null; failures: number };
type Notice = { _id: mongoose.Types.ObjectId; audience: string; vendorId?: mongoose.Types.ObjectId | null; permission?: string | null; recipient?: string | null;
  recipientAccount?: string | null; title: string; message: string; type: string; link?: string | null };
export type Outcome = 'sent' | 'gone' | 'failed';

/** At most this many devices get one broadcast (newest first); the rest still see it in their bell. */
export const BROADCAST_DEVICE_CAP = 5000;
/** Sends at once, so a broadcast doesn't open thousands of connections from one function. */
const AT_ONCE = 10;
/** A device whose push service refused this many times in a row (without a success) is removed. */
const MAX_FAILURES = 15;
/** lastSuccessAt is written at most this often per device, so a busy device doesn't cost a write per notice. */
const SUCCESS_WRITE_EVERY_MS = 60 * 60_000;
const DEVICE_FIELDS = 'accountType accountId endpoint keys off promotions lastSuccessAt failures';

// ---------- The lock-screen text ----------

/** Notices about money: the lock screen gets a general line, the details stay in the app behind the sign-in. */
const PRIVATE_LINES: Record<string, string> = {
  payment: 'A payment update is waiting for you in GreenFarm.',
  'vendor-money': 'A payout update is waiting for you in GreenFarm.',
  'system-alert': 'An alert needs your attention in GreenFarm.',
  security: 'A security notice about your account is waiting in GreenFarm.',
};
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
/** Takes out payment references, what was paid, phone numbers and codes, which are fine behind a sign-in but not on a lock screen. */
export function lockScreenSafe(text: string) {
  return text
    .replace(/\s*\((?:[A-Za-z]+ )?reference [^)]*\)/gi, '')
    .replace(/\b(paid) GH₵\d[\d,]*(?:\.\d+)?/gi, '$1')
    .replace(/\b(?:reference|ref\.?|code|otp|pin)\s*[:#]?\s*(?=[A-Za-z-]*\d)[A-Za-z0-9-]{4,}/gi, '')
    .replace(/\+?\d[\d\s-]{7,}\d/g, '…')
    .replace(/\s{2,}/g, ' ').replace(/\s+([.,)])/g, '$1').trim();
}
/** Only a page on this site; anything else opens the home page. (Links are already checked when a notice is made.) */
const safeLink = (link?: string | null) => (link && /^\/(?!\/)/.test(link) && !/[\\\s]/.test(link) ? link : '/');

export function payloadOf(notice: Pick<Notice, '_id' | 'title' | 'message' | 'type' | 'link'>): PushPayload {
  return {
    id: String(notice._id), type: notice.type, link: safeLink(notice.link),
    title: clip(lockScreenSafe(notice.title) || 'GreenFarm', 80),
    body: clip(PRIVATE_LINES[notice.type] ?? lockScreenSafe(notice.message), 160),
  };
}

/** Riders' work and new orders can't wait; a delivery offer is useless after a few hours. */
function optionsFor(notice: Pick<Notice, '_id' | 'type' | 'recipientAccount'>): RequestOptions {
  const urgent = notice.recipientAccount === 'partner' || notice.type === 'new-order' || notice.type === 'vendor-order';
  return { TTL: notice.recipientAccount === 'partner' ? 4 * 3600 : 24 * 3600, urgency: urgent ? 'high' : 'normal', topic: String(notice._id), timeout: 10_000 };
}

// ---------- Sending ----------

let send: (subscription: BrowserSubscription, payload: string, options: RequestOptions) => Promise<unknown> = sendNotification;
/** Tests only: a stand-in push service. Null puts the real one back. */
export function usePushSender(sender: typeof send | null) { send = sender ?? sendNotification; }

const statusOf = (error: unknown) => (typeof (error as { statusCode?: unknown })?.statusCode === 'number' ? (error as { statusCode: number }).statusCode : null);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One message to one device: once more after a second if the push service was busy or unreachable. */
async function deliverTo(device: Device, payload: PushPayload, options: RequestOptions): Promise<{ outcome: Outcome; status: number | null }> {
  const body = JSON.stringify(payload);
  for (let attempt = 0; ; attempt += 1) {
    try {
      await send({ endpoint: device.endpoint, keys: device.keys }, body, options);
      return { outcome: 'sent', status: null };
    } catch (error) {
      const status = statusOf(error);
      if (status === 404 || status === 410) return { outcome: 'gone', status };
      if (attempt === 0 && (status === null || status === 429 || status >= 500)) { await pause(1000); continue; }
      return { outcome: 'failed', status };
    }
  }
}

/** Writes what happened, in one round trip, and only what changed. */
async function record(results: { device: Device; outcome: Outcome }[]) {
  const now = new Date();
  type Write = Parameters<typeof PushSubscription.bulkWrite>[0][number];
  const writes = results.flatMap(({ device, outcome }): Write[] => {
    const filter = { _id: device._id };
    if (outcome === 'gone') return [{ deleteOne: { filter } }];
    if (outcome === 'failed') return [{ updateOne: { filter, update: { $set: { lastFailureAt: now }, $inc: { failures: 1 } } } }];
    if (device.failures === 0 && device.lastSuccessAt && now.getTime() - new Date(device.lastSuccessAt).getTime() < SUCCESS_WRITE_EVERY_MS) return [];
    return [{ updateOne: { filter, update: { $set: { lastSuccessAt: now, failures: 0, expiresAt: new Date(now.getTime() + PUSH_SUBSCRIPTION_LIFETIME_MS) } } } }];
  });
  if (writes.length) await PushSubscription.bulkWrite(writes, { ordered: false });
  const failed = results.filter(({ outcome }) => outcome === 'failed');
  if (failed.length) await PushSubscription.deleteMany({ _id: { $in: failed.map(({ device }) => device._id) }, failures: { $gte: MAX_FAILURES } });
}

/** Runs `work` for every item, AT_ONCE at a time. */
async function fewAtATime<T, R>(items: T[], work: (item: T) => Promise<R>) {
  const results: R[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => {
    while (next < items.length) { const index = next++; results[index] = await work(items[index]!); }
  }));
  return results;
}

// ---------- Who gets what ----------

const objectIds = (ids: Iterable<string>) => [...ids].filter((id) => mongoose.isValidObjectId(id)).map((id) => new mongoose.Types.ObjectId(id));

/** The notice types each customer's own bell switches hide (the same rule as controllers/notificationController.ts). */
async function customerMutes(ids: Set<string>) {
  const mutes = new Map<string, Set<string>>();
  if (!ids.size) return mutes;
  const users = await User.find({ _id: { $in: objectIds(ids) } }).select('preferences.notifications').lean();
  for (const user of users) {
    const preferences = (user as { preferences?: { notifications?: Record<string, boolean> } }).preferences?.notifications;
    const muted = new Set<string>();
    if (preferences?.order === false) { muted.add('order'); muted.add('payment'); }
    for (const key of ['account', 'promotion', 'system']) if (preferences?.[key] === false) muted.add(key);
    // New products from followed stores: off until the customer turns it on (services/followers.ts).
    if (preferences?.followedStores !== true) muted.add('followed-store');
    mutes.set(String(user._id), muted);
  }
  return mutes;
}

/**
 * The notice types each administrator's own switches hide (Settings → Notifications Settings), by account ID: "admin" for
 * the super admin, whose settings are the ones lowStockThreshold reads, and a staff member's own ID.
 */
async function adminMutes(ids: Set<string>) {
  const mutes = new Map<string, Set<string>>();
  const staff = objectIds(ids);
  const [owner, others] = await Promise.all([
    ids.has('admin') ? AdminSettings.findOne({ managed: { $exists: false } }).sort({ lastLoginAt: -1 }).select('preferences.notifications').lean() : null,
    staff.length ? AdminSettings.find({ _id: { $in: staff } }).select('preferences.notifications').lean() : [],
  ]);
  if (owner) mutes.set('admin', new Set(mutedAdminTypes(owner.preferences?.notifications)));
  for (const account of others) mutes.set(String(account._id), new Set(mutedAdminTypes(account.preferences?.notifications)));
  return mutes;
}

/** Whether this device wants this notice: not turned off here, offers only with consent, not hidden by the bell. */
function wants(device: Device, notice: Notice, bellMutes: Set<string> | undefined) {
  const category = categoryOf(device.accountType, notice.type);
  if (category?.optIn && !device.promotions) return false;
  if (category && device.off.includes(category.key)) return false;
  return !bellMutes?.has(notice.type);
}

/** Every device each notice goes to: a few queries for the whole batch, never one per person. */
async function devicesFor(notices: Notice[]) {
  // Seller notices: the business's active members who hold the notice's permission.
  const vendorIds = [...new Set(notices.filter((notice) => notice.audience === 'vendor' && notice.vendorId).map((notice) => String(notice.vendorId)))];
  const members = vendorIds.length
    ? await VendorMembership.find({ vendorId: { $in: objectIds(vendorIds) }, active: true }).select('vendorId userId role permissions').lean() : [];
  const membersOf = (notice: Notice) => members.filter((member) => String(member.vendorId) === String(notice.vendorId)
    && (!notice.permission || membershipPermissions(member as { role?: string; permissions?: string[] }).includes(notice.permission as VendorPermission)))
    .map((member) => String(member.userId));

  const accounts: Record<AccountType, Set<string>> = { customer: new Set(), admin: new Set(), partner: new Set() };
  const wanted = new Map<Notice, { accountType: AccountType; ids: Set<string> } | 'broadcast'>();
  for (const notice of notices) {
    if (notice.audience === 'individual' && notice.recipient && notice.recipientAccount) {
      const accountType = notice.recipientAccount as AccountType;
      accounts[accountType].add(notice.recipient);
      wanted.set(notice, { accountType, ids: new Set([notice.recipient]) });
    } else if (notice.audience === 'vendor') {
      const ids = new Set(membersOf(notice));
      ids.forEach((id) => accounts.customer.add(id));
      wanted.set(notice, { accountType: 'customer', ids });
    } else if (notice.audience === 'customers' || notice.audience === 'all') wanted.set(notice, 'broadcast');
  }

  const found: Device[] = [];
  for (const accountType of Object.keys(accounts) as AccountType[])
    if (accounts[accountType].size)
      found.push(...await PushSubscription.find({ accountType, accountId: { $in: [...accounts[accountType]] } }).select(DEVICE_FIELDS).lean() as Device[]);
  const broadcasts = new Map<Notice, Device[]>();
  for (const notice of notices) if (wanted.get(notice) === 'broadcast') {
    const filter = { ...(notice.audience === 'customers' && { accountType: 'customer' as const }), ...(categoryOf('customer', notice.type)?.optIn && { promotions: true }) };
    broadcasts.set(notice, await PushSubscription.find(filter).sort({ updatedAt: -1 }).limit(BROADCAST_DEVICE_CAP).select(DEVICE_FIELDS).lean() as Device[]);
  }

  // The bell switches of the customers and administrators involved (seller notices don't follow a customer's own switches).
  const devices = [...found, ...[...broadcasts.values()].flat()];
  const owners = (accountType: AccountType) => new Set(devices.filter((device) => device.accountType === accountType).map((device) => device.accountId));
  const [customerMuted, adminMuted] = await Promise.all([customerMutes(owners('customer')), adminMutes(owners('admin'))]);
  const bellMutes = (device: Device, notice: Notice) => (notice.audience === 'vendor' ? undefined
    : device.accountType === 'customer' ? customerMuted.get(device.accountId) : device.accountType === 'admin' ? adminMuted.get(device.accountId) : undefined);

  const sends: { device: Device; notice: Notice }[] = [];
  for (const notice of notices) {
    const target = wanted.get(notice);
    if (!target) continue;
    const candidates = target === 'broadcast' ? broadcasts.get(notice) ?? []
      : found.filter((device) => device.accountType === target.accountType && target.ids.has(device.accountId));
    const seen = new Set<string>();
    for (const device of candidates) {
      // One message per browser, even if an account appears twice (a member of two teams told the same thing).
      if (seen.has(device.endpoint) || !wants(device, notice, bellMutes(device, notice))) continue;
      seen.add(device.endpoint);
      sends.push({ device, notice });
    }
  }
  return sends;
}

/** Looks the notices up (only saved ones exist), finds their devices, sends, and records the outcomes. */
export async function deliverNotices(ids: string[]) {
  if (!pushOn() || !ids.length) return { sent: 0, gone: 0, failed: 0 };
  const notices = await Notification.find({ _id: { $in: objectIds(ids) } })
    .select('audience vendorId permission recipient recipientAccount title message type link').lean() as Notice[];
  if (!notices.length) return { sent: 0, gone: 0, failed: 0 };
  const sends = await devicesFor(notices);
  const results = await fewAtATime(sends, async ({ device, notice }) => ({ device, ...await deliverTo(device, payloadOf(notice), optionsFor(notice)) }));
  // Several notices to one device in one batch: one record of how it went (the last outcome).
  const byDevice = new Map(results.map((result) => [String(result.device._id), result]));
  await record([...byDevice.values()]);
  const count = (outcome: Outcome) => results.filter((result) => result.outcome === outcome).length;
  const failed = results.filter((result) => result.outcome === 'failed');
  if (failed.length) console.warn(`Push notifications: ${failed.length} of ${results.length} could not be delivered (push service answered ${[...new Set(failed.map(({ status }) => status ?? 'no answer'))].join(', ')}).`);
  return { sent: count('sent'), gone: count('gone'), failed: failed.length };
}

/** A test message to one device the account owns (controllers/pushController.ts). */
export async function sendTest(device: Device) {
  const result = await deliverTo(device, {
    id: 'test', type: 'test', link: '/', title: 'GreenFarm notifications are on',
    body: 'This is how GreenFarm notices will appear on this device.',
  }, { TTL: 600, urgency: 'normal', timeout: 10_000 });
  await record([{ device, outcome: result.outcome }]);
  return result;
}

// ---------- After the transaction ----------

const waiting = new WeakMap<ClientSession, Set<string>>();
const inFlight = new Set<Promise<unknown>>();
function later(ids: string[]) {
  const work = inBackground('Push notifications', () => deliverNotices(ids));
  inFlight.add(work);
  void work.finally(() => inFlight.delete(work));
}

/**
 * Pushes notice `id` once it is saved: right away without a session (the notice had its own transaction, already
 * committed), otherwise when `session` ends, so a rolled-back notice is never sent. Does nothing while push is off.
 */
export function pushWhenSaved(id: unknown, session?: ClientSession | null) {
  if (!pushOn()) return;
  if (!session) { later([String(id)]); return; }
  let ids = waiting.get(session);
  if (!ids) {
    const batch = new Set<string>();
    waiting.set(session, batch);
    session.once('ended', () => { waiting.delete(session); later([...batch]); });
    ids = batch;
  }
  ids.add(String(id));
}

/** Tests and the walk-through: resolves when the pushes started so far have finished. */
export async function pushIdle() { while (inFlight.size) await Promise.all([...inFlight]); }
