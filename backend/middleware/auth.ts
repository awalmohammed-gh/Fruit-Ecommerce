/**
 * Authentication for all three account types: session creation, cookie handling and the customerAuth,
 * adminAuth and deliveryPartnerAuth guards that the routes use. Module: authentication.
 * Depends on the Session, User, DeliveryPartner and AdminSettings models.
 * Admin sign-in covers two kinds of platform operator: the super admin configured in the environment, and
 * platform admins the super admin creates (AdminSettings records with a `managed` section). Their
 * permissions are attached to req.admin here and enforced by middleware/platformAuth.ts.
 * Vendor access is not decided here: customerAuth identifies the user, then middleware/vendorAuth.ts checks
 * their vendor membership. Full design notes follow the imports.
 */
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { CookieOptions, Request, RequestHandler, Response } from 'express';
import User, { type UserDocument } from '../models/User.js';
import DeliveryPartner, { type DeliveryPartnerDocument } from '../models/DeliveryPartner.js';
import Session, { type AccountType } from '../models/Session.js';
import PushSubscription from '../models/PushSubscription.js';
import bcrypt from 'bcryptjs';
import AdminSettings, { type AdminSettingsData, type AdminSettingsDocument } from '../models/AdminSettings.js';
import { isPlatformPermission, platformPermissions, twoStepPermissions } from '../config/platformPermissions.js';
// twoStep.ts imports from this file too; each uses the other only inside functions, so the circle is safe.
import { twoStepOn } from '../services/twoStep.js';
import { HttpError, NOT_FOUND_MESSAGE } from './errors.js';
import type { AppConfig } from '../types.js';

/**
 * Sign-in
 *
 * Each account type has its own JWT in its own HTTP-only cookie:
 *
 *   customer  customerToken
 *   admin     adminToken
 *   partner   deliveryPartnerToken
 *
 * Each guard below reads only its own cookie, and each type's tokens are signed with their own key and
 * audience, so a customer, admin and delivery partner token can never stand in for one another. The
 * browser sends the cookies itself; frontend JavaScript never sees a token.
 *
 * The token carries only the account ID, its type (the audience) and a random token ID. Every sign-in also
 * stores that token ID (hashed) in a Session record, which is what makes signing out, password changes and
 * suspensions take effect at once instead of when the token expires.
 */
export const COOKIE: Record<AccountType, string> = { customer: 'customerToken', admin: 'adminToken', partner: 'deliveryPartnerToken' };
// How long a sign-in lasts. The admin can do the most damage with a stolen session, so theirs is shortest: a working
// day on GreenFarm's own computer (24 hours), after which they sign in again.
const LIFETIME_SECONDS: Record<AccountType, number> = { customer: 7 * 86_400, admin: 24 * 3_600, partner: 7 * 86_400 };
// The admin is also signed out after this long without being used (security audit GF-04), so a dashboard left open on
// an unattended computer closes. Only requests the person caused count: the dashboard sends X-GreenFarm-Active when
// someone clicked, typed, scrolled or came back to the tab in the last minute (frontend/src/frontApisRoute/activity.ts),
// so its own refreshes every few seconds don't keep it open.
export const ADMIN_IDLE_MS = 60 * 60_000;
const IDLE = 'You were signed out after an hour without using the dashboard. Please sign in again.';
// How much longer the old sign-in works after a new one in the same browser. Not zero: a request another tab sent a
// moment earlier would come back as signed out, and that answer clears the cookie, which by then is the new one.
const REPLACED_MS = 10_000;
const ISSUER = 'greenfarm-api';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const UNKNOWN_ACCOUNT_HASH = bcrypt.hashSync('greenfarm-unregistered-identity', 12);

// JWT_CUSTOMER_SECRET / JWT_ADMIN_SECRET / JWT_PARTNER_SECRET when set; otherwise a separate key per account
// type derived from JWT_SECRET_KEY. Either way a token signed for one type fails verification for another.
function signingKey(config: AppConfig, account: AccountType) {
  return config.jwtSecrets[account] || createHmac('sha256', config.jwtSecret).update(`greenfarm-jwt:${account}`).digest('base64url');
}
const audience = (account: AccountType) => `greenfarm:${account}`;

