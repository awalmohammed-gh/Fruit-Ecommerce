import { Router } from 'express';
import { customerAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import { perAccount } from '../middleware/rateLimit.js';
import { cartController as cart } from '../controllers/cartController.js';
import type { AppConfig } from '../types.js';

export function cartRoutes(config: AppConfig) {
  const router = Router();
  router.use(customerAuth(config));
  router.use((req, _res, next) => {
    // Detect a shared cookie changing accounts before a queued frontend request reaches the server.
    const expected = req.get('X-Cart-Owner');
    if (expected && expected !== String(req.user._id)) throw new HttpError(409, 'Your account changed. Please reload your cart.');
    next();
  });
  // Changes only: reading the cart is cheap and happens on every page load.
  const changes = perAccount('cart', config.requestLimits.cart);
  router.get('/', cart.list);
  router.post('/', changes, cart.add);
  // A line is one selling option of a product. The shorter addresses serve pages opened before options existed.
  router.patch('/:productId/:variantId', changes, cart.update);
  router.delete('/:productId/:variantId', changes, cart.remove);
  router.patch('/:productId', changes, cart.update);
  router.delete('/:productId', changes, cart.remove);
  router.delete('/', changes, cart.clear);
  return router;
}
