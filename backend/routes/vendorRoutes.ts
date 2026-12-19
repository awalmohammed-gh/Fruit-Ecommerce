/**
 * Vendor workspace routes. Authentication identifies the user, then vendorAuth checks
 * membership before any scoped resource handler runs.
 * Phase 9 adds the seller notification feed (/notifications), open to every active member of an approved or
 * suspended business; the controller filters notices by the member's own permissions.
 * Seller Center Phase B adds the guided application's endpoints under /application (draft, shop address check, logo
 * and private verification documents; sellerApplicationController). They are registered before the /:vendorSlug
 * routes so "application" is never read as a business address, and every one uses the session's user only.
 * Seller onboarding redesign: the application is saved section by section (PUT /application/sections/:section),
 * confirms older accounts' email by code, takes a logo and a cover picture (5 MB) and is sent with
 * POST /application/submit. The previous POST /apply and /application/draft endpoints are replaced by these; the
 * old form was replaced at the same time, so nothing calls them any more.
 */
import { Router } from 'express';
import { customerAuth } from '../middleware/auth.js';
import { authorizedVendor, vendorAuth as can } from '../middleware/vendorAuth.js';
import { ipLimit, perAccount } from '../middleware/rateLimit.js';
import { productsFor } from '../controllers/productController.js';
import { uploadController } from '../controllers/uploadController.js';
import { coverUpload, documentUpload, singleFile, upload } from '../middleware/multer.js';
import { sellerApplicationController } from '../controllers/sellerApplicationController.js';
import { vendorController } from '../controllers/vendorController.js';
import { vendorOnboardingController as onboarding } from '../controllers/vendorOnboardingController.js';
import { vendorStaff } from '../controllers/vendorStaffController.js';
import { vendorOrders } from '../controllers/vendorOrdersController.js';
import { vendorOverview } from '../controllers/vendorOverviewController.js';
import { vendorNotifications } from '../controllers/vendorNotificationsController.js';
import type { AppConfig } from '../types.js';

