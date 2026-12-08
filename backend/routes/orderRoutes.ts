import { Router } from 'express';
import { customerAuth } from '../middleware/auth.js';
import { ipLimit, perAccount } from '../middleware/rateLimit.js';
import { orderController } from '../controllers/orderController.js';
import type { AppConfig } from '../types.js';
// Customer orders. Pricing and quotes are public so the cart can show real totals before sign-in.
export function orderRoutes(config: AppConfig) {
  const router = Router(); const auth = customerAuth(config); const controller = orderController(config);
  const limits = config.requestLimits;
  router.get('/pricing', controller.pricing); router.post('/quote', ipLimit('quote', limits.quote), controller.quote);
  // Placing and cancelling run a transaction that moves stock and notifies people, so each customer gets a budget.
  router.get('/', auth, controller.mine); router.post('/', auth, perAccount('place-order', limits.placeOrder), controller.create);
  router.get('/:id', auth, controller.get); router.post('/:id/cancel', auth, perAccount('cancel-order', limits.cancelOrder), controller.cancel);
  return router;
}