// The same options set and clear each cookie; a browser only removes a cookie when they match.
// Path /api: the cookies go to the API only, never with page or image requests.
function cookieOptions(config: AppConfig): CookieOptions {
  return { httpOnly: true, secure: config.secureCookies, sameSite: config.sameSite, path: '/api', ...(config.cookieDomain && { domain: config.cookieDomain }) };
}
const clearCookie = (res: Response, config: AppConfig, account: AccountType) => res.clearCookie(COOKIE[account], cookieOptions(config));

/**
 * Signs `account` in: a Session record plus a fresh JWT in that type's cookie. Nothing is added to the response body.
 * The sign-in this browser held before (same account type) ends, so it doesn't stay usable for days with nobody using it.
 */
export async function startSession(res: Response, config: AppConfig, account: AccountType, accountId: unknown, version: unknown) {
  const tokenId = randomBytes(32).toString('base64url');
  const lifetime = LIFETIME_SECONDS[account];
  await Session.create({
    tokenHash: hash(tokenId), accountType: account, accountId: String(accountId), version: String(version),
    expiresAt: new Date(Date.now() + lifetime * 1000), passwordAt: new Date(),
  });
  const token = jwt.sign({}, signingKey(config, account), {
    algorithm: 'HS256', subject: String(accountId), audience: audience(account), issuer: ISSUER, jwtid: tokenId, expiresIn: lifetime,
  });
  res.cookie(COOKIE[account], token, { ...cookieOptions(config), maxAge: lifetime * 1000 });
  await replaceSession(res.req, config, account);
}
/** Ends the sign-in this request arrived with, REPLACED_MS from now. A failure is logged and never stops the new sign-in. */
async function replaceSession(req: Request, config: AppConfig, account: AccountType) {
  const old = cookieClaims(req, config, account);
  if (!old) return;
  // $min: it may only end sooner than it would have, never later.
  await Session.updateOne({ tokenHash: hash(old.jti), accountType: account }, { $min: { expiresAt: new Date(Date.now() + REPLACED_MS) } })
    .catch((error: unknown) => console.error('Could not end the replaced sign-in:', error instanceof Error ? error.message : 'unknown error'));
}

// A 401 names the account type, so the browser clears only that sign-in and goes to the right sign-in page.
const signedOut = (account: AccountType, message: string) => new HttpError(401, message, { account });
const EXPIRED = 'Your session has expired. Please sign in again.';

interface Claims { sub: string; jti: string }
/** The token's claims when it is genuine, unexpired and issued for `account`; null otherwise. */
function verifyToken(config: AppConfig, account: AccountType, token: string, ignoreExpiration = false): Claims | null {
  try {
    const claims = jwt.verify(token, signingKey(config, account), { algorithms: ['HS256'], audience: audience(account), issuer: ISSUER, ignoreExpiration });
    return typeof claims === 'object' && typeof claims.sub === 'string' && typeof claims.jti === 'string' ? { sub: claims.sub, jti: claims.jti } : null;
  } catch {
    return null;
  }
}

/** The claims of this request's cookie for `account`, expired or not; null when there is none or it isn't genuine. */
function cookieClaims(req: Request, config: AppConfig, account: AccountType) {
  const token: unknown = req.cookies?.[COOKIE[account]];
  return typeof token === 'string' && token.length <= 2048 ? verifyToken(config, account, token, true) : null;
}

/**
 * The live Session behind this request's cookie for `account`: null when there is no cookie, otherwise the
 * session, or a 401 (and the stale cookie cleared) when the token is invalid, expired or signed out.
 */
async function readSession(req: Request, res: Response, config: AppConfig, account: AccountType) {
  const token: unknown = req.cookies?.[COOKIE[account]];
  if (typeof token !== 'string' || !token) return null;
  const claims = token.length <= 2048 ? verifyToken(config, account, token) : null;
  const session = claims && await Session.findOne({ tokenHash: hash(claims.jti), accountType: account, accountId: claims.sub, expiresAt: { $gt: new Date() } });
  if (!session) {
    clearCookie(res, config, account);
    throw signedOut(account, EXPIRED);
  }
  return session;
}
// The account is gone, deactivated or had its password changed since this sign-in.
function stale(res: Response, config: AppConfig, account: AccountType): never {
  clearCookie(res, config, account);
  throw signedOut(account, EXPIRED);
}

