/**
 * HTTP handlers for featured products and sellers (Phase 10 step 4). Module: marketplace curation.
 * Public, no sign-in (routes/contentRoutes.ts):
 * - GET /api/content/featured/products: the featured product cards shoppers may see, in order.
 * - GET /api/content/featured/sellers: the featured seller cards, in order.
 * Admin (routes/adminRoutes.ts, behind adminAuth and marketplace:manage):
 * - GET /api/admin/marketplace/featured: both saved lists, including items hidden from shoppers right now.
 * - PUT /api/admin/marketplace/featured: replaces both lists in one save.
 * Depends on services/featured.ts, which holds the eligibility rules, validation and the stale-save check.
 * Security: the public handlers return only what the storefront already shows; the admin's permission is checked by
 * the route before these run, and the signed-in admin (never a value from the request) is recorded as the author.
 */
import type { Request, Response } from 'express';
import { sharedCache } from '../middleware/cache.js';
import { featuredForAdmin, featuredProducts, featuredSellers, saveFeatured } from '../services/featured.js';

export const featuredController = {
  /** Featured product cards. Not CDN-cached, like the product list, because the cards carry stock. */
  products: async (_req: Request, res: Response) => {
    res.json({ products: await featuredProducts() });
  },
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
    res.json({ message: 'Featured lists saved', ...featured });
  },
};
