import { Router } from 'express';
import { adminAuth, customerAuth, requireAdminEntry } from '../middleware/auth.js';
import { ipLimit, perAccount, perIp } from '../middleware/rateLimit.js';
import { authController } from '../controllers/authController.js';
import { passwordResetController } from '../controllers/passwordResetController.js';
import { signUpController } from '../controllers/signUpController.js';
import type { AppConfig } from '../types.js';
import { customerSettingsController } from '../controllers/customerSettingsController.js';
import { HttpError } from '../middleware/errors.js';
import { acceptUpload } from '../middleware/uploads.js';
// Customer and admin sign-in are separate endpoints with separate cookies. Delivery partners sign in under /api/delivery.
// Each sign-in endpoint has its own per-IP budget (perIp); logins also lock an account after repeated failures.
export function authRoutes(config: AppConfig) {
  const router = Router(); const controller = authController(config); const customer = customerAuth(config);
  const owner: import('express').RequestHandler = (req, _res, next) => {
    const expected = req.get('X-Profile-Owner');
    if (expected && expected !== String(req.user._id)) throw new HttpError(409, 'Your account changed. Please sign in again.');
    next();
  };
  // New customers confirm their email with a code before the account is created (signUpController), unless
  // config.verifySignUps is off (development without email), when /register creates the account at once.
  const signUp = signUpController(config);
  router.post('/register', perIp('register', config.authLimit), config.verifySignUps ? signUp.start : controller.register);
  router.post('/register/verify', perIp('register-verify', config.authLimit), signUp.verify);
  router.post('/register/resend', ipLimit('register-resend', config.requestLimits.signUpResend), signUp.resend);
  router.post('/login', perIp('login', config.authLimit), controller.login);
  router.post('/logout', controller.logout);
  router.post('/logout-everywhere', customer, owner, controller.logoutEverywhere);
  // Restores the sign-in after a refresh: { user: null } when nobody is signed in.
  router.get('/me', controller.current);
  // Phase 17: a budget per customer for profile, preference and photo-removal changes.
  const profileChanges = perAccount('profile-change', config.requestLimits.accountChange);
  router.patch('/profile', customer, owner, profileChanges, controller.updateProfile);
  // Counted before the upload is read, so a blocked request never streams a photo to Cloudinary.
  router.patch('/profile/avatar', customer, owner, perAccount('avatar', config.requestLimits.avatar), acceptUpload('profile-image', 'image'), customerSettingsController.avatar);
  router.delete('/profile/avatar', customer, owner, profileChanges, customerSettingsController.removeAvatar);
  router.patch('/preferences', customer, owner, profileChanges, customerSettingsController.preferences);
  router.patch('/password', perIp('password', config.authLimit), customer, owner, controller.changePassword);
  // Forgotten password (customers): a link by email, then a new password with that link. See passwordResetController.
  const reset = passwordResetController(config, 'customer');
  router.post('/forgot-password', ipLimit('password-reset-request', config.requestLimits.passwordResetRequest), reset.requestReset);
  router.post('/reset-password/validate', ipLimit('password-reset-validate', config.requestLimits.passwordResetToken), reset.validateToken);
  router.post('/reset-password', ipLimit('password-reset', config.requestLimits.passwordResetToken), reset.resetPassword);
  // The secret admin sign-in address (ADMIN_LOGIN_PATH): the storefront asks whether an unknown address is it, and
  // the sign-in itself answers 404 unless the request names it. See middleware/auth.ts adminLoginPath.
  router.post('/admin/entry', perIp('admin-entry', 60), controller.adminEntry);
  router.post('/admin/login', requireAdminEntry(config), perIp('admin-login', config.authLimit), controller.adminLogin);
  router.post('/admin/logout', controller.adminLogout);
  router.post('/admin/logout-everywhere', adminAuth(config), controller.adminLogoutEverywhere);
  router.get('/admin/me', controller.adminCurrent);
  return router;
}
