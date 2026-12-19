/**
 * Structured security logging shared by the whole backend. Module: security and monitoring.
 * Middleware and controllers call securityLog() for refused or suspicious requests and errorLog() for
 * unexpected errors. createApp (app.ts) sets the fingerprint key from the JWT secret at start-up so every
 * server instance produces the same fingerprints. Output is written to the server log (Vercel runtime logs
 * in production). The event list and what is never logged are described below.
 */
import { createHmac, randomBytes } from 'node:crypto';
import type { Request } from 'express';

/**
 * Security events, one JSON line each on the server log (Vercel's runtime logs in production), so failed sign-ins,
 * refused requests and rate limits can be investigated:
 *
 *   {"type":"security","event":"sign-in-failed","at":"…","ip":"203.0.113.5","method":"POST","path":"/api/auth/admin/login","account":"admin","subject":"9f2c…"}
 *
 * Never logged: passwords, tokens, delivery codes, request bodies or query strings; error messages that are logged
 * elsewhere go through safeMessage() below first. An email appears only as
 * `subject`, a keyed fingerprint: the same email always gives the same fingerprint (so attempts on one account can be
 * grouped), but it can't be turned back into the email without the server's secret.
 */
export type SecurityEvent =
  | 'sign-in-failed'        // wrong email or password at a sign-in form
  | 'delivery-code-failed'  // a delivery partner entered a wrong customer code
  | 'pickup-code-failed'    // GreenFarm entered a wrong pickup code from a customer's own rider
  | 'platform-records-read' // a platform operator opened a page of cross-vendor order or dispatch records
  | 'unauthenticated'       // a signed-in area was called without a valid sign-in
  | 'forbidden'             // refused: wrong origin, missing CSRF header, inactive or suspended account, etc.
  | 'rate-limited'          // a rate limit or sign-in lockout answered 429
  | 'upload-rejected';      // an uploaded file was refused; reason is "<category>:<reason code>" (services/uploadSecurity.ts)

// Replaced by createApp with a key derived from JWT_SECRET_KEY, so every instance gives the same fingerprints.
let fingerprintKey = randomBytes(32);
export function useSecurityLogKey(secret: string) {
  fingerprintKey = createHmac('sha256', secret).update('greenfarm-security-log').digest();
}
export const fingerprint = (value: string) => createHmac('sha256', fingerprintKey).update(value.trim().toLowerCase()).digest('hex').slice(0, 16);

// The signed-in account's type and ID, when the event itself doesn't name one (IDs are not personal details).
const accountOf = (req: Request) => req.admin ? { account: 'admin', accountId: String(req.admin._id ?? 'admin') }
  : req.user ? { account: 'customer', accountId: String(req.user._id), ...(req.vendorAccess && { vendorId: String(req.vendorAccess.id) }) }
    : req.deliveryPartner ? { account: 'partner', accountId: String(req.deliveryPartner._id) } : {};

// The path only: query strings can hold search text and other personal input.
export const pathOf = (req: Request) => (req.originalUrl || req.url || '').split('?')[0]!.slice(0, 200);

export function securityLog(req: Request, event: SecurityEvent, details: { account?: string; subject?: string; status?: number; reason?: string } = {}) {
  console.warn(JSON.stringify({
    type: 'security', event, at: new Date().toISOString(), ip: req.ip || 'unknown', method: req.method, path: pathOf(req),
    ...(req.requestId && { requestId: req.requestId }),
    ...(details.account === undefined && accountOf(req)),
    ...(details.account && { account: details.account }),
    ...(details.subject && { subject: fingerprint(details.subject) }),
    ...(details.status && { status: details.status }),
    ...(details.reason && { reason: details.reason.slice(0, 120) }),
  }));
}

/**
 * An error's message with the personal and secret values it may quote taken out, for the places that log one (a
 * failed email or background task, a database that can't be reached). Mail servers quote the recipient when they
 * refuse one ("550 <ama@example.com>: no such user"), and driver errors can quote a connection string.
 * Removed: email addresses, the user name and password in an address such as mongodb+srv://user:pass@host, anything
 * shaped like a JWT, and long runs of letters and digits (tokens, keys, codes). At most 200 characters are kept.
 */
export function safeMessage(error: unknown) {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : 'unknown error';
  return message
    .replace(/([a-z][a-z\d+.-]*:\/\/)[^\s/@]+@/gi, '$1[credentials]@')
    .replace(/[^\s<>@"'(),;:/[\]]+@[^\s<>@"'(),;:/[\]]+\.[a-z]{2,}/gi, '[email]')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]')
    .replace(/\b[A-Za-z\d_-]{32,}\b/g, '[secret]')
    .slice(0, 200);
}

/**
 * For unexpected (500) errors, and the database outages answered with 503 (`status`, Phase 18): where it happened,
 * never the error's message, which can contain user data.
 */
export function errorLog(req: Request, error: { name?: unknown; code?: unknown; stack?: unknown }, { status = 500 } = {}) {
  const frames = typeof error.stack === 'string'
    ? error.stack.split('\n').filter((line) => line.trim().startsWith('at ') && !line.includes('node_modules')).slice(0, 3).map((line) => line.trim())
    : [];
  console.error(JSON.stringify({
    type: 'error', at: new Date().toISOString(), method: req.method, path: pathOf(req), status,
    ...(req.requestId && { requestId: req.requestId }),
    error: typeof error.name === 'string' ? error.name : 'Error', ...(error.code !== undefined && { code: String(error.code) }), frames,
  }));
}
