/**
 * Public home page rows (controllers/homeController.ts): Affordable Finds, Popular Products and current product cards
 * for Recently Viewed, Sponsored Products (paid boosts) and the paid Official Store row: read-only and anonymous. /recent is the signed-in
 * customer's own Recently Viewed list (private).
 */
import { Router } from 'express';
import { customerAuth } from '../middleware/auth.js';
import { ipLimit, perAccount } from '../middleware/rateLimit.js';
import { homeController } from '../controllers/homeController.js';
import { recentViewController as recent } from '../controllers/recentViewController.js';
import type { AppConfig } from '../types.js';
import { sponsoredController } from '../controllers/boostController.js';

export function homeRoutes(config: AppConfig) {
  const router = Router();
  // Recently Viewed for signed-in customers: their own list only. Opening product pages counts towards the limit.
  const signedIn = customerAuth(config);
  const views = perAccount('recent-views', { max: 240, windowMs: 15 * 60_000 });
  router.get('/recent', signedIn, recent.list);
  router.post('/recent', signedIn, views, recent.record);
  router.delete('/recent', signedIn, views, recent.clear);
  router.get('/affordable', homeController.affordable);
  router.get('/popular', homeController.popular);
  router.get('/products', homeController.products);
  // Paid Product Boosts running now (services/boosts.ts).
  router.get('/sponsored', sponsoredController.list);
  // Paid Official Store adverts running now: up to three store cards for the Vendors page.
  router.get('/sponsored-stores', sponsoredController.stores);
  // Paid Official Store adverts running now: one store and its products.
  router.get('/official-store', sponsoredController.officialStore);
  // The boost packages on sale, for the page with all the plans (/promote).
  router.get('/boost-plans', sponsoredController.plans);
  // Paid boosts seen or opened: daily totals only, nothing about the shopper (services/boostCounts.ts).
  router.post('/shown', ipLimit('boost-count', config.requestLimits.boostCount), sponsoredController.count);
  return router;
}
