import { Router } from 'express';
import { customerAuth } from '../middleware/auth.js';
import { perAccount } from '../middleware/rateLimit.js';
import { addressController as controller } from '../controllers/addressController.js';
import type { AppConfig } from '../types.js';
export function addressRoutes(config: AppConfig) {
  const router = Router(); router.use(customerAuth(config));
  // Changes only, per customer (Phase 17); reading is unlimited.
  const changes = perAccount('address-change', config.requestLimits.accountChange);
  router.get('/', controller.list); router.post('/', changes, controller.create);
  router.get('/:id', controller.get); router.patch('/:id', changes, controller.update);
  router.delete('/:id', changes, controller.remove); router.patch('/:id/default', changes, controller.setDefault);
  return router;
}
