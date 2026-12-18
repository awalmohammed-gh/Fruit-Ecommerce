/** Public listing reads, shopper reviews and listing reports (Phase 10), and permission-gated platform catalogue operations. */
import { Router } from 'express';
import { adminAuth, customerAuth } from '../middleware/auth.js';
import { ipLimit, perAccount } from '../middleware/rateLimit.js';
import { marketplaceProducts, productController as controller } from '../controllers/productController.js';
import { reviewController as reviews } from '../controllers/reviewController.js';
import { listingReportController } from '../controllers/listingReportController.js';
import type { AppConfig } from '../types.js';
import { requirePlatformPermission as can } from '../middleware/platformAuth.js';
export function productRoutes(config: AppConfig) {
  const router = Router(); const admin = adminAuth(config); const limits = config.requestLimits;
  // Text search can't use an index, so only searches count; plain listings and category pages don't.
  const searchLimit = ipLimit('search', limits.search);
  const read = can('catalog:read', 'catalog:write');
  router.get('/', (req, res, next) => typeof req.query.q === 'string' && req.query.q.trim() ? searchLimit(req, res, next) : next(), marketplaceProducts.list);
  router.get('/stats', admin, can('catalog:read', 'catalog:write'), controller.stats);
  router.get('/manage/list', admin, read, controller.list);
  router.get('/manage/detail/:id', admin, read, controller.get);
  router.get('/manage/report', admin, can('reports:read'), controller.report);
  router.get('/offers/summary', marketplaceProducts.offers);
  router.get('/:id', marketplaceProducts.get);
  router.get('/:id/reviews', reviews.list);
  router.get('/:id/reviews/mine', customerAuth(config), reviews.mine);
  router.post('/:id/reviews', customerAuth(config), perAccount('review', limits.review), reviews.save);
  // Phase 10: signed-in shoppers report a seller's listing; counted per account before anything is read.
  router.post('/:id/reports', customerAuth(config), perAccount('listing-report', limits.listingReport), listingReportController.report);
  const write = can('catalog:write');
  router.post('/', admin, write, controller.create);
  router.patch('/:id', admin, write, controller.update);
  router.delete('/:id', admin, write, controller.remove);
  return router;
}
