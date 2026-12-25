/**
 * HTTP handlers for marketplace promotions (Phase 10 step 5). Module: marketplace curation.
 * Public, no sign-in (routes/contentRoutes.ts):
 * - GET /api/content/promotions: the running campaigns (name, address, headline, banner, dates); ?place=home or deals for
 *   the ones whose banner shows there.
 * - GET /api/content/promotions/:slug: one running campaign and its product cards; 404 otherwise.
 * - POST /api/content/promotions/:slug/count: a banner seen or opened, or a product opened from the campaign's page.
 * Admin (routes/adminRoutes.ts, behind adminAuth, marketplace:manage and a per-account rate limit on changes):
 * - GET /api/admin/marketplace/promotions (searched, filtered and paged) and /:id; POST (create a draft); PATCH /:id (save the form);
 *   POST /:id/publish; POST /:id/end; DELETE /:id (drafts only).
 * Depends on services/promotions.ts, which holds the eligibility rules, validation, version checks, history and
 * seller notices.
 * Security: the public handlers return only running campaigns and listings the storefront already shows. The
 * admin's permission is checked by the route before these run, the campaign is found by the ID in the URL (an
 * unknown or malformed one is 404), and the signed-in admin (never a request value) is recorded as the author.
 */
import type { Request, Response } from 'express';
import { sharedCache } from '../middleware/cache.js';
import { HttpError } from '../middleware/errors.js';
import { countCampaign } from '../services/promotionCounts.js';
import {
  campaignForAdmin, campaignList, createCampaign, deleteCampaign, endCampaign, publicCampaign, publishCampaign,
  runningCampaigns, updateCampaign,
} from '../services/promotions.js';

const id = (req: Request) => String(req.params.id);

export const promotionController = {
  /** Running campaigns: the same for every visitor, so the CDN may keep a copy for a minute. */
  running: async (req: Request, res: Response) => {
    const campaigns = await runningCampaigns(req.query.place);
    sharedCache(res, 60);
    res.json({ campaigns });
  },
  /** One campaign's page. Not CDN-cached, like the product list, because the cards carry stock. */
  page: async (req: Request, res: Response) => {
    const result = await publicCampaign(String(req.params.slug).toLowerCase());
    if (!result) throw new HttpError(404, "This promotion has ended or isn't available");
    res.json(result);
  },
  /** The same empty answer whether it counted or not. */
  count: async (req: Request, res: Response) => {
    await countCampaign(String(req.params.slug).toLowerCase(), req.body, req.get('user-agent'));
    res.status(204).end();
  },
  list: async (req: Request, res: Response) => {
    res.json(await campaignList(req.query));
  },
  get: async (req: Request, res: Response) => {
    res.json(await campaignForAdmin(id(req)));
  },
  create: async (req: Request, res: Response) => {
    res.status(201).json({ message: 'Campaign saved as a draft', ...(await createCampaign(req.body, req.admin)) });
  },
  update: async (req: Request, res: Response) => {
    res.json({ message: 'Campaign saved', ...(await updateCampaign(id(req), req.body, req.admin)) });
  },
  publish: async (req: Request, res: Response) => {
    res.json({ message: 'Campaign published', ...(await publishCampaign(id(req), req.body, req.admin)) });
  },
  end: async (req: Request, res: Response) => {
    res.json({ message: 'Campaign ended', ...(await endCampaign(id(req), req.body, req.admin)) });
  },
  remove: async (req: Request, res: Response) => {
    await deleteCampaign(id(req), req.body);
    res.json({ message: 'Draft deleted' });
  },
};
