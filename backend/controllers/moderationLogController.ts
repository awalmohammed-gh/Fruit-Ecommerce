/**
 * HTTP handler for the platform moderation log (Phase 10 step 6). Module: marketplace moderation.
 * GET /api/admin/marketplace/moderation-log (routes/adminRoutes.ts, behind adminAuth and activity:read), with
 * optional query parameters kind (seller, listing, promotion or report), seller (a seller's public address) and
 * before (the paging cursor from the previous page).
 * Depends on services/moderationLog.ts, which reads the existing decision records and writes nothing.
 * Security: the route checks the permission before this runs; the response is private admin data and is never
 * cached by a shared cache.
 */
import type { Request, Response } from 'express';
import { moderationLog } from '../services/moderationLog.js';

export const moderationLogController = {
  /** One page of decisions, newest first: { entries, seller, nextBefore }. */
  list: async (req: Request, res: Response) => {
    res.set('Cache-Control', 'private, no-store');
    res.json(await moderationLog(req.query as Record<string, unknown>));
  },
};
