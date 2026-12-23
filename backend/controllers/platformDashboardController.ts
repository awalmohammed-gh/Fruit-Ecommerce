/**
 * HTTP handlers for the Phase 14 platform administration pages. Module: platform administration.
 * Routes (routes/adminRoutes.ts, all behind adminAuth; permissions are checked by the route before these run):
 * - GET /api/admin/overview?days=7|30|90|365 (30 when left out): the dashboard's marketplace figures. Any operator;
 *   services/platformOverview.ts sends only the blocks their permissions cover.
 * - GET /api/admin/overview/badges: the sidebar's waiting-work counts. Any operator; services/navBadges.ts sends only
 *   the counts of the duties they work in.
 * - GET /api/admin/overview/attention?status=pending|in-progress|resolved&limit=1-50: the dashboard's "Needs Your
 *   Attention" list (services/actionCenter.ts), only for the duties the operator works in. Reads only.
 * - GET /api/admin/overview/changes: the change marks of the areas the operator may see (services/liveChanges.ts),
 *   so open screens load again when someone else changes something. Times only, no data. Reads only.
 * - GET /api/admin/vendors/:vendorId/performance (vendors:read or vendors:manage): one independent seller's
 *   figures. Each viewing is recorded in the seller's activity log ("platform-vendor-performance-viewed").
 * - GET /api/admin/audit-log (activity:read): the platform audit log, filtered by kind and paged by `before`.
 *   Administrator account changes are included only for the super admin.
 * - GET /api/admin/notifications/broadcasts (notifications:broadcast): the 30 newest broadcasts, with who sent them
 *   (an administrator's email, or "Super admin" for the server-configured account, whose ID is "admin").
 * Security: the seller ID is validated and GreenFarm's reserved ID is refused (its store is managed from Products).
 * Responses are private admin data and never cached by a shared cache.
 */
import mongoose from 'mongoose';
import type { Request, Response } from 'express';
import Vendor from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import Notification from '../models/Notification.js';
import AdminSettings from '../models/AdminSettings.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import { id } from '../middleware/validate.js';
import { platformOverview } from '../services/platformOverview.js';
import { periodDays } from '../services/overviewTrends.js';
import { adminBadges } from '../services/navBadges.js';
import { adminActions, listQuery } from '../services/actionCenter.js';
import { adminChanges } from '../services/liveChanges.js';
import { vendorPerformance } from '../services/vendorPerformance.js';
import { auditLog } from '../services/auditLog.js';

/** A validated independent seller that exists. GreenFarm's own store is not a seller here. */
async function independentSeller(value: unknown) {
  const vendorId = new mongoose.Types.ObjectId(id(value, 'Vendor ID'));
  if (vendorId.equals(GREENFARM_VENDOR_ID) || !await Vendor.exists({ _id: vendorId })) throw new HttpError(404, 'Vendor not found');
  return vendorId;
}

export const platformDashboardController = {
  /** The marketplace overview for the signed-in operator. Errors: 400 for a period the dashboard doesn't offer. */
  overview: async (req: Request, res: Response) => {
    res.set('Cache-Control', 'private, no-store');
    res.json({ overview: await platformOverview(req.admin, periodDays(req.query.days)) });
  },
  /** The sidebar badges for the signed-in operator's own duties. Counts only: no names, orders or money. */
  badges: async (req: Request, res: Response) => {
    res.set('Cache-Control', 'private, no-store');
    res.json({ badges: await adminBadges(req.admin) });
  },
  /** "Needs Your Attention" for the operator's own duties. Errors: 400 for an unknown status or limit. */
  attention: async (req: Request, res: Response) => {
    const { status, limit } = listQuery(req.query);
    res.set('Cache-Control', 'private, no-store');
    res.json(await adminActions(req.admin, status, limit));
  },
  /** When the areas this operator may see last changed: times only, never data (services/liveChanges.ts). */
  changes: async (req: Request, res: Response) => {
    res.set('Cache-Control', 'private, no-store');
    res.json({ changes: await adminChanges(req.admin) });
  },
  /** One seller's performance figures; the viewing is recorded for the seller and the audit log. */
  vendorPerformance: async (req: Request, res: Response) => {
    const vendorId = await independentSeller(req.params.vendorId);
    const performance = await vendorPerformance(vendorId);
    await VendorActivity.create({ vendorId, actor: req.admin.email, platformActorId: req.admin._id, action: 'platform-vendor-performance-viewed' });
    res.set('Cache-Control', 'private, no-store');
    res.json({ performance });
  },
  /** One page of the audit log: { entries, nextBefore }. */
  auditLog: async (req: Request, res: Response) => {
    res.set('Cache-Control', 'private, no-store');
    res.json(await auditLog(req.query as Record<string, unknown>, req.admin.platformRole === 'super-admin'));
  },
  /** The newest broadcasts (customers or everyone), with the sender's email where it is known. */
  broadcasts: async (_req: Request, res: Response) => {
    const rows = await Notification.find({ audience: { $in: ['customers', 'all'] } }).sort({ createdAt: -1 }).limit(30)
      .select('audience title message type link createdBy createdAt').lean();
    const operatorIds = [...new Set(rows.map((row) => row.createdBy).filter((value): value is string => !!value && mongoose.isValidObjectId(value)))];
    const operators = operatorIds.length ? await AdminSettings.find({ _id: { $in: operatorIds } }).select('email').lean() : [];
    const emailOf = new Map(operators.map((operator) => [String(operator._id), operator.email]));
    res.set('Cache-Control', 'private, no-store');
    res.json({
      broadcasts: rows.map((row) => ({
        _id: row._id, audience: row.audience, title: row.title, message: row.message, type: row.type, link: row.link, createdAt: row.createdAt,
        sentBy: row.createdBy === 'admin' ? 'Super admin' : (row.createdBy && emailOf.get(row.createdBy)) || 'GreenFarm admin',
      })),
    });
  },
};
