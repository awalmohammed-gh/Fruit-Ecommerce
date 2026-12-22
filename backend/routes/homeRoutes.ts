/**
 * Public home page rows (controllers/homeController.ts): Affordable Finds, Popular Products and current product cards
 * for Recently Viewed, and Sponsored Products (paid boosts): read-only and anonymous. /recent is the signed-in
 * customer's own Recently Viewed list (private).
 */
import { Router } from 'express';
import { customerAuth } from '../middleware/auth.js';
import { perAccount } from '../middleware/rateLimit.js';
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
  return router;
}
