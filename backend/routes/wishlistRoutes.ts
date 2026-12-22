/**
 * /api/wishlist: the signed-in customer's saved products (controllers/wishlistController.ts). Module: wishlist.
 * Everything needs a customer sign-in; saving and removing also have a budget per account.
 */
import { Router } from 'express';
import { customerAuth } from '../middleware/auth.js';
import { perAccount } from '../middleware/rateLimit.js';
import { wishlistController as controller } from '../controllers/wishlistController.js';
import type { AppConfig } from '../types.js';

export function wishlistRoutes(config: AppConfig) {
  const router = Router();
  const customer = customerAuth(config);
  const changes = perAccount('wishlist-change', { max: 120, windowMs: 15 * 60_000 });
  router.get('/', customer, controller.ids);
  router.get('/products', customer, controller.products);
  router.put('/:productId', customer, changes, controller.save);
  router.delete('/:productId', customer, changes, controller.remove);
  return router;
}
