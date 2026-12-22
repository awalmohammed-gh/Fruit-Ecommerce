/**
 * Public storefront content, no sign-in: the hero, banners and section text (GET /api/content), and (Phase 10 step 4)
 * the featured sellers (GET /api/content/featured/sellers), which return only sellers the store already shows
 * (featured products were removed on 2026-12-22 for paid Sponsored Products, GET /api/home/sponsored), and
 * (Phase 10 step 5) the running promotion campaigns (GET /api/content/promotions and
 * /promotions/:slug). Editing happens under /api/admin (routes/adminRoutes.ts).
 */
import { Router } from 'express';
import { contentController } from '../controllers/contentController.js';
import { featuredController } from '../controllers/featuredController.js';
import { promotionController } from '../controllers/promotionController.js';
export function contentRoutes() {
  const router = Router();
  router.get('/', contentController.site);

  router.get('/featured/sellers', featuredController.sellers);
  router.get('/promotions', promotionController.running);
  router.get('/promotions/:slug', promotionController.page);
  return router;
}
