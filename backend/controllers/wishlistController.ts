/**
 * The signed-in customer's wishlist (routes/wishlistRoutes.ts, under /api/wishlist). Module: wishlist.
 * Every handler acts for req.user only (set by customerAuth). The work is in services/wishlist.ts.
 * - GET /api/wishlist: { ids }, the saved products the shop shows, newest first.
 * - GET /api/wishlist/products: { products }, the same as product cards.
 * - PUT /api/wishlist/:productId: save (404 for a product the shop doesn't show, 409 past the limit).
 * - DELETE /api/wishlist/:productId: remove.
 */
import type { Request, Response } from 'express';
import { removeFromWishlist, saveToWishlist, wishlistIds, wishlistProducts } from '../services/wishlist.js';

const idOf = (req: Request) => String(req.params.productId ?? '');

export const wishlistController = {
  ids: async (req: Request, res: Response) => { res.json({ ids: await wishlistIds(req.user._id) }); },
  products: async (req: Request, res: Response) => { res.json({ products: await wishlistProducts(req.user._id) }); },
  save: async (req: Request, res: Response) => { res.json(await saveToWishlist(req.user._id, idOf(req))); },
  remove: async (req: Request, res: Response) => { res.json(await removeFromWishlist(req.user._id, idOf(req))); },
};
