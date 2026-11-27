import { Router } from 'express';
import { adminAuth, customerAuth } from '../middleware/auth.js';
import { ipLimit, perAccount } from '../middleware/rateLimit.js';
import { productController as controller } from '../controllers/productController.js';
import { reviewController as reviews } from '../controllers/reviewController.js';
import type { AppConfig } from '../types.js';
export function productRoutes(config: AppConfig) {
  const router = Router(); const admin = adminAuth(config); const limits = config.requestLimits;
  // Text search can't use an index, so only searches count; plain listings and category pages don't.
  const searchLimit = ipLimit('search', limits.search);
  router.get('/', (req, res, next) => typeof req.query.q === 'string' && req.query.q.trim() ? searchLimit(req, res, next) : next(), controller.list);
  router.get('/stats', admin, controller.stats);
  router.get('/:id', controller.get);
  router.get('/:id/reviews', reviews.list);
  router.get('/:id/reviews/mine', customerAuth(config), reviews.mine);
  router.post('/:id/reviews', customerAuth(config), perAccount('review', limits.review), reviews.save);
  router.post('/', admin, controller.create);
  router.patch('/:id', admin, controller.update);
  router.delete('/:id', admin, controller.remove);
  return router;
}
