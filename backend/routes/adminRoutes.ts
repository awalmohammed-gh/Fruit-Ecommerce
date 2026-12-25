/**
 * Platform-only administration, including vendor approval and membership grants, and (Phase 10) the marketplace
 * listings page and review queue: /marketplace/products is read-only with catalog:read or catalog:write, and decisions
 * on a seller's listing go through /vendors/:vendorId/products/:id/moderation with catalog:write. Shopper reports on a
 * listing are read with catalog:read and dismissed with catalog:write (Phase 10 step 3). The featured
 * sellers (/marketplace/featured, Phase 10 step 4) and the paid Product Boosts (/marketplace/boosts; packages by the
 * Super Admin only) are read and saved with marketplace:manage, and so are the
 * promotion campaigns (/marketplace/promotions, Phase 10 step 5), whose changes are also rate limited per account.
 * The moderation log (/marketplace/moderation-log, Phase 10 step 6) is read-only and needs activity:read.
 * Phase 14 (platform administration): /overview gives any operator the dashboard figures their permissions cover;
 * /vendors/:vendorId/performance needs vendors:read or vendors:manage and is recorded in the seller's activity;
 * /audit-log needs activity:read (administrator changes only for the super admin); /notifications/broadcasts needs
 * notifications:broadcast. The admin orders list also takes a validated ?vendor filter (adminOrderController.ts).
 */
