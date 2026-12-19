import type { Request, RequestHandler, Response } from 'express';
import RateLimit from '../models/RateLimit.js';
import type { RequestLimit } from '../config/rateLimits.js';
import { HttpError } from './errors.js';
import { securityLog } from '../services/securityLog.js';

const WINDOW_MS = 15 * 60_000;

/**
 * Fixed-window counters stored in MongoDB (see models/RateLimit.ts), so restarts don't reset them and
 * several API instances share them. Every limiter has its own name, so each sign-in endpoint has its own
 * budget and failed logins never use up a shopper's sign-up attempts.
 */
class Counter {
  constructor(private name: string, private max: number, private windowMs = WINDOW_MS) {}
  private key(id: string) { return `${this.name}:${id}`; }

  /** Counts one more, starting a new window when the last one has ended. Returns the count and when it resets. */
  async add(id: string): Promise<{ count: number; expiresAt: Date }> {
    const now = new Date();
    const fresh = new Date(now.getTime() + this.windowMs);
    const live = { $gt: ['$expiresAt', now] };
    // One atomic update: add one inside a live window, otherwise start again at 1.
    const update = [{ $set: {
      count: { $cond: [live, { $add: ['$count', 1] }, 1] },
      expiresAt: { $cond: [live, '$expiresAt', fresh] },
    } }];
    for (let attempt = 0; ; attempt++) {
      try {
        const entry = await RateLimit.collection.findOneAndUpdate({ key: this.key(id) }, update, { upsert: true, returnDocument: 'after' });
        return { count: entry!.count as number, expiresAt: entry!.expiresAt as Date };
      } catch (error) {
        // Two first requests at once: one creates the counter, the other retries and counts on it.
        if ((error as { code?: number }).code !== 11000 || attempt > 0) throw error;
      }
    }
  }
  /** Seconds until `id` may try again; 0 while it is under the limit. */
  async waitFor(id: string) {
    const entry = await RateLimit.findOne({ key: this.key(id), expiresAt: { $gt: new Date() } }).lean();
    return entry && entry.count >= this.max ? Math.ceil((entry.expiresAt.getTime() - Date.now()) / 1000) : 0;
  }
  async clear(id: string) { await RateLimit.deleteOne({ key: this.key(id) }); }
  /** Clears every counter whose id starts with `prefix`, e.g. one account's counters from every address. */
  async clearStartingWith(prefix: string) {
    await RateLimit.deleteMany({ key: { $regex: `^${escapeRegex(this.key(prefix))}` } });
  }
}
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function tooMany(res: Response, seconds: number, message: string) {
  res.set('Retry-After', String(Math.max(1, seconds)));
  return new HttpError(429, message);
}

const secondsLeft = (expiresAt: Date) => Math.ceil((expiresAt.getTime() - Date.now()) / 1000);
const tryAgainIn = (seconds: number) => {
  const minutes = Math.ceil(seconds / 60);
  return seconds < 60 ? 'Too many requests. Please wait a moment and try again.' : `Too many requests. Please try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`;
};

/**
 * At most `max` requests per IP address every `windowMs` (15 minutes unless given), for the endpoint `name`.
 * Behind a proxy, set TRUST_PROXY so the address is the visitor's rather than the proxy's.
 */
export function perIp(name: string, max: number, windowMs = WINDOW_MS, message = 'Too many attempts. Please try again later.'): RequestHandler {
  const counter = new Counter(`ip:${name}`, max, windowMs);
  return async (req, res, next) => {
    const entry = await counter.add(req.ip || 'unknown');
    if (entry.count > max) throw tooMany(res, secondsLeft(entry.expiresAt), message);
    next();
  };
}
/** perIp with a limit from config/rateLimits.ts, for endpoints that aren't sign-ins. */
export const ipLimit = (name: string, { max, windowMs }: RequestLimit): RequestHandler =>
  perIp(name, max, windowMs, 'Too many requests. Please try again later.');

/**
 * At most `limit.max` requests every `limit.windowMs` from one signed-in account (customer, delivery partner
 * or admin), however many addresses it uses. Goes after the endpoint's sign-in middleware.
 */
export function perAccount(name: string, { max, windowMs }: RequestLimit): RequestHandler {
  const counter = new Counter(`account:${name}`, max, windowMs);
  return async (req, res, next) => {
    // Optional chaining: only the account this endpoint's sign-in middleware set is present.
    const account = req.user?._id ?? req.deliveryPartner?._id ?? req.admin?._id;
    if (!account) throw new Error(`perAccount('${name}') must run after a sign-in middleware`);
    const entry = await counter.add(String(account));
    if (entry.count > max) {
      const seconds = secondsLeft(entry.expiresAt);
      throw tooMany(res, seconds, tryAgainIn(seconds));
    }
    next();
  };
}

