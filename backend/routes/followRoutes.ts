/**
 * /api/follows: the signed-in customer's followed stores (controllers/followController.ts). Module: following stores.
 * Reading needs a customer sign-in; following and unfollowing also have a budget per account, so a script on a
 * stolen sign-in can't churn follower counts.
 */
import { Router } from 'express';
import { customerAuth } from '../middleware/auth.js';
import { perAccount } from '../middleware/rateLimit.js';
import { followController as controller } from '../controllers/followController.js';
import type { AppConfig } from '../types.js';

export function followRoutes(config: AppConfig) {
  const router = Router();
  const customer = customerAuth(config);
  const changes = perAccount('follow-change', { max: 60, windowMs: 15 * 60_000 });
  router.get('/', customer, controller.list);
  router.get('/:slug', customer, controller.show);
  router.put('/:slug', customer, changes, controller.follow);
  router.delete('/:slug', customer, changes, controller.unfollow);
  return router;
}