import { Router } from 'express';
import { adminAuth } from '../middleware/auth.js';
import { confirmPassword, requireRecentPassword } from '../middleware/recentPassword.js';
import { acceptUpload } from '../middleware/uploads.js';
import { adminNewOrderController as newOrder } from '../controllers/adminNewOrderController.js';
import { customerController as customers } from '../controllers/customerController.js';
import { platformCategory, uploadController } from '../controllers/uploadController.js';
import { adminOrderController as orders } from '../controllers/adminOrderController.js';
import { deliveryAdminController } from '../controllers/deliveryAdminController.js';
import { contentController as content } from '../controllers/contentController.js';
import type { AppConfig } from '../types.js';
import { adminSettingsController } from '../controllers/adminSettingsController.js';
import { twoStepController } from '../controllers/twoStepController.js';
import { perAccount, perIp } from '../middleware/rateLimit.js';
import { vendorAdminController as vendors } from '../controllers/vendorController.js';
import { moderateVendorProduct } from '../controllers/productController.js';
import { marketplaceListingsController as listings } from '../controllers/marketplaceListingsController.js';
import { listingReportController as reports } from '../controllers/listingReportController.js';
import { featuredController as featured } from '../controllers/featuredController.js';
import { promotionController as promotions } from '../controllers/promotionController.js';
import { moderationLogController as moderationLog } from '../controllers/moderationLogController.js';
import { vendorOnboardingController as onboarding } from '../controllers/vendorOnboardingController.js';
import { adminSellerApplicationController as applications } from '../controllers/adminSellerApplicationController.js';
import { requirePlatformPermission as can, requireFlyerOwner, requireSuperAdmin, requireFinanceOwner, requirePaymentOwner, requireDeliveryFeeOwner, requireAdvertApproval } from '../middleware/platformAuth.js';
import { adminBoostController as adminBoosts } from '../controllers/boostController.js';
import { brandController as brands } from '../controllers/brandController.js';
import { platformAdministrators } from '../controllers/platformAdministrators.js';
import { deliveryRateController as deliveryRates } from '../controllers/deliveryRateController.js';
import { riderPaymentController as riderPayments } from '../controllers/riderPaymentController.js';
import { financeController as finance } from '../controllers/financeController.js';
import { sellingUnitController as sellingUnits } from '../controllers/sellingUnitController.js';
import { productTypeController as productTypes } from '../controllers/productTypeController.js';
import { platformDashboardController as platform } from '../controllers/platformDashboardController.js';
import { platformPreorders as preorders } from '../controllers/preorderController.js';
// Everything here is admin-only management data.
export function adminRoutes(config: AppConfig) {
  const router = Router(); router.use(adminAuth(config)); const delivery = deliveryAdminController(config);
  const settings = adminSettingsController(config);
  const twoStep = twoStepController(config);
  const vendorChanges = perAccount('admin-vendor-change', { max: 60, windowMs: 60_000 });
  const administrators = platformAdministrators(config);
  const operatorChanges = perAccount('platform-admin-change', { max: 30, windowMs: 60_000 });
  router.get('/administrators', requireSuperAdmin, administrators.list);
  router.get('/administrators/activity', requireSuperAdmin, administrators.activity);
  // With the password again: a new administrator, or a new password for one, is another way to GreenFarm's money.
  router.post('/administrators', requireSuperAdmin, requireRecentPassword, operatorChanges, administrators.create);
  router.patch('/administrators/:operatorId', requireSuperAdmin, requireRecentPassword, operatorChanges, administrators.update);
  router.post('/administrators/:operatorId/revoke-sessions', requireSuperAdmin, operatorChanges, administrators.revoke);
  const readVendors = can('vendors:read', 'vendors:manage');
  const manageVendors = can('vendors:manage');
  // Seller onboarding redesign: the application review queue. Reading needs vendors:read; every decision and every
  // document link needs vendors:manage.
  router.get('/seller-applications', readVendors, applications.list);
  router.get('/seller-applications/:id', readVendors, applications.detail);
  router.get('/seller-applications/:id/documents/:kind', manageVendors, applications.document);
  router.post('/seller-applications/:id/start-review', manageVendors, vendorChanges, applications.startReview);
  router.post('/seller-applications/:id/request-changes', manageVendors, vendorChanges, applications.requestChanges);
  router.post('/seller-applications/:id/reject', manageVendors, vendorChanges, applications.reject);
  router.post('/seller-applications/:id/reopen', manageVendors, vendorChanges, applications.reopen);
  router.post('/seller-applications/:id/approve', manageVendors, vendorChanges, applications.approve);
  router.post('/vendors', manageVendors, vendorChanges, vendors.create);
  router.get('/vendors', readVendors, onboarding.queue);
  router.get('/vendors/:vendorId', readVendors, vendors.inspect);
  router.get('/vendors/:vendorId/activity', can('activity:read'), vendors.activity);
  // Phase 14: one seller's performance figures; each viewing is recorded in the seller's activity.
  router.get('/vendors/:vendorId/performance', readVendors, platform.vendorPerformance);
  // Seller Center Phase C: a five-minute link to a private verification document; each opening is recorded.
  router.get('/vendors/:vendorId/documents/:kind', manageVendors, vendors.document);
  router.patch('/vendors/:vendorId/status', manageVendors, vendorChanges, vendors.status);
  // Phase 10: trusted sellers publish without review; the reason is recorded in the seller's activity.
  router.patch('/vendors/:vendorId/trust', manageVendors, vendorChanges, vendors.trust);
  // Stops or allows a seller's new pre-orders, with a reason; those already placed go on.
  router.patch('/vendors/:vendorId/preorders', manageVendors, vendorChanges, preorders.suspend);
  // With the password again: a seller's owner decides where that seller's money goes.
  router.put('/vendors/:vendorId/members/:userId', manageVendors, requireRecentPassword, vendorChanges, vendors.membership);
  router.patch('/vendors/:vendorId/products/:id/moderation', can('catalog:write'), vendorChanges, moderateVendorProduct);
  // Phase 10: every independent seller's listings and the review queue (read-only; decisions use the route above).
  const readCatalog = can('catalog:read', 'catalog:write');
  router.get('/marketplace/products', readCatalog, listings.list);
  router.get('/marketplace/products/summary', readCatalog, listings.summary);
  router.get('/marketplace/products/:id', readCatalog, listings.get);
  // Shopper reports on a listing (never naming the reporter), and closing them when nothing is wrong.
  router.get('/marketplace/products/:id/reports', readCatalog, reports.forListing);
  router.post('/marketplace/products/:id/reports/dismiss', can('catalog:write'), vendorChanges, reports.dismiss);
  // Phase 17: the admin's own profile and preferences have a budget per account, like a customer's.
  const ownChanges = perAccount('admin-settings-change', config.requestLimits.accountChange);
  router.patch('/account/profile', ownChanges, settings.profile);
  router.patch('/account/password', perIp('admin-password', config.authLimit), settings.password);
  // Opens the actions behind requireRecentPassword for ten minutes.
  router.post('/account/confirm-password', perIp('admin-confirm', config.authLimit), confirmPassword(config));
  // The administrator's own second sign-in step. Under the password's budget, as each asks for it.
  router.get('/account/two-step', twoStep.status);
  router.post('/account/two-step/begin', perIp('admin-password', config.authLimit), twoStep.begin);
  router.post('/account/two-step/enable', perIp('admin-password', config.authLimit), twoStep.enable);
  router.post('/account/two-step/disable', perIp('admin-password', config.authLimit), twoStep.disable);
  router.get('/preferences', settings.preferences);
  router.patch('/preferences', ownChanges, settings.savePreferences);
  const readCustomers = can('customers:read', 'customers:write');
  router.get('/customers', readCustomers, customers.list); router.get('/customers/stats', readCustomers, customers.stats);
  router.get('/customers/:id', readCustomers, customers.get); router.patch('/customers/:id/status', can('customers:write'), customers.setStatus);
  // Every upload goes to Cloudinary. Counted before the file is read.
  router.post('/uploads/image', uploadController.authorize, perAccount('admin-upload', config.requestLimits.adminUpload), acceptUpload(platformCategory, 'image'), uploadController.image);
  const readOrders = can('orders:read', 'orders:write');
  const readReports = can('reports:read');
  const readDelivery = can('delivery:read', 'delivery:write');
  const writeDelivery = can('delivery:write');
  router.get('/orders', readOrders, orders.list); router.get('/orders/summary', readReports, orders.summary);
  router.get('/orders/overview', readOrders, orders.overview);
  // Placing an order for a customer who phones: find their account, price the goods, place it. Before /orders/:id.
  const writeOrders = can('orders:write');
  router.get('/orders/new/customer', writeOrders, perAccount('admin-order-customer', { max: 30, windowMs: 60_000 }), newOrder.customer);
  router.post('/orders/new/quote', writeOrders, perAccount('admin-order-quote', { max: 120, windowMs: 60_000 }), newOrder.quote);
  router.post('/orders', writeOrders, perAccount('admin-order-place', { max: 20, windowMs: 60_000 }), newOrder.place);
  router.patch('/orders/status', writeOrders, vendorChanges, orders.changeStatuses);
  router.get('/orders/revenue', readReports, orders.revenue); router.get('/orders/products', readReports, orders.productRevenue);
  router.get('/orders/:id', readOrders, orders.get); router.patch('/orders/:id/status', writeOrders, orders.updateStatus);
  // Pre-orders: every seller's, and recording goods or a new date for GreenFarm's own products.
  const changePreorders = [can('catalog:write'), can('orders:write'), vendorChanges];
  router.get('/preorders', readOrders, preorders.all); router.get('/preorders/own', readOrders, preorders.list);
  router.post('/preorders/:productId/:variantId/arrivals', changePreorders, preorders.arrival);
  router.patch('/preorders/:productId/:variantId/date', changePreorders, preorders.date);
  router.patch('/orders/:id/partner', writeDelivery, delivery.assign);
  // No GreenFarm rider free yet (tells the customer), and handing an order to the customer's own rider.
  router.post('/orders/:id/no-rider', writeDelivery, orders.noRider); router.post('/orders/:id/handover', writeDelivery, orders.handOver);
  // Delivery management: applications, partners and the assignments they carry.
  // Delivery rates by route (vendor checkout): staff with delivery:write set fees; each change is recorded on the rate.
  router.get('/delivery/rates', readDelivery, deliveryRates.list);
  router.put('/delivery/rates', writeDelivery, perAccount('admin-delivery-rate', { max: 120, windowMs: 60_000 }), deliveryRates.save);
  router.delete('/delivery/rates/:id', writeDelivery, perAccount('admin-delivery-rate', { max: 120, windowMs: 60_000 }), deliveryRates.remove);
  router.get('/delivery/estimate', readDelivery, deliveryRates.estimate);
  // The delivery fee for every route: on or off, the pricing method, the standard fee and the free-delivery level.
  // What every customer pays, so it is the Super Admin's alone and asks for the password again, like the other money rules.
  router.put('/delivery/settings', requireDeliveryFeeOwner, requireRecentPassword, perAccount('admin-delivery-settings', { max: 30, windowMs: 60_000 }), deliveryRates.saveSettings);
  // Payment at the door: rider cash, hand-ins, mobile money checks, and completing a delivery without the code.
  // Each duty has its own part: cash and mobile money are Finance's, completing a delivery is Delivery's, and GreenFarm's
  // number and the cash limit are the Super Admin's alone.
  const readCash = can('finance:read', 'finance:write');
  const paymentLimit = perAccount('admin-rider-payment', { max: 120, windowMs: 60_000 });
  const paymentChanges = [writeDelivery, paymentLimit], cashChanges = [can('finance:write'), paymentLimit];
  router.get('/delivery/cash', readCash, riderPayments.cash); router.get('/delivery/cash/:partnerId', readCash, riderPayments.riderCash);
  router.post('/delivery/cash/:partnerId/hand-in', cashChanges, riderPayments.handIn); router.get('/delivery/hand-ins', readCash, riderPayments.handIns);
  router.get('/delivery/mobile-money', readCash, riderPayments.mobileMoney); router.patch('/delivery/mobile-money/:id', cashChanges, riderPayments.checkMobileMoney);
  router.put('/delivery/payment-settings', requirePaymentOwner, requireRecentPassword, paymentLimit, riderPayments.saveSettings);
  router.post('/orders/:id/complete', paymentChanges, riderPayments.complete);
  router.get('/delivery/shortages', readCash, riderPayments.shortages); router.post('/delivery/shortages/:id/settle', cashChanges, riderPayments.settleShortage);
  // Finance. Looking needs finance:read; paying sellers and refunds finance:write; the rules and percentages are the Super Admin's alone.
  // Everything saved here needs the password again (middleware/recentPassword.ts).
  const readFinance = can('finance:read', 'finance:write');
  const financeChanges = perAccount('admin-finance', { max: 120, windowMs: 60_000 });
  const writeFinance = [can('finance:write'), requireRecentPassword, financeChanges];
  const ownFinance = [requireFinanceOwner, requireRecentPassword, financeChanges];
  router.get('/finance/overview', readFinance, finance.overview);
  router.get('/finance/income', readFinance, finance.income); router.get('/finance/income/payments', readFinance, finance.incomePayments);
  router.get('/finance/settings', readFinance, finance.settings); router.put('/finance/settings', ownFinance, finance.saveSettings);
  router.get('/finance/agreements', readFinance, finance.agreements); router.post('/finance/agreements/remind', ownFinance, finance.remindAgreements);
  router.get('/finance/rates', readFinance, finance.rates); router.get('/finance/rates/products', readFinance, finance.products); router.get('/finance/rates/test', readFinance, finance.testRate); router.get('/finance/rates/history', readFinance, finance.rateHistory);
  router.put('/finance/rates/:scope', ownFinance, finance.saveRate); router.put('/finance/rates/:scope/:id', ownFinance, finance.saveRate);
  router.get('/finance/sellers', readFinance, finance.sellers); router.get('/finance/sellers/:vendorId', readFinance, finance.seller);
  router.post('/finance/sellers/:vendorId/payouts', writeFinance, finance.pay); router.post('/finance/sellers/:vendorId/corrections', writeFinance, finance.correct);
  router.post('/finance/sellers/:vendorId/withdrawal/refuse', writeFinance, finance.refuseWithdrawal);
  router.get('/finance/payouts', readFinance, finance.payouts);
  router.post('/finance/payouts/:id/check', writeFinance, finance.checkPayout); router.post('/finance/payouts/:id/code', writeFinance, finance.confirmPayout);
  // Before /:result: a second person approves a staff member's payment (security audit GF-05).
  router.post('/finance/payouts/:id/approve', writeFinance, finance.approve);
  router.post('/finance/payouts/:id/:result', writeFinance, finance.finish);
  router.get('/finance/refunds', readFinance, finance.refunds); router.get('/finance/refunds/order/:number', readFinance, finance.refundable);
  router.post('/finance/refunds/sums', readFinance, finance.refundSums); router.post('/finance/refunds', writeFinance, finance.refund);
  router.post('/finance/refunds/:id/charge/:decision', writeFinance, finance.decideSellerCharge);
  // Brands' payments for adverts: Finance confirms the money it has seen (never the people who prepare the advert).
  router.get('/finance/brand-payments', readFinance, brands.payments);
  router.post('/finance/brand-payments/:id/confirm', writeFinance, brands.confirmPayment); router.post('/finance/brand-payments/:id/undo', writeFinance, brands.undoPayment);
  router.get('/delivery/applications', readDelivery, delivery.applications); router.get('/delivery/applications/:id', readDelivery, delivery.application);
  router.patch('/delivery/applications/:id/status', writeDelivery, delivery.review);
  router.post('/delivery/applications/:id/activation-code', writeDelivery, delivery.activationCode);
  router.get('/delivery/partners', readDelivery, delivery.partners);
  router.get('/delivery/overview', readDelivery, delivery.overview); router.get('/delivery/activity', readDelivery, delivery.activity);
  router.get('/delivery/map', readDelivery, delivery.map);
  // Several orders to their riders at once; one order is PATCH /orders/:id/partner above.
  router.post('/delivery/assign', writeDelivery, perAccount('admin-delivery-assign', { max: 60, windowMs: 60_000 }), delivery.assignMany);
  // Orders that need a rider, for delivery staff, who don't have the Orders page.
  router.get('/delivery/orders', readDelivery, delivery.waiting); router.get('/delivery/orders/:id', readDelivery, delivery.order);
  router.get('/delivery/assignments', readDelivery, delivery.assignments); router.get('/delivery/assignments/:id', readDelivery, delivery.assignment);
  // The units products are sold in (kilogram, bag, olonka...), under the same permission as categories.
  const taxonomy = can('categories:manage');
  const unitChanges = perAccount('admin-selling-unit', { max: 60, windowMs: 60_000 });
  router.get('/selling-units', taxonomy, sellingUnits.list);
  router.post('/selling-units', taxonomy, unitChanges, sellingUnits.create);
  router.patch('/selling-units/:code', taxonomy, unitChanges, sellingUnits.update);
  // What products are (rice, eggs, bottled water...) and how each is sold. Subcategories come first: "subcategories" isn't a type code.
  const typeChanges = perAccount('admin-product-type', { max: 60, windowMs: 60_000 });
  router.get('/product-types', taxonomy, productTypes.list);
  router.post('/product-types/subcategories', taxonomy, typeChanges, productTypes.createSubcategory);
  router.patch('/product-types/subcategories/:code', taxonomy, typeChanges, productTypes.updateSubcategory);
  router.post('/product-types', taxonomy, typeChanges, productTypes.create);
  router.patch('/product-types/:code', taxonomy, typeChanges, productTypes.update);
  // Storefront content (Settings): hero, store info, section text, ads, and promotional banners.
  const marketplace = can('marketplace:manage');
  router.get('/content', marketplace, content.get); router.put('/content/:block', marketplace, content.save);
  router.get('/banners', marketplace, content.banners); router.post('/banners', marketplace, content.createBanner);
  router.put('/banners/:id', marketplace, content.updateBanner);
  router.patch('/banners/:id/status', marketplace, content.setBannerActive); router.delete('/banners/:id', marketplace, content.removeBanner);
  // Featured sellers on the home page and the vendor directory; each save records who made it.
  router.get('/marketplace/featured', marketplace, featured.get);
  router.put('/marketplace/featured', marketplace, vendorChanges, featured.save);
  // Product Boosts (paid Sponsored Products): staff see and stop them; only the Super Admin sets packages and prices.
  router.get('/marketplace/boosts', marketplace, adminBoosts.list);
  router.put('/marketplace/boosts/settings', requireSuperAdmin, vendorChanges, adminBoosts.saveSettings);
  router.put('/marketplace/boosts/flyer', requireFlyerOwner, vendorChanges, adminBoosts.saveFlyer);
  router.post('/marketplace/boosts/:id/stop', marketplace, vendorChanges, adminBoosts.stop);
  router.delete('/marketplace/boosts/:id', requireSuperAdmin, vendorChanges, adminBoosts.remove);
  router.post('/marketplace/boosts/:id/restore', requireSuperAdmin, vendorChanges, adminBoosts.restore);
  // Brand advertising: only the Super Admin approves or sends back; money is confirmed by Paystack or Finance (above).
  const brandChanges = [marketplace, perAccount('admin-brand-change', { max: 60, windowMs: 60_000 })];
  router.get('/marketplace/brand-enquiries', marketplace, brands.enquiries); router.patch('/marketplace/brand-enquiries/:id', brandChanges, brands.setEnquiry);
  router.post('/marketplace/brand-enquiries/:id/approve', requireAdvertApproval, brandChanges, brands.approveEnquiry);
  router.post('/marketplace/brand-enquiries/:id/send-back', requireAdvertApproval, brandChanges, brands.sendBackEnquiry);
  router.get('/marketplace/brand-settings', marketplace, brands.settings); router.put('/marketplace/brand-settings', requireAdvertApproval, brandChanges, brands.saveSettings);
  router.get('/marketplace/brands', marketplace, brands.brands); router.post('/marketplace/brands', brandChanges, brands.createBrand);
  router.put('/marketplace/brands/:id', brandChanges, brands.updateBrand); router.patch('/marketplace/brands/:id/status', brandChanges, brands.setBrandStatus);
  router.get('/marketplace/brand-campaigns', marketplace, brands.campaigns); router.post('/marketplace/brand-campaigns', brandChanges, brands.createCampaign);
  router.put('/marketplace/brand-campaigns/:id', brandChanges, brands.updateCampaign);
  router.get('/marketplace/brand-campaigns/:id/results', marketplace, brands.results);
  router.post('/marketplace/brand-campaigns/:id/approve', requireAdvertApproval, brandChanges, brands.approve);
  router.post('/marketplace/brand-campaigns/:id/send-back', requireAdvertApproval, brandChanges, brands.sendBack);
  router.post('/marketplace/brand-campaigns/:id/submit', brandChanges, brands.submit); router.post('/marketplace/brand-campaigns/:id/reopen', brandChanges, brands.reopen);
  router.post('/marketplace/brand-campaigns/:id/pause', brandChanges, brands.pause); router.post('/marketplace/brand-campaigns/:id/resume', brandChanges, brands.resume);
  router.post('/marketplace/brand-campaigns/:id/move', brandChanges, brands.move); router.post('/marketplace/brand-campaigns/:id/pay-link', brandChanges, brands.payLink);
  router.post('/marketplace/brand-campaigns/:id/results-link', brandChanges, brands.resultsLink); router.post('/marketplace/brand-campaigns/:id/results-link/new', brandChanges, brands.newResultsLink);
  router.post('/marketplace/brand-campaigns/:id/cancel', brandChanges, brands.cancel);
  // Deleting adverts of every kind is the Super Admin's alone.
  router.delete('/marketplace/brand-campaigns/:id', requireSuperAdmin, brandChanges, brands.deleteCampaign); router.post('/marketplace/brand-campaigns/:id/restore', requireSuperAdmin, brandChanges, brands.restoreCampaign);
  router.delete('/marketplace/brand-enquiries/:id', requireSuperAdmin, brandChanges, brands.deleteEnquiry); router.delete('/marketplace/brands/:id', requireSuperAdmin, brandChanges, brands.deleteBrand);
  // Phase 10 step 5: promotion campaigns over sellers' own discounts. Prices are never changed here.
  const campaignChanges = perAccount('admin-campaign-change', { max: 60, windowMs: 60_000 });
  router.get('/marketplace/promotions', marketplace, promotions.list);
  router.post('/marketplace/promotions', marketplace, campaignChanges, promotions.create);
  router.get('/marketplace/promotions/:id', marketplace, promotions.get);
  router.patch('/marketplace/promotions/:id', marketplace, campaignChanges, promotions.update);
  router.post('/marketplace/promotions/:id/publish', marketplace, campaignChanges, promotions.publish);
  router.post('/marketplace/promotions/:id/end', marketplace, campaignChanges, promotions.end);
  router.delete('/marketplace/promotions/:id', marketplace, campaignChanges, promotions.remove);
  // Phase 10 step 6: every platform decision about sellers, listings, reports and promotions, newest first.
  router.get('/marketplace/moderation-log', can('activity:read'), moderationLog.list);
  // Phase 14: the dashboard overview (blocks follow the operator's permissions), the audit log and sent broadcasts.
  router.get('/overview', platform.overview);
  // The sidebar badges: like the overview, any operator, with only their own duties' counts.
  router.get('/overview/badges', platform.badges);
  // "Needs Your Attention" on the dashboard: the same rule, only the operator's own duties' work.
  router.get('/overview/attention', platform.attention);
  // Live changes: when the areas the operator may see last changed, so open screens load again by themselves.
  router.get('/overview/changes', platform.changes);
  router.get('/audit-log', can('activity:read'), platform.auditLog);
  router.get('/notifications/broadcasts', can('notifications:broadcast'), platform.broadcasts);
  return router;
}
