/**
 * Structured request log for basic monitoring (Phase 18, MARKETPLACE_PHASE_18_SCALABILITY.md).
 *
 * The hosting platform already records every request (Vercel's request log), so this writes a line only for the
 * requests worth looking at: those that took at least `slowMs` (SLOW_REQUEST_MS, 1000 by default) and those that
 * ended in a server error (5xx). One JSON line each, beside the security and error lines (services/securityLog.ts):
 *
 *   {"type":"request","event":"slow","at":"…","requestId":"…","method":"GET","path":"/api/vendors/farm-a/analytics","status":200,"durationMs":1840,"vendorId":"…"}
 *
 * - path has no query string (it can hold search text), and database IDs in it are replaced by :id so the lines for
 *   one endpoint can be grouped.
 * - vendorId names the seller whose workspace was used, so one seller's heavy use of shared resources shows up.
 * - requestId matches the X-Request-Id response header and the request's security and error log lines.
 * Never logged: request or response bodies, cookies, the query string, or who the customer is.
 */
import type { RequestHandler } from 'express';
import { pathOf } from '../services/securityLog.js';

export const DEFAULT_SLOW_REQUEST_MS = 1000;

/** SLOW_REQUEST_MS: whole milliseconds; empty for the default. */
export function slowRequestMs(value = process.env.SLOW_REQUEST_MS) {
  const setting = value?.trim();
  if (!setting) return DEFAULT_SLOW_REQUEST_MS;
  const ms = Number(setting);
  if (!Number.isInteger(ms) || ms < 0) throw new Error('SLOW_REQUEST_MS must be a whole number of milliseconds');
  return ms;
}

const OBJECT_ID = /\b[a-f\d]{24}\b/gi;

export function requestLog(slowMs: number): RequestHandler {
  return (req, res, next) => {
    const started = process.hrtime.bigint();
    res.once('finish', () => {
      const durationMs = Math.round(Number(process.hrtime.bigint() - started) / 1e6);
      const failed = res.statusCode >= 500;
      if (!failed && durationMs < slowMs) return;
      (failed ? console.error : console.warn)(JSON.stringify({
        type: 'request', event: failed ? 'server-error' : 'slow', at: new Date().toISOString(),
        ...(req.requestId && { requestId: req.requestId }),
        method: req.method, path: pathOf(req).replace(OBJECT_ID, ':id'), status: res.statusCode, durationMs,
        ...(req.vendorAccess && { vendorId: String(req.vendorAccess.id) }),
      }));
    });
    next();
  };
}
