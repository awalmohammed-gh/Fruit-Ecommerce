/**
 * Recently Viewed for signed-in customers (/api/home/recent, behind customerAuth). Module: storefront discovery.
 * - GET: the customer's recently viewed products as current cards, newest first. Private: never cached by the CDN.
 * - POST { ids: [product IDs, newest first] }: adds them to the front of the list (a product page that opened, or the
 *   guest's browser list on sign-in). Answers 204.
 * - DELETE: empties the list. Answers 204.
 * Security: the list belongs to the signed-in account (req.user), never to an ID from the request.
 */
import type { Request, Response } from 'express';
import { forget, recentCards, remember } from '../services/recentViews.js';

export const recentViewController = {
  list: async (req: Request, res: Response) => {
    res.set('Cache-Control', 'private, no-store');
    res.json(await recentCards(req.user._id));
  },
  record: async (req: Request, res: Response) => {
    await remember(req.user._id, (req.body as { ids?: unknown } | undefined)?.ids);
    res.sendStatus(204);
  },
  clear: async (req: Request, res: Response) => {
    await forget(req.user._id);
    res.sendStatus(204);
  },
};
