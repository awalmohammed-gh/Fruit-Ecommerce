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
import { ipLimit, perAccount, perVendor } from '../middleware/rateLimit.js';
import { listingQuota, restoredListingQuota } from '../middleware/vendorQuotas.js';
import { productsFor } from '../controllers/productController.js';
import { uploadController } from '../controllers/uploadController.js';
import { acceptUpload } from '../middleware/uploads.js';
import { sellerApplicationController } from '../controllers/sellerApplicationController.js';
import { vendorController } from '../controllers/vendorController.js';
import { vendorOnboardingController as onboarding } from '../controllers/vendorOnboardingController.js';
import { vendorStaff } from '../controllers/vendorStaffController.js';
import { vendorOrders } from '../controllers/vendorOrdersController.js';
import { vendorOverview } from '../controllers/vendorOverviewController.js';
import { vendorNotifications } from '../controllers/vendorNotificationsController.js';
import { sellerPreorders } from '../controllers/preorderController.js';
import { sellerAgreements } from '../controllers/sellerAgreementController.js';
import { sellerEarnings } from '../controllers/sellerEarningsController.js';
import { sellerBoostController as boosts } from '../controllers/boostController.js';
import type { AppConfig } from '../types.js';

export function vendorRoutes(config: AppConfig) {
  const router = Router();
  const workspace = Router({ mergeParams: true });
  const products = productsFor(authorizedVendor);
  const changes = perAccount('vendor-write', { max: 120, windowMs: 60_000 });
  // Phase 18: inside a business's workspace, each change also counts towards that business's shared budget, and
  // the pages that summarise many records have one too (config/rateLimits.ts vendorWrites, vendorReports).
  const teamChanges = [changes, perVendor('vendor-write', config.requestLimits.vendorWrites)];
  const reports = perVendor('vendor-reports', config.requestLimits.vendorReports);
  const directorySearch = ipLimit('vendor-search', config.requestLimits.search);
  router.get('/', (req, res, next) => {
    const { q, view, category, minRating, sort } = req.query;
    const filtered = (typeof q === 'string' && q.trim()) ||
      (view === 'directory' && (category || minRating || sort === 'rating'));
    return filtered ? directorySearch(req, res, next) : next();
  }, vendorController.browse);
  router.get('/mine', customerAuth(config), onboarding.mine);
  // Live changes: when the signed-in user's memberships or businesses last changed (times only), whatever their status.
  router.get('/mine/changes', customerAuth(config), onboarding.changes);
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
  // Counted before the file is read. Size limits and formats per category: config/uploadPolicies.ts.
  router.post('/application/logo', signedIn, applicationUploads, acceptUpload('vendor-logo', 'image'), application.logo);
  router.delete('/application/logo', signedIn, saves, application.removeLogo);
  router.post('/application/cover', signedIn, applicationUploads, acceptUpload('vendor-cover', 'image'), application.cover);
  router.delete('/application/cover', signedIn, saves, application.removeCover);
  router.post('/application/documents', signedIn, applicationUploads, acceptUpload('verification-document', 'document'), application.uploadDocument);
  router.delete('/application/documents/:kind', signedIn, saves, application.removeDocument);
  router.post('/application/submit', signedIn, perAccount('vendor-apply', { max: 8, windowMs: 60 * 60_000 }), application.submit);
  router.get('/invitations', customerAuth(config), vendorStaff.invitations);
  router.post('/invitations/:invitationId/accept', customerAuth(config), changes, vendorStaff.accept);
  router.get('/:vendorSlug/history', customerAuth(config), can('orders:read', 'history'), vendorController.orders);
  router.get('/:vendorSlug/history/:orderId', customerAuth(config), can('orders:read', 'history'), vendorOrders.detail);
  workspace.use(customerAuth(config));
  router.get('/:vendorSlug/profile', vendorController.profile);
  // Any active member of an approved vendor; the handler includes only the sections their permissions allow.
  workspace.get('/overview', can(null), reports, vendorOverview.overview);
  // The sidebar's waiting-work counts; the handler includes only what the member's permissions allow.
  workspace.get('/badges', can(null), vendorOverview.badges);
  workspace.get('/attention', can(null), vendorOverview.attention);
  // Live changes: when this business's areas the member may see last changed (times only).
  workspace.get('/changes', can(null), vendorOverview.changes);
  workspace.get('/products', can('catalog:read'), products.list);
  workspace.get('/products/stats', can('catalog:read'), reports, products.stats);
  workspace.get('/products/:id', can('catalog:read'), products.get);
  workspace.post('/products', can('catalog:write', 'selling'), teamChanges, listingQuota(config.vendorQuotas), products.create);
  workspace.patch('/products/:id', can('catalog:write', 'selling'), teamChanges, restoredListingQuota(config.vendorQuotas), products.update);
  // "Delete" archives: the listing leaves the store, past orders keep their link to it.
  workspace.delete('/products/:id', can('catalog:write', 'selling'), teamChanges, products.archive);
  // Photos go to a Cloudinary folder named after the resolved vendor; counted before the file is read.
  const uploads = perAccount('vendor-upload', config.requestLimits.vendorUpload);
  const teamUploads = [uploads, perVendor('vendor-upload', config.requestLimits.vendorUploads)];
  workspace.post('/uploads/product-image', can('catalog:write', 'selling'), teamUploads, acceptUpload('product-image', 'image'), uploadController.vendorImage('products'));
  workspace.post('/uploads/profile-image', can('settings:write'), teamUploads, acceptUpload('vendor-logo', 'image'), uploadController.vendorImage('profile'));
  // The shop's cover image has a larger limit than the logo (config/uploadPolicies.ts).
  workspace.post('/uploads/cover-image', can('settings:write'), teamUploads, acceptUpload('vendor-cover', 'image'), uploadController.vendorImage('cover'));
  workspace.get('/orders', can('orders:read'), vendorController.orders);
  workspace.patch('/orders/:orderId/status', can('orders:write'), teamChanges, vendorOrders.status);
  // Pre-orders: recording goods and changing the date touch both the listing and its orders, so they need both
  // permissions. They go on while a seller is paused: customers are already waiting.
  const changePreorders = [can('catalog:write'), can('orders:write'), ...teamChanges];
  workspace.get('/preorders', can('orders:read'), sellerPreorders.list);
  workspace.post('/preorders/:productId/:variantId/arrivals', changePreorders, sellerPreorders.arrival);
  workspace.patch('/preorders/:productId/:variantId/date', changePreorders, sellerPreorders.date);
  workspace.get('/analytics', can('analytics:read'), reports, vendorOrders.analytics);
  // Money: what the business earned, the percentages that count for it, and (the owner only) where it is paid. Earnings
  // stay readable while a business is suspended: it is still owed for delivered orders.
  workspace.get('/commission', can('catalog:read'), sellerEarnings.commission);
  workspace.get('/earnings', can('earnings:read', 'history'), reports, sellerEarnings.earnings);
  workspace.get('/earnings/chart', can('earnings:read', 'history'), reports, sellerEarnings.chart);
  workspace.get('/earnings/orders', can('earnings:read', 'history'), reports, sellerEarnings.orders);
  // Product Boosts (paid Sponsored Products): every member sees them; only the owner pays, and only while selling.
  const boostPayments = perAccount('vendor-boost-payment', { max: 20, windowMs: 15 * 60_000 });
  workspace.get('/boosts', can('catalog:read'), boosts.overview);
  workspace.get('/boosts/summary', can('catalog:read'), boosts.summary);
  workspace.post('/boosts', can('payouts:write', 'selling'), teamChanges, boostPayments, boosts.buy);
  workspace.post('/boosts/:id/code', can('payouts:write', 'selling'), teamChanges, boostPayments, boosts.code);
  workspace.post('/boosts/:id/check', can('payouts:write', 'history'), teamChanges, boosts.check);
  workspace.post('/boosts/:id/cancel', can('payouts:write', 'history'), teamChanges, boosts.cancel);
  workspace.delete('/boosts/:id', can('payouts:write', 'history'), teamChanges, boosts.remove);
  workspace.put('/payout-details', can('payouts:write', 'history'), perAccount('vendor-payout-details', { max: 10, windowMs: 15 * 60_000 }), sellerEarnings.payoutDetails);
  // Asking GreenFarm for the money that is ready, and taking that back. Open while suspended: the money is still theirs.
  const withdrawals = perAccount('vendor-withdrawals', { max: 10, windowMs: 15 * 60_000 });
  workspace.post('/withdrawal', can('payouts:write', 'history'), withdrawals, sellerEarnings.withdraw);
  workspace.delete('/withdrawal', can('payouts:write', 'history'), withdrawals, sellerEarnings.stopWithdrawal);
  // The agreements: every member may read them, only the owner (payouts:write) accepts. Open while suspended, like the money.
  workspace.get('/agreements', can(null, 'history'), sellerAgreements.list);
  workspace.post('/agreements', can('payouts:write', 'history'), teamChanges, sellerAgreements.accept);
  workspace.get('/members', can('members:invite'), vendorStaff.members);
  workspace.post('/members/invitations', can('members:invite'), perAccount('vendor-invitations', { max: 20, windowMs: 60 * 60_000 }), vendorStaff.invite);
  workspace.post('/members/invitations/cancel', can('members:invite'), teamChanges, vendorStaff.cancelInvitation);
  workspace.patch('/members/:memberId', can('members:invite'), teamChanges, vendorStaff.change);
  workspace.get('/settings', can('settings:read'), vendorController.settings);
  workspace.patch('/settings', can('settings:write'), teamChanges, vendorController.updateSettings);
  workspace.patch('/profile', can('settings:write'), teamChanges, onboarding.updateProfile);
  workspace.get('/activity', can('activity:read'), vendorController.activity);
  workspace.get('/notifications', can(null, 'history'), vendorNotifications.list);
  workspace.get('/notifications/unread-count', can(null, 'history'), vendorNotifications.count);
  workspace.patch('/notifications/read-all', can(null, 'history'), teamChanges, vendorNotifications.readAll);
  workspace.patch('/notifications/dismiss', can(null, 'history'), teamChanges, vendorNotifications.dismiss);
  workspace.patch('/notifications/:id/read', can(null, 'history'), teamChanges, vendorNotifications.read);
  workspace.patch('/notifications/:id/unread', can(null, 'history'), teamChanges, vendorNotifications.unread);
  router.use('/:vendorSlug', workspace);
  return router;
}