/** Signs out the sign-in this request's cookie belongs to (and only that one), and clears the cookie. */
export async function endSession(req: Request, res: Response, config: AppConfig, account: AccountType) {
  // An expired token can still be signed out; its record may outlive it by a few seconds.
  const claims = cookieClaims(req, config, account);
  if (claims) await Session.deleteOne({ tokenHash: hash(claims.jti), accountType: account });
  clearCookie(res, config, account);
}
/** Ends every sign-in an account has, e.g. after a password change or suspension. */
export const endAllSessions = (account: AccountType, accountId: unknown) => Session.deleteMany({ accountType: account, accountId: String(accountId) });
/**
 * Ends every sign-in and switches off push notifications on every device: for signing out everywhere, and when GreenFarm
 * stops an account. Push is sent to a device whether or not anybody is signed in there, so without this a lost phone, or
 * somebody who may no longer sign in, would go on seeing the account's notices.
 */
export const endAllAccess = (account: AccountType, accountId: unknown) => Promise.all([
  endAllSessions(account, accountId), PushSubscription.deleteMany({ accountType: account, accountId: String(accountId) }),
]);
/** "Sign out everywhere", this browser included. */
export async function signOutEverywhere(res: Response, config: AppConfig, account: AccountType, accountId: unknown) {
  await endAllAccess(account, accountId);
  clearCookie(res, config, account);
  res.json({ message: 'You are signed out on every device.' });
}

// ---------- Customers ----------
async function currentCustomer(req: Request, res: Response, config: AppConfig): Promise<UserDocument | null> {
  const session = await readSession(req, res, config, 'customer');
  if (!session) return null;
  const user = mongoose.isObjectIdOrHexString(session.accountId) ? await User.findById(session.accountId).select('+tokenVersion') : null;
  if (!user || !user.isActive || String(user.tokenVersion) !== session.version) stale(res, config, 'customer');
  return user;
}
// Customer routes: profile, addresses, orders, reviews. Reads only customerToken.
export function customerAuth(config: AppConfig): RequestHandler {
  return async (req, res, next) => {
    const user = await currentCustomer(req, res, config);
    if (!user) throw signedOut('customer', 'Please sign in to continue');
    req.user = user;
    next();
  };
}
/** For restoring a sign-in after a refresh: the customer, or null when nobody is signed in. */
export const restoreCustomer = currentCustomer;

