/** Public category reads and a separate platform taxonomy permission for management. */
import { Router } from 'express';
import { adminAuth } from '../middleware/auth.js';
import { categoryController as controller } from '../controllers/categoryController.js';
import type { AppConfig } from '../types.js';
import { requirePlatformPermission as can } from '../middleware/platformAuth.js';
export function categoryRoutes(config: AppConfig) {
  const router = Router(); const admin = adminAuth(config);
  router.get('/', controller.publicList);
  const manage = can('categories:manage');
  router.get('/manage', admin, manage, controller.list);
  router.post('/', admin, manage, controller.create);
  router.patch('/:id', admin, manage, controller.update);
  router.delete('/:id', admin, manage, controller.remove);
  return router;
}
