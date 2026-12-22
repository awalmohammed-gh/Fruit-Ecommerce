/**
 * Vendor checkout routes (/api/checkout). Customers only: customerAuth signs the customer in, and each customer has a
 * budget for quotes and for placing orders (the order budget is shared with the older POST /api/orders).
 * Controller: controllers/checkoutController.ts.
 */
import { Router } from 'express';
import { customerAuth } from '../middleware/auth.js';
import { perAccount } from '../middleware/rateLimit.js';
import { checkoutController as controller } from '../controllers/checkoutController.js';
import type { AppConfig } from '../types.js';

export function checkoutRoutes(config: AppConfig) {
  const router = Router(); const auth = customerAuth(config);
  const limits = config.requestLimits;
  // One checkout for every seller (since 2026-12-22). One path segment, so it never meets the seller routes below.
  router.get('/quote', auth, perAccount('checkout-quote', limits.quote), controller.quoteAll);
  router.post('/orders', auth, perAccount('place-order', limits.placeOrder), controller.placeAll);
  router.get('/:vendorSlug/quote', auth, perAccount('checkout-quote', limits.quote), controller.quote);
  router.post('/:vendorSlug/orders', auth, perAccount('place-order', limits.placeOrder), controller.place);
  return router;
}
