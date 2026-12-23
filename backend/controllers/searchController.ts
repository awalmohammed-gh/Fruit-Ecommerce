/**
 * GET /api/search/suggestions?q= : products, categories and stores for the store's search box (public, no sign-in).
 * The work is in services/searchSuggestions.ts. Never cached by the CDN or browser, like the full search.
 */
import type { Request, Response } from 'express';
import { suggestions } from '../services/searchSuggestions.js';

export const searchController = {
  suggestions: async (req: Request, res: Response) => {
    const result = await suggestions(typeof req.query.q === 'string' ? req.query.q : '');
    res.set('Cache-Control', 'no-store');
    res.json(result);
  },
};
