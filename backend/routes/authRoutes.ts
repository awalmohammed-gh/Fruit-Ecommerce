import { Router } from 'express';
import { customerAuth, requireAdminEntry } from '../middleware/auth.js';
import { ipLimit, perAccount, perIp } from '../middleware/rateLimit.js';
import { authController } from '../controllers/authController.js';
import { passwordResetController } from '../controllers/passwordResetController.js';
import { signUpController } from '../controllers/signUpController.js';
import type { AppConfig } from '../types.js';
import multer from 'multer';
import { customerSettingsController } from '../controllers/customerSettingsController.js';
import { HttpError } from '../middleware/errors.js';
import { formLimits } from '../middleware/multer.js';
const photo = multer({ storage: multer.memoryStorage(), limits: { ...formLimits, fileSize: 5 * 1024 * 1024 }, fileFilter: (_req, file, next) => {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) return next(new HttpError(400, 'Choose a JPG, PNG or WebP image'));
  next(null, true);
} });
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
  // Restores the sign-in after a refresh: { user: null } when nobody is signed in.
  router.get('/me', controller.current);
  // Phase 17: a budget per customer for profile, preference and photo-removal changes.
  const profileChanges = perAccount('profile-change', config.requestLimits.accountChange);
  router.patch('/profile', customer, owner, profileChanges, controller.updateProfile);
  // Counted before the upload is read, so a blocked request never streams a photo to Cloudinary.
  router.patch('/profile/avatar', customer, owner, perAccount('avatar', config.requestLimits.avatar), (req, res, next) => {
    photo.single('image')(req, res, (error: unknown) => {
      if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, 'Photos must be 5 MB or smaller'));
      next(error);
    });
  }, customerSettingsController.avatar);
  router.delete('/profile/avatar', customer, owner, profileChanges, customerSettingsController.removeAvatar);
  router.patch('/preferences', customer, owner, profileChanges, customerSettingsController.preferences);
  router.patch('/password', perIp('password', config.authLimit), customer, owner, controller.changePassword);
  // Forgotten password (customers): a link by email, then a new password with that link. See passwordResetController.
  const reset = passwordResetController(config);
  router.post('/forgot-password', ipLimit('password-reset-request', config.requestLimits.passwordResetRequest), reset.requestReset);
  router.post('/reset-password/validate', ipLimit('password-reset-validate', config.requestLimits.passwordResetToken), reset.validateToken);
  router.post('/reset-password', ipLimit('password-reset', config.requestLimits.passwordResetToken), reset.resetPassword);
  // The secret admin sign-in address (ADMIN_LOGIN_PATH): the storefront asks whether an unknown address is it, and
  // the sign-in itself answers 404 unless the request names it. See middleware/auth.ts adminLoginPath.
  router.post('/admin/entry', perIp('admin-entry', 60), controller.adminEntry);
  router.post('/admin/login', requireAdminEntry(config), perIp('admin-login', config.authLimit), controller.adminLogin);
  router.post('/admin/logout', controller.adminLogout);
  router.get('/admin/me', controller.adminCurrent);
  return router;
}
