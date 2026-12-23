/**
 * GET /api/search/suggestions?q= : products, categories and stores for the store's search box (public, no sign-in).
 * The work is in services/searchSuggestions.ts. Never cached by the CDN or browser, like the full search.
 * GET /api/search/sponsored: the paid products and stores shown before typing, the same for everyone, so the CDN may keep
 * them for 30 seconds like the home page's Sponsored row.
 */
import type { Request, Response } from 'express';
import { sharedCache } from '../middleware/cache.js';
import { sponsoredStart, suggestions } from '../services/searchSuggestions.js';

export const searchController = {
  suggestions: async (req: Request, res: Response) => {
    const result = await suggestions(typeof req.query.q === 'string' ? req.query.q : '');
    res.set('Cache-Control', 'no-store');
    res.json(result);
  },
  sponsored: async (_req: Request, res: Response) => {
    const sponsored = await sponsoredStart();
    sharedCache(res, 30, 30);
    res.json({ sponsored });
  },
};
