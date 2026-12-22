/**
 * Following stores, for the signed-in customer (routes/followRoutes.ts, under /api/follows). Module: following stores.
 * Every handler acts for req.user only (set by customerAuth); a store is named by its public slug.
 * - GET /api/follows: the stores the customer follows that the shop still shows, newest first.
 * - GET /api/follows/:slug: { following, followers } for one store (404 for an unknown slug).
 * - PUT /api/follows/:slug: follow a store the shop shows; following again changes nothing. 409 past the limit.
 * - DELETE /api/follows/:slug: stop following, even a store the shop no longer shows.
 * The work is in services/followers.ts.
 */
import type { Request, Response } from 'express';
import { follow, followState, followedStores, unfollow } from '../services/followers.js';

const slugOf = (req: Request) => String(req.params.slug ?? '');

export const followController = {
  list: async (req: Request, res: Response) => {
    res.json({ stores: await followedStores(req.user._id) });
  },
  show: async (req: Request, res: Response) => {
    res.json(await followState(req.user._id, slugOf(req)));
  },
  follow: async (req: Request, res: Response) => {
    res.json(await follow(req.user._id, slugOf(req)));
  },
  unfollow: async (req: Request, res: Response) => {
    res.json(await unfollow(req.user._id, slugOf(req)));
  },
};
