/** Account-scoped notification inboxes. Marketplace-wide broadcasts require a separate platform permission. */
import { Router } from 'express';
import { adminAuth, customerAuth, deliveryPartnerAuth } from '../middleware/auth.js';
import { notificationController, notificationIdentity } from '../controllers/notificationController.js';
import { pushController } from '../controllers/pushController.js';
import { HttpError } from '../middleware/errors.js';
import { perAccount } from '../middleware/rateLimit.js';
import type { AccountType } from '../models/Session.js';
import type { AppConfig } from '../types.js';
import { requirePlatformPermission as can, requirePlatformPasswordRotation } from '../middleware/platformAuth.js';

export function notificationRoutes(config: AppConfig, account: AccountType) {
  const router = Router();
  router.use((account === 'customer' ? customerAuth : account === 'admin' ? adminAuth : deliveryPartnerAuth)(config));
  if (account === 'admin') router.use(requirePlatformPasswordRotation);
  router.use((req, _res, next) => {
    const expected = req.get('X-Notification-Owner');
    if (expected && expected !== notificationIdentity(req, account).accountId) throw new HttpError(409, 'Your account changed. Please sign in again.');
    next();
  });
  const notifications = notificationController(account);
  // Web push for this browser (controllers/pushController.ts). Before /:id so "push" is never read as a notice ID.
  const push = pushController(account);
  const pushChanges = perAccount(`push:${account}`, config.requestLimits.pushChange);
  router.post('/push/status', push.status);
  router.post('/push/subscribe', pushChanges, push.subscribe);
  router.patch('/push/preferences', pushChanges, push.preferences);
  router.post('/push/unsubscribe', pushChanges, push.unsubscribe);
  router.post('/push/test', perAccount(`push-test:${account}`, config.requestLimits.pushTest), push.test);
  router.get('/', notifications.list);
  router.get('/unread-count', notifications.count);
  // The Notification Center's inbox (kinds, counts, search) is management's page; the other accounts use the bell.
  if (account === 'admin') router.get('/inbox', notifications.inbox);
  // Phase 17: read and dismiss changes have a budget per account; reading the bell doesn't count.
  const changes = perAccount(`notification-change:${account}`, config.requestLimits.notificationChange);
  router.patch('/read-all', changes, notifications.readAll);
  router.patch('/dismiss', changes, notifications.dismissMany);
  router.patch('/:id/read', changes, notifications.read);
  router.patch('/:id/unread', changes, notifications.unread);
  router.delete('/:id', changes, notifications.dismiss);
  // Only admins may broadcast (the controller refuses everyone else), and each one reaches every customer.
  if (account === 'admin') router.post('/broadcast', can('notifications:broadcast'), perAccount('broadcast', config.requestLimits.broadcast), notifications.broadcast);
  else router.post('/broadcast', notifications.broadcast);
  return router;
}