// ---------- Admin ----------
// Environment credentials bootstrap the admin; MongoDB stores personal settings and password overrides.
const ADMIN_ID = 'admin';
const adminCreatedAt = new Date().toISOString();
// Changing ADMIN_EMAIL or ADMIN_PSD changes this value and ends existing admin sessions.
export function adminVersion(config: AppConfig, passwordHash = '') {
  return createHmac('sha256', config.jwtSecret).update(`${config.admin!.email}\n${config.admin!.password}${passwordHash ? `\n${passwordHash}` : ''}`).digest('base64url');
}
export const storedAdmin = (config: AppConfig) => AdminSettings.findOne({ email: config.admin!.email }).select('+passwordHash');
export const managedAdmin = (accountId: string) => AdminSettings.findOne({
  _id: accountId, managed: { $type: 'object' },
});
const ensureAdminSettings = async (config: AppConfig) => (await storedAdmin(config).select('+twoStep')) ?? AdminSettings.findOneAndUpdate(
  { email: config.admin!.email }, { $setOnInsert: { bootstrapVersion: adminVersion(config) } },
  { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
).select("+passwordHash +twoStep");
// Rotating the configured credentials is also the recovery path for a forgotten saved password.
const savedPassword = (config: AppConfig, account: AdminSettingsData | null) => account?.bootstrapVersion === adminVersion(config) ? account.passwordHash : '';
const sameText = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
export function isAdminEmail(config: AppConfig, email: string) {
  return !!config.admin && sameText(email, config.admin.email);
}

// ADMIN_LOGIN_PATH: the one address that opens the admin sign-in form (e.g. "Quiet-door-for-the-admin" for
// https://<site>/Quiet-door-for-the-admin). The storefront asks the server whether an unknown address is it
// (POST /api/auth/admin/entry), so the path never appears in the public JavaScript, and the admin sign-in API
// answers as if it didn't exist unless the request names it (X-Admin-Entry).
// One path segment, at least 12 characters, letters, digits and - _ ~ ! $ & ' ( ) * + , ; = : @ (no dots, so it
// can't collide with a file such as favicon.png). Case matters. null when not set: then no address opens the form.
const STORE_PAGES = ['forgot-password', 'reset-password', 'delivery-partner', 'my-orders', 'my-address', 'following', 'recently-viewed', 'wishlist', 'notifications'];
const trimSlashes = (value: string) => value.trim().replace(/^\/+|\/+$/g, '');
export function adminLoginPath(value = '') {
  const path = trimSlashes(value);
  if (!path) return null;
  if (!/^[A-Za-z0-9_~!$&'()*+,;=:@-]{12,100}$/.test(path)) throw new Error("ADMIN_LOGIN_PATH must be one path segment of 12 to 100 characters: letters, digits and - _ ~ ! $ & ' ( ) * + , ; = : @");
  if (STORE_PAGES.includes(path.toLowerCase())) throw new Error('ADMIN_LOGIN_PATH must not be the address of a store page');
  return path;
}
export function isAdminEntry(config: AppConfig, path: unknown) {
  return !!config.adminLoginPath && typeof path === 'string' && sameText(trimSlashes(path), config.adminLoginPath);
}
// In front of the admin sign-in: without the right X-Admin-Entry it gets the same 404 as an unknown route.
export const requireAdminEntry = (config: AppConfig): RequestHandler => (req, _res, next) => {
  if (config.adminLoginPath && !isAdminEntry(config, req.get('X-Admin-Entry'))) throw new HttpError(404, NOT_FOUND_MESSAGE);
  next();
};
/** Authenticates either the configured super admin or a provisioned platform account. */
export async function authenticateAdmin(config: AppConfig, email: string, password: string) {
  if (config.admin && isAdminEmail(config, email)) {
    const account = await storedAdmin(config);
    const passwordHash = savedPassword(config, account);
    const validHash = await bcrypt.compare(password, passwordHash || UNKNOWN_ACCOUNT_HASH);
    return (passwordHash ? validHash : sameText(password, config.admin.password)) && account?.isActive !== false
      ? { kind: 'super-admin' as const, version: adminVersion(config, passwordHash) } : null;
  }
  const account = await AdminSettings.findOne({ email, managed: { $type: 'object' } }).select('+passwordHash');
  const valid = await bcrypt.compare(password, account?.passwordHash || UNKNOWN_ACCOUNT_HASH);
  return valid && account?.passwordHash && account.isActive && account.managed
    ? { kind: 'platform-admin' as const, account, version: account.managed.tokenVersion } : null;
}
export async function startAdminSession(res: Response, config: AppConfig, managed?: AdminSettingsDocument) {
  if (managed?.managed) return startSession(res, config, 'admin', managed._id, managed.managed.tokenVersion);
  const account = await ensureAdminSettings(config);
  return startSession(res, config, 'admin', ADMIN_ID, adminVersion(config, savedPassword(config, account)));
}
export type AdminProfile = ReturnType<typeof adminProfile>;
/**
 * What the dashboard and the route guards know about the signed-in administrator.
 * @param twoStepOn whether their second sign-in step is on (services/twoStep.ts). With requireAdminTwoStep, the super admin
 *   and holders of twoStepPermissions get mustTurnOnSecondStep until it is, and middleware/platformAuth.ts keeps them to their
 *   own account pages meanwhile, as it does for mustChangePassword.
 */
export function adminProfile(config: AppConfig, account: AdminSettingsDocument | null | undefined, platformRole: 'super-admin' | 'platform-admin', twoStepOn: boolean) {
  const delegated = platformRole === 'platform-admin';
  const permissions = delegated ? (account?.managed?.permissions ?? []).filter(isPlatformPermission) : [...platformPermissions];
  return {
    _id: delegated ? String(account!._id) : ADMIN_ID, fullName: account?.fullName ?? 'GreenFarm Admin',
    email: delegated ? account!.email : config.admin!.email,
    phone: account?.phone ?? '', avatar: account?.avatar ?? '', isActive: account?.isActive !== false,
    lastLoginAt: account?.lastLoginAt?.toISOString() ?? null,
    role: 'admin' as const, createdAt: account?.createdAt?.toISOString() ?? adminCreatedAt,
    platformRole, permissions,
    mustChangePassword: delegated && account?.managed?.mustChangePassword === true,
    mustTurnOnSecondStep: !twoStepOn && twoStepRequired(config, platformRole, permissions),
  };
}
/**
 * Whether this administrator may only work with the second sign-in step on: the super admin (unless
 * SUPER_ADMIN_TWO_STEP=later), and holders of twoStepPermissions.
 */
export const twoStepRequired = (config: AppConfig, platformRole: 'super-admin' | 'platform-admin', permissions: readonly string[]) =>
  config.requireAdminTwoStep && (platformRole === 'super-admin' ? !config.superAdminTwoStepLater : twoStepPermissions.some((permission) => permissions.includes(permission)));
async function currentAdmin(req: Request, res: Response, config: AppConfig) {
  const session = await readSession(req, res, config, 'admin');
  if (!session) return null;
  const delegated = session.accountId !== ADMIN_ID;
  if (delegated ? !mongoose.isObjectIdOrHexString(session.accountId) : !config.admin) stale(res, config, 'admin');
  // With the second step's record, so the profile can say whether it is on without another query.
  const account = delegated ? await managedAdmin(session.accountId).select('+twoStep') : await ensureAdminSettings(config);
  if (!account?.isActive || (delegated && (!account.managed || isAdminEmail(config, account.email)))) stale(res, config, 'admin');
  const version = delegated ? String(account.managed!.tokenVersion) : adminVersion(config, savedPassword(config, account));
  if (session.version !== version) stale(res, config, 'admin');
  const idleFor = Date.now() - (session.lastSeenAt?.getTime() ?? 0);
  if (idleFor > ADMIN_IDLE_MS) {
    await session.deleteOne();
    clearCookie(res, config, 'admin');
    throw signedOut('admin', IDLE);
  }
  // Recorded at most once a minute, so ordinary use doesn't write on every request. Background refreshes aren't use.
  if (idleFor > 60_000 && req.get('X-GreenFarm-Active') === 'true') await Session.updateOne({ _id: session._id }, { lastSeenAt: new Date() });
  req.adminSession = session;
  return adminProfile(config, account, delegated ? 'platform-admin' : 'super-admin', twoStepOn(config, account.email, account.twoStep));
}
// Every admin endpoint. Reads only adminToken; a customer or delivery partner sign-in (or role "admin" on a
// user record) is never enough.
export function adminAuth(config: AppConfig): RequestHandler {
  return async (req, res, next) => {
    const admin = await currentAdmin(req, res, config);
    if (!admin) throw signedOut('admin', 'Please sign in to the admin dashboard');
    req.admin = admin;
    next();
  };
}
export const restoreAdmin = currentAdmin;

// ---------- Delivery partners ----------
/** Why an account can't use the dashboard right now, or null when it can. Checked at login and on every request. */
export function partnerBlock(partner: Pick<DeliveryPartnerDocument, 'applicationStatus' | 'accountActivated' | 'isActive'>) {
  if (partner.applicationStatus === 'Pending') return 'Your application is still under review';
  if (partner.applicationStatus === 'Rejected') return 'Your application was not approved';
  if (partner.applicationStatus === 'Suspended') return 'Your delivery partner account is suspended. Contact GreenFarm.';
  if (!partner.accountActivated) return 'Activate your account before signing in';
  if (!partner.isActive) return 'This delivery partner account is inactive. Contact GreenFarm.';
  return null;
}
async function currentPartner(req: Request, res: Response, config: AppConfig): Promise<DeliveryPartnerDocument | null> {
  const session = await readSession(req, res, config, 'partner');
  if (!session) return null;
  const partner = mongoose.isObjectIdOrHexString(session.accountId) ? await DeliveryPartner.findById(session.accountId).select('+tokenVersion') : null;
  if (!partner || String(partner.tokenVersion) !== session.version) stale(res, config, 'partner');
  // Re-checked on every request, so a suspension takes effect immediately.
  const blocked = partnerBlock(partner);
  if (blocked) throw new HttpError(403, blocked);
  return partner;
}
// The driver workspace. Reads only deliveryPartnerToken.
export function deliveryPartnerAuth(config: AppConfig): RequestHandler {
  return async (req, res, next) => {
    const partner = await currentPartner(req, res, config);
    if (!partner) throw signedOut('partner', 'Please sign in to the delivery partner dashboard');
    req.deliveryPartner = partner;
    next();
  };
}
export const restorePartner = currentPartner;
