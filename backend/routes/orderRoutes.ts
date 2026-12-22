import { Router } from 'express';
import { customerAuth } from '../middleware/auth.js';
import { ipLimit, perAccount } from '../middleware/rateLimit.js';
import { orderController as controller } from '../controllers/orderController.js';
import { momoController } from '../controllers/momoController.js';
import type { AppConfig } from '../types.js';
// Customer orders. Pricing and quotes are public so the cart can show real totals before sign-in.
export function orderRoutes(config: AppConfig) {
  const router = Router(); const auth = customerAuth(config);
  const limits = config.requestLimits; const momo = momoController(config);
  router.get('/pricing', controller.pricing); router.post('/quote', ipLimit('quote', limits.quote), controller.quote);
  // Placing and cancelling run a transaction that moves stock and notifies people, so each customer gets a budget.
  router.get('/', auth, controller.mine); router.post('/', auth, perAccount('place-order', limits.placeOrder), controller.create);
  // A whole checkout (Phase 11): its receipt and seller orders, and cancelling every part that still can be.
  router.get('/checkouts/:id', auth, controller.checkout);
  router.post('/checkouts/:id/cancel', auth, perAccount('cancel-order', limits.cancelOrder), controller.cancelCheckout);
  router.get('/:id', auth, controller.get); router.post('/:id/cancel', auth, perAccount('cancel-order', limits.cancelOrder), controller.cancel);
  // The customer's own rider collecting the order instead of a GreenFarm rider, and going back to delivery.
  router.put('/:id/pickup', auth, perAccount('order-pickup', limits.orderPickup), controller.choosePickup);
  router.delete('/:id/pickup', auth, perAccount('order-pickup', limits.orderPickup), controller.cancelPickup);
  // Customers pay at the door (services/paystack.ts): the order page only checks. Paying or cancelling here answers 410.
  const momoLimit = perAccount('momo', limits.momo);
  router.post('/:id/momo', auth, momoLimit, momo.payAtDoor); router.post('/:id/momo/check', auth, momoLimit, momo.check);
  router.post('/:id/momo/cancel', auth, momoLimit, momo.payAtDoor);
  return router;
}
