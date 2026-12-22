/**
 * Public storefront content, no sign-in: the hero, banners and section text (GET /api/content), and (Phase 10 step 4)
 * the featured sellers (GET /api/content/featured/sellers), which return only sellers the store already shows
 * (featured products were removed on 2026-12-22 for paid Sponsored Products, GET /api/home/sponsored), and
 * (Phase 10 step 5) the running promotion campaigns (GET /api/content/promotions and
 * /promotions/:slug), and the paid brand adverts that run now (GET /api/content/brand-pictures). A business can ask to advertise (POST /api/content/brand-enquiries, 2026-12-22): only kept for
 * staff to read, a few an hour from one address. Editing happens under /api/admin (routes/adminRoutes.ts).
 */
import { Router } from 'express';
import { contentController } from '../controllers/contentController.js';
import { featuredController } from '../controllers/featuredController.js';
import { promotionController } from '../controllers/promotionController.js';
import { brandController } from '../controllers/brandController.js';
import { acceptUpload } from '../middleware/uploads.js';
import { ipLimit } from '../middleware/rateLimit.js';
import type { AppConfig } from '../types.js';
export function contentRoutes(config: AppConfig) {
  const router = Router();
  router.get('/', contentController.site);

  router.get('/featured/sellers', featuredController.sellers);
  router.get('/promotions', promotionController.running);
  router.get('/promotions/:slug', promotionController.page);
  router.get('/brand-pictures', brandController.pictures);
  // Daily totals only, nothing about the shopper (services/brandCounts.ts).
  const countLimit = ipLimit('brand-count', config.requestLimits.brandCount);
  router.post('/brand-pictures/:id/seen', countLimit, brandController.count('views'));
  router.post('/brand-pictures/:id/opened', countLimit, brandController.count('clicks'));
  router.get('/brand-options', ipLimit('brand-options', config.requestLimits.brandOptions), brandController.options);
  router.post('/brand-enquiries', ipLimit('brand-enquiry', config.requestLimits.brandEnquiry), acceptUpload('brand-picture', 'picture', 16_384), brandController.enquire);
  return router;
}
