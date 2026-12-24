import { Router } from 'express';
import { deliveryPartnerAuth } from '../middleware/auth.js';
import { ipLimit, perAccount, perIp } from '../middleware/rateLimit.js';
import { deliveryController } from '../controllers/deliveryController.js';
import { passwordResetController } from '../controllers/passwordResetController.js';
import { momoController } from '../controllers/momoController.js';
import type { AppConfig } from '../types.js';
// Delivery partners: a separate account system from customers (own login, cookie and middleware).
export function deliveryRoutes(config: AppConfig) {
  const router = Router(); const controller = deliveryController(config); const partner = deliveryPartnerAuth(config);
  // Public
  router.post('/application', perIp('partner-application', config.authLimit), controller.apply);
  router.post('/application/status', perIp('partner-status', config.authLimit), controller.status);
  router.post('/activate', perIp('partner-activate', config.authLimit), controller.activate);
  router.post('/login', perIp('partner-login', config.authLimit), controller.login); router.post('/logout', controller.logout);
  // Forgotten password: a link by email, as for customers (authRoutes.ts) and within the same limits per address.
  const reset = passwordResetController(config, 'partner');
  router.post('/forgot-password', ipLimit('password-reset-request', config.requestLimits.passwordResetRequest), reset.requestReset);
  router.post('/reset-password/validate', ipLimit('password-reset-validate', config.requestLimits.passwordResetToken), reset.validateToken);
  router.post('/reset-password', ipLimit('password-reset', config.requestLimits.passwordResetToken), reset.resetPassword);
  // Restores the sign-in after a refresh: { partner: null } when nobody is signed in.
  router.get('/me', controller.me);
  // Signed-in, approved and active partners
  // Phase 17: each partner's own changes (profile and delivery steps) have a budget.
  const changes = perAccount('delivery-change', config.requestLimits.deliveryChange);
  router.get('/profile', partner, controller.profile); router.patch('/profile', partner, changes, controller.updateProfile);
  router.patch('/password', partner, changes, controller.changePassword); router.post('/logout-everywhere', partner, controller.logoutEverywhere);
  router.get('/summary', partner, controller.summary); router.get('/badges', partner, controller.badges); router.get('/changes', partner, controller.changes); router.get('/attention', partner, controller.attention); router.get('/deliveries', partner, controller.deliveries); router.get('/history-totals', partner, controller.historyTotals);
  router.get('/deliveries/:id', partner, controller.delivery);
  router.patch('/deliveries/:id/status', partner, changes, controller.advance);
  // At the customer's address: an older page's "I've arrived" (the customer is told), and mobile money at the door:
  // the rider sends the request to the customer's number, types a one-time code if the network sends one, checks or cancels.
  router.post('/deliveries/:id/arrived', partner, changes, controller.arrived);
  const momo = momoController(config); const momoLimit = perAccount('momo', config.requestLimits.momo);
  router.post('/deliveries/:id/momo', partner, momoLimit, momo.riderCharge); router.post('/deliveries/:id/momo/code', partner, momoLimit, momo.riderCode);
  router.post('/deliveries/:id/momo/check', partner, momoLimit, momo.riderCheck); router.post('/deliveries/:id/momo/cancel', partner, momoLimit, momo.riderCancel);
  router.post('/deliveries/:id/decline', partner, changes, controller.decline); router.post('/deliveries/:id/fail', partner, changes, controller.fail);
  // The customer's delivery code: limited per IP here, and per delivery in the controller.
  router.post('/deliveries/:id/code', perIp('delivery-code', config.authLimit), partner, controller.checkCode);
  router.post('/deliveries/:id/deliver', perIp('delivery-code', config.authLimit), partner, controller.deliver);
  router.patch('/deliveries/:id/location', partner, perAccount('location', config.requestLimits.location), controller.location);
  return router;
}
