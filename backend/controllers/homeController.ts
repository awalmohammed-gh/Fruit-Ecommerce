/**
 * Public home page rows (2026-12-22 redesign), no sign-in: GET /api/home/affordable, /popular and /products?ids=.
 * The work is in services/homeDiscovery.ts. Each answer is the same for every visitor, so the CDN may keep it for a
 * minute (catalogueCache), like the category pages; stock on a card may be a minute old, and the basket and checkout
 * check it again on the server.
 * Query: limit (the row size, clamped to the admin's limits); ids (comma-separated product IDs, at most 20).
 */
import type { Request, Response } from 'express';
import { catalogueCache } from '../middleware/cache.js';
import { affordable, byIds, popular, rowSize } from '../services/homeDiscovery.js';

const text = (value: unknown) => (typeof value === 'string' ? value : '');

export const homeController = {
  affordable: async (req: Request, res: Response) => {
    const result = await affordable(rowSize(req.query.limit));
    catalogueCache(res);
    res.json(result);
  },
  popular: async (req: Request, res: Response) => {
    const result = await popular(rowSize(req.query.limit));
    catalogueCache(res);
    res.json(result);
  },
  products: async (req: Request, res: Response) => {
    const result = await byIds(text(req.query.ids).split(',').slice(0, 40));
    catalogueCache(res);
    res.json(result);
  },
};
