/**
 * HTTP handlers for featured sellers (Phase 10 step 4). Module: marketplace curation.
 * Featured products were removed on 2026-12-22 (paid Sponsored Products took their place: controllers/boostController.ts).
 * Public, no sign-in (routes/contentRoutes.ts):
 * - GET /api/content/featured/sellers: the featured seller cards, in order.
 * Admin (routes/adminRoutes.ts, behind adminAuth and marketplace:manage):
 * - GET /api/admin/marketplace/featured: the saved list, including sellers hidden from shoppers right now.
 * - PUT /api/admin/marketplace/featured: replaces the list.
 * Depends on services/featured.ts, which holds the eligibility rules, validation and the stale-save check.
 * Security: the public handlers return only what the storefront already shows; the admin's permission is checked by
 * the route before these run, and the signed-in admin (never a value from the request) is recorded as the author.
 */
import type { Request, Response } from 'express';
import { sharedCache } from '../middleware/cache.js';
import { featuredForAdmin, featuredSellers, saveFeatured } from '../services/featured.js';

export const featuredController = {
  /** Featured seller cards: the same for every visitor, so the CDN may keep a copy for a minute. */
  sellers: async (_req: Request, res: Response) => {
    const vendors = await featuredSellers();
    sharedCache(res, 60);
    res.json({ vendors });
  },
  get: async (_req: Request, res: Response) => {
    res.json(await featuredForAdmin());
  },
  save: async (req: Request, res: Response) => {
    const featured = await saveFeatured(req.body, req.admin);
    res.json({ message: 'Featured sellers saved', ...featured });
  },
};