export function vendorRoutes(config: AppConfig) {
  const router = Router();
  const workspace = Router({ mergeParams: true });
  const products = productsFor(authorizedVendor);
  const changes = perAccount('vendor-write', { max: 120, windowMs: 60_000 });
  const directorySearch = ipLimit('vendor-search', config.requestLimits.search);
  router.get('/', (req, res, next) => {
    const { q, view, category, minRating, sort } = req.query;
    const filtered = (typeof q === 'string' && q.trim()) ||
      (view === 'directory' && (category || minRating || sort === 'rating'));
    return filtered ? directorySearch(req, res, next) : next();
  }, vendorController.browse);
  router.get('/mine', customerAuth(config), onboarding.mine);
  const application = sellerApplicationController(config);
  const signedIn = customerAuth(config);
  const saves = perAccount('seller-draft', { max: 120, windowMs: 15 * 60_000 });
  const applicationUploads = perAccount('seller-application-upload', config.requestLimits.vendorUpload);
  const emailCodes = perAccount('seller-email-code', { max: 6, windowMs: 60 * 60_000 });
  router.get('/application/agreements', application.agreements);
  router.get('/application', signedIn, application.show);
  router.delete('/application', signedIn, saves, application.discard);
  router.put('/application/sections/:section', signedIn, saves, application.saveSection);
  router.post('/application/email-code', signedIn, emailCodes, application.sendEmailCode);
  router.post('/application/verify-email', signedIn, perAccount('seller-email-verify', { max: 20, windowMs: 15 * 60_000 }), application.verifyEmail);
  router.get('/application/slug', signedIn, perAccount('seller-slug-check', { max: 120, windowMs: 15 * 60_000 }), application.slug);
  // Counted before the file is read: the logo is a 2 MB picture, the cover 5 MB, a document up to 4 MB.
  router.post('/application/logo', signedIn, applicationUploads, upload.single('image'), application.logo);
  router.delete('/application/logo', signedIn, saves, application.removeLogo);
  router.post('/application/cover', signedIn, applicationUploads, singleFile(coverUpload, 'image', 'The cover image must be 5 MB or smaller'), application.cover);
  router.delete('/application/cover', signedIn, saves, application.removeCover);
  router.post('/application/documents', signedIn, applicationUploads, singleFile(documentUpload, 'document', 'The file must be 4 MB or smaller'), application.uploadDocument);
  router.delete('/application/documents/:kind', signedIn, saves, application.removeDocument);
  router.post('/application/submit', signedIn, perAccount('vendor-apply', { max: 8, windowMs: 60 * 60_000 }), application.submit);
  router.get('/invitations', customerAuth(config), vendorStaff.invitations);
  router.post('/invitations/:invitationId/accept', customerAuth(config), changes, vendorStaff.accept);
  router.get('/:vendorSlug/history', customerAuth(config), can('orders:read', 'history'), vendorController.orders);
  router.get('/:vendorSlug/history/:orderId', customerAuth(config), can('orders:read', 'history'), vendorOrders.detail);
  workspace.use(customerAuth(config));
  router.get('/:vendorSlug/profile', vendorController.profile);
  // Any active member of an approved vendor; the handler includes only the sections their permissions allow.
  workspace.get('/overview', can(null), vendorOverview.overview);
  workspace.get('/products', can('catalog:read'), products.list);
  workspace.get('/products/stats', can('catalog:read'), products.stats);
  workspace.get('/products/:id', can('catalog:read'), products.get);
  workspace.post('/products', can('catalog:write', 'selling'), changes, products.create);
  workspace.patch('/products/:id', can('catalog:write', 'selling'), changes, products.update);
  // "Delete" archives: the listing leaves the store, past orders keep their link to it.
  workspace.delete('/products/:id', can('catalog:write', 'selling'), changes, products.archive);
  // Photos go to a Cloudinary folder named after the resolved vendor; counted before the file is read.
  const uploads = perAccount('vendor-upload', config.requestLimits.vendorUpload);
  workspace.post('/uploads/product-image', can('catalog:write', 'selling'), uploads, upload.single('image'), uploadController.vendorImage('products'));
  workspace.post('/uploads/profile-image', can('settings:write'), uploads, upload.single('image'), uploadController.vendorImage('profile'));
  // Seller onboarding redesign: the shop's cover image may be up to 5 MB (other pictures stay at 2 MB).
  workspace.post('/uploads/cover-image', can('settings:write'), uploads, singleFile(coverUpload, 'image', 'The cover image must be 5 MB or smaller'), uploadController.vendorImage('profile'));
  workspace.get('/orders', can('orders:read'), vendorController.orders);
  workspace.patch('/orders/:orderId/status', can('orders:write'), changes, vendorOrders.status);
  workspace.get('/analytics', can('analytics:read'), vendorOrders.analytics);
  workspace.get('/members', can('members:invite'), vendorStaff.members);
  workspace.post('/members/invitations', can('members:invite'), perAccount('vendor-invitations', { max: 20, windowMs: 60 * 60_000 }), vendorStaff.invite);
  workspace.patch('/members/:memberId', can('members:invite'), changes, vendorStaff.change);
  workspace.get('/settings', can('settings:read'), vendorController.settings);
  workspace.patch('/settings', can('settings:write'), changes, vendorController.updateSettings);
  workspace.patch('/profile', can('settings:write'), changes, onboarding.updateProfile);
  workspace.get('/activity', can('activity:read'), vendorController.activity);
  workspace.get('/notifications', can(null, 'history'), vendorNotifications.list);
  workspace.get('/notifications/unread-count', can(null, 'history'), vendorNotifications.count);
  workspace.patch('/notifications/read-all', can(null, 'history'), changes, vendorNotifications.readAll);
  workspace.patch('/notifications/:id/read', can(null, 'history'), changes, vendorNotifications.read);
  router.use('/:vendorSlug', workspace);
  return router;
}