/**
 * At most `limit.max` requests every `limit.windowMs` for one seller business, counted across its whole team
 * (Phase 18), so a seller with many staff accounts or scripts can't crowd out other sellers. Goes after vendorAuth,
 * which resolves the business (req.vendorAccess). Use it beside perAccount, which keeps each person's own budget.
 */
export function perVendor(name: string, { max, windowMs }: RequestLimit): RequestHandler {
  const counter = new Counter(`vendor:${name}`, max, windowMs);
  return async (req, res, next) => {
    const vendor = req.vendorAccess?.id;
    if (!vendor) throw new Error(`perVendor('${name}') must run after vendorAuth`);
    const entry = await counter.add(String(vendor));
    if (entry.count > max) {
      const seconds = secondsLeft(entry.expiresAt);
      const minutes = Math.ceil(seconds / 60);
      const wait = seconds < 60 ? 'Please wait a moment' : `Please try again in ${minutes} minute${minutes === 1 ? '' : 's'}`;
      throw tooMany(res, seconds, `Your business's team has sent a lot of requests in a short time. ${wait} and try again.`);
    }
    next();
  };
}

/**
 * A quiet allowance: counts each call for `id` and says whether it is still within `limit`. For limits that
 * must not answer differently when reached, e.g. reset emails to an address, where a 429 would tell a stranger
 * something about that address.
 */
export function allowance(name: string, { max, windowMs }: RequestLimit) {
  const counter = new Counter(`quota:${name}`, max, windowMs);
  return async (id: string) => (await counter.add(id)).count <= max;
}

/**
 * Failed attempts against one thing (an account's email, a delivery's code), however many addresses they
 * come from. After `max` failures in 15 minutes it is locked until the window ends; a success clears it.
 */
export function failureLock(name: string, max: number, message: (minutes: number) => string) {
  const counter = new Counter(`fail:${name}`, max);
  return {
    async check(res: Response, id: string) {
      const seconds = await counter.waitFor(id);
      if (seconds) throw tooMany(res, seconds, message(Math.ceil(seconds / 60)));
    },
    fail: async (id: string) => { await counter.add(id); },
    clear: (id: string) => counter.clear(id),
  };
}
const signInMessage = (minutes: number) => `Too many failed sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`;
export const signInLock = (name: string, max: number) => failureLock(name, max, signInMessage);

/**
 * Failed sign-ins to one account, counted twice:
 *   - from one address (`perAddress`, e.g. 5): stops one person guessing, and locks only that address, so a
 *     stranger who knows the email can't lock the real owner out (the admin has no reset link to get back in);
 *   - from everywhere (`perAccount`, e.g. 50): stops guessing spread over many addresses.
 * A success clears this address's count and the account's; a password reset clears the account from every address.
 */
export function signInGuard(name: string, perAddress: number, perAccount: number) {
  const nearby = new Counter(`fail:${name}:address`, perAddress);
  const everywhere = new Counter(`fail:${name}:account`, perAccount);
  const here = (req: Request, account: string) => `${account}@${req.ip || 'unknown'}`;
  return {
    async check(req: Request, res: Response, account: string) {
      const seconds = Math.max(await nearby.waitFor(here(req, account)), await everywhere.waitFor(account));
      if (seconds) throw tooMany(res, seconds, signInMessage(Math.ceil(seconds / 60)));
    },
    /** Records a failed sign-in. Says whether this very failure locked the address or the whole account. */
    fail: async (req: Request, account: string) => {
      // account is "customer:email", "admin:email" or "partner:email"; the email is logged only as a fingerprint.
      const split = account.indexOf(':');
      securityLog(req, 'sign-in-failed', { account: account.slice(0, split), subject: account.slice(split + 1) });
      const [address, all] = await Promise.all([nearby.add(here(req, account)), everywhere.add(account)]);
      return { addressLocked: address.count === perAddress, accountLocked: all.count === perAccount };
    },
    clear: async (req: Request, account: string) => { await Promise.all([nearby.clear(here(req, account)), everywhere.clear(account)]); },
    clearEverywhere: async (account: string) => { await Promise.all([nearby.clearStartingWith(`${account}@`), everywhere.clear(account)]); },
  };
}
