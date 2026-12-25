/** Composes the shared GreenFarm API and its distinct platform, customer and vendor routes. */
import { randomUUID } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { HttpError, errorHandler, NOT_FOUND_MESSAGE } from './middleware/errors.js';
import { securityHeaders } from './middleware/securityHeaders.js';
import { adminLoginPath } from './middleware/auth.js';
import { authRoutes } from './routes/authRoutes.js';
import { addressRoutes } from './routes/addressRoutes.js';
import { cartRoutes } from './routes/cartRoutes.js';
import { notificationRoutes } from './routes/notificationRoutes.js';
import { productRoutes } from './routes/productRoutes.js';
import { categoryRoutes } from './routes/categoryRoutes.js';
import { adminRoutes } from './routes/adminRoutes.js';
import { orderRoutes } from './routes/orderRoutes.js';
import { checkoutRoutes } from './routes/checkoutRoutes.js';
import { deliveryRoutes } from './routes/deliveryRoutes.js';
import { contentRoutes } from './routes/contentRoutes.js';
import { homeRoutes } from './routes/homeRoutes.js';
import { searchController } from './controllers/searchController.js';
import { ipLimit } from './middleware/rateLimit.js';
import { vendorRoutes } from './routes/vendorRoutes.js';
import { followRoutes } from './routes/followRoutes.js';
import { wishlistRoutes } from './routes/wishlistRoutes.js';
import { sellingUnitController } from './controllers/sellingUnitController.js';
import { productTypeController } from './controllers/productTypeController.js';
import { seoController } from './controllers/seoController.js';
import { SHARED_PAGES, sharedPage, storefront } from './services/storefront.js';
import { requestLimits } from './config/rateLimits.js';
import { vendorQuotas } from './config/vendorQuotas.js';
import { requestLog, slowRequestMs } from './middleware/requestLog.js';
import { databaseHealth } from './services/health.js';
import { emailFromEnv } from './services/email.js';
import { useSecurityLogKey } from './services/securityLog.js';
import { useOrderEmails } from './services/orderEmails.js';
import { useMarketplaceCheckout } from './config/marketplaceCheckout.js';
import { useSellerEmails } from './services/sellerEmails.js';
import { useBrandEmails } from './services/brandEmails.js';
import { useFinanceSummary } from './services/financeSummary.js';
import { paystackFromEnv, usePaystack } from './services/paystack.js';
import { pushFromEnv, usePush } from './services/pushConfig.js';
import { paystackWebhook } from './controllers/momoController.js';
import { publicUploadPolicies } from './config/uploadPolicies.js';
import type { AccountType } from './models/Session.js';
import type { AppConfig } from './types.js';

// Optional separate signing secret per account type; without one, a per-type key is derived from JWT_SECRET_KEY.
function jwtSecrets() {
  const secrets: AppConfig['jwtSecrets'] = {};
  for (const [account, name] of [['customer', 'JWT_CUSTOMER_SECRET'], ['admin', 'JWT_ADMIN_SECRET'], ['partner', 'JWT_PARTNER_SECRET']] as [AccountType, string][]) {
    const value = process.env[name]?.trim();
    if (!value) continue;
    if (value.length < 32) throw new Error(`${name} must contain at least 32 characters`);
    secrets[account] = value;
  }
  return secrets;
}
// How many proxies sit in front of the API (e.g. 1 behind Render, Railway or Nginx), so req.ip is the visitor.
// On Vercel (which sets VERCEL=1) every request comes through Vercel's edge, which replaces X-Forwarded-For with
// the visitor's address, so one proxy is trusted unless TRUST_PROXY says otherwise. Without it every visitor would
// share one address, and one person could use up the sign-in limits for everybody.
export function trustProxy(value = '', onVercel = false) {
  const setting = value.trim();
  if (!setting) return onVercel ? 1 : false;
  if (setting === 'false') return false;
  if (setting === 'true') throw new Error('TRUST_PROXY=true would trust any X-Forwarded-For header. Set the number of proxies in front of the API, e.g. 1');
  return /^\d+$/.test(setting) ? Number(setting) : setting;
}

// A browser sets Origin itself, so another site can't claim to be this one.
function sameHost(origin: string, host: string | undefined) {
  try { return !!host && new URL(origin).host === host; } catch { return false; }
}

export function createApp(overrides: Partial<AppConfig> = {}) {
  const sameSite = process.env.COOKIE_SAME_SITE || 'lax';
  if (!['lax', 'strict', 'none'].includes(sameSite)) throw new Error('Invalid COOKIE_SAME_SITE');
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase(); const adminPassword = process.env.ADMIN_PSD || '';
  const origins = (process.env.CLIENT_ORIGIN || 'http://localhost:5174,http://localhost:5175').split(',').map((value) => value.trim().replace(/\/+$/, '')).filter(Boolean);
  const config: AppConfig = { jwtSecret: process.env.JWT_SECRET_KEY || process.env.JWT_SECRET || '', jwtSecrets: jwtSecrets(),
    origins,
    // The storefront's public address; without PUBLIC_SITE_URL, the first allowed origin (after any overrides).
    siteUrl: (process.env.PUBLIC_SITE_URL?.trim() || (overrides.origins ?? origins)[0]!).replace(/\/+$/, ''),
    storefrontDist: process.env.STOREFRONT_DIST?.trim() || null,
    secureCookies: process.env.NODE_ENV === 'production', sameSite: sameSite as AppConfig['sameSite'],
    cookieDomain: process.env.COOKIE_DOMAIN?.trim() || null, trustProxy: trustProxy(process.env.TRUST_PROXY, process.env.VERCEL === '1'),
    authLimit: 20, loginLockout: 5, accountLockout: 50, requestLimits, vendorQuotas,
    slowRequestMs: slowRequestMs(),
    admin: adminEmail || adminPassword ? { email: adminEmail, password: adminPassword } : null,
    adminLoginPath: adminLoginPath(process.env.ADMIN_LOGIN_PATH),
    // SMTP_* and EMAIL_FROM (services/email.ts); read only when the caller doesn't supply its own transport.
    email: 'email' in overrides ? null : emailFromEnv(),
    verifySignUps: false, requireAdminTwoStep: false,
    superAdminTwoStepLater: /^later$/i.test(process.env.SUPER_ADMIN_TWO_STEP?.trim() ?? ''),
    marketplaceCheckout: /^(on|true|1)$/i.test(process.env.MARKETPLACE_CHECKOUT?.trim() ?? ''),
    paystack: 'paystack' in overrides ? null : paystackFromEnv(),
    // VAPID_* (services/pushConfig.ts). Read only when the caller doesn't supply its own (tests do, or have none).
    push: 'push' in overrides ? null : pushFromEnv(),
    ...overrides };
  if (!('verifySignUps' in overrides)) config.verifySignUps = config.secureCookies || config.email !== null;
  if (!('requireAdminTwoStep' in overrides)) config.requireAdminTwoStep = config.secureCookies;
  if (config.requireAdminTwoStep && config.superAdminTwoStepLater) console.warn('SUPER_ADMIN_TWO_STEP=later: the Super Admin can open the dashboard without the second sign-in step. Turn it on under Settings, Security, then remove this setting.');
  if (config.verifySignUps && !config.email) console.warn("New customers can't sign up: each sign-up needs an emailed code, and email isn't set up (SMTP_HOST, SMTP_USER, SMTP_PASS, EMAIL_FROM).");
  // Only for an admin from the environment (tests supply their own): without the path nobody can open the form.
  if (config.admin && !config.adminLoginPath && !overrides.admin) console.warn('ADMIN_LOGIN_PATH is not set, so no address opens the admin sign-in form.');
  if (config.jwtSecret.length < 32) throw new Error('JWT_SECRET_KEY must contain at least 32 characters');
  if (config.sameSite === 'none' && !config.secureCookies) throw new Error('COOKIE_SAME_SITE=none requires HTTPS cookies (NODE_ENV=production)');
  // Cookies are only sent to origins named exactly; a wildcard would hand them to any site.
  if (config.origins.some((origin) => origin === '*' || origin.includes('*'))) throw new Error('CLIENT_ORIGIN must list exact origins, e.g. https://greenfarm.com');
  if (config.admin && (!config.admin.email.includes('@') || config.admin.password.length < 8)) throw new Error('ADMIN_EMAIL must be an email and ADMIN_PSD at least 8 characters');

  // Email fingerprints in the security log are keyed with the server's secret.
  useSecurityLogKey(config.jwtSecret);
  // Order receipts and updates are sent from transactions (services/orderEmails.ts), which have no request to hand.
  useOrderEmails(config);
  // Whether the cart and checkout take independent sellers' listings (Phase 11); the catalogue reads it too.
  useMarketplaceCheckout(config.marketplaceCheckout);
  // Seller decision emails (Seller Center Phase C) are sent after the admin's status change commits.
  useSellerEmails(config);
  // Emails to brands and the private links they pay their adverts with.
  useBrandEmails(config);
  // The Super Admin's weekly money summary (security audit GF-05), sent by the servers' sweep.
  useFinanceSummary(config);
  // Mobile money through Paystack, asked for by the rider at the door; off without a secret key.
  usePaystack(config.paystack);
  // Web push: the VAPID details go to web-push once, here, never per message; off without them.
  usePush(config.push);
  const app = express(); app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  // A correlation ID for every request, made here (never taken from the request), so a security event, an upload
  // record and what the visitor reports (the X-Request-Id response header) can be matched up.
  app.use((req, res, next) => { req.requestId = randomUUID(); res.set('X-Request-Id', req.requestId); next(); });
  // Slow requests and server errors, one JSON line each (Phase 18 basic monitoring).
  app.use(requestLog(config.slowRequestMs));
  app.use(securityHeaders(config));
  // Only the storefront's own origins may call the API with the sign-in cookies: those in CLIENT_ORIGIN, and the
  // address the API itself is served on (on Vercel the storefront shares it, including per-deployment URLs).
  app.use(cors((req, callback) => {
    const origin = req.headers.origin;
    const allowed = !origin || config.origins.includes(origin) || sameHost(origin, req.headers.host);
    callback(allowed ? null : new HttpError(403, "This request isn't allowed. Please open GreenFarm from its usual address and try again.", {}, 'Origin is not allowed'), {
      origin: true,
      credentials: true,
      methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'X-GreenFarm-Request', 'X-GreenFarm-Active', 'Idempotency-Key', 'X-Cart-Owner', 'X-Notification-Owner', 'X-Profile-Owner', 'X-Admin-Entry'],
      maxAge: 600,
    });
  }));
  // A zero character (%00) means nothing in an address, and MongoDB can't search for one: a plain 400 instead of a crash.
  app.use((req, _res, next) => {
    if (req.originalUrl.includes('%00')) throw new HttpError(400, "That address isn't valid. Please check it and try again.");
    next();
  });
  app.use(cookieParser());
  // Paystack's payment notices. Before the JSON parser and the CSRF check: the signature is worked out from the body
  // exactly as sent, and Paystack's server sends no browser header. The signature is the protection here.
  app.post('/api/payments/paystack/webhook', express.raw({ type: '*/*', limit: '64kb' }), paystackWebhook);
  app.use(express.json({ limit: '32kb' }));
  // CSRF: the sign-in cookies are SameSite, and every change must also carry this header. Another site can't
  // add a custom header without a CORS preflight, which the origin check above refuses, so a forged form or
  // cross-site request never reaches a handler with the visitor's cookies. GET requests never change anything.
  app.use('/api', (req, _res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('X-GreenFarm-Request') !== 'true') throw new HttpError(403, "We couldn't verify this request. Please refresh the page and try again.", {}, 'Missing request verification header');
    next();
  });
  app.get('/api/health', (_req, res) => { res.json({ status: 'ok' }); });
  // For uptime monitors: 200 only when the database answers too, with one round trip's time (services/health.ts).
  app.get('/api/health/ready', async (_req, res) => {
    const database = await databaseHealth();
    res.set('Cache-Control', 'no-store').status(database.up ? 200 : 503).json({ status: database.up ? 'ok' : 'unavailable', database });
  });
  // The formats and limits each upload accepts, so forms can show them and check a file before sending it.
  app.get('/api/uploads/policies', (_req, res) => { res.set('Cache-Control', 'public, max-age=300').json(publicUploadPolicies()); });
  app.use('/api/auth', authRoutes(config)); app.use('/api/addresses', addressRoutes(config));
  app.use('/api/cart', cartRoutes(config));
  app.use('/api/notifications', notificationRoutes(config, 'customer'));
  app.use('/api/admin/notifications', notificationRoutes(config, 'admin'));
  app.use('/api/delivery/notifications', notificationRoutes(config, 'partner'));
  app.use('/api/products', productRoutes(config));
  app.use('/api/categories', categoryRoutes(config));
  app.get('/api/selling-units', sellingUnitController.publicList);
  app.get('/api/product-types', productTypeController.publicList);
  app.get('/api/product-types/summary', productTypeController.summary);
  app.use('/api/admin', adminRoutes(config));
  app.use('/api/vendors', vendorRoutes(config));
  app.use('/api/follows', followRoutes(config));
  app.use('/api/wishlist', wishlistRoutes(config));
  app.use('/api/orders', orderRoutes(config));
  app.use('/api/checkout', checkoutRoutes(config));
  app.use('/api/delivery', deliveryRoutes(config));
  app.use('/api/content', contentRoutes(config));
  app.use('/api/home', homeRoutes(config));
  app.get('/api/search/suggestions', ipLimit('search-suggestions', config.requestLimits.suggestions), searchController.suggestions);
  app.get('/api/search/sponsored', ipLimit('search-suggestions', config.requestLimits.suggestions), searchController.sponsored);
  // SEO: page metadata for the storefront, plus the sitemap, robots.txt and the app manifest at the site root.
  const seo = seoController(config);
  app.get('/api/seo', seo.meta);
  app.get('/sitemap.xml', seo.sitemap);
  app.get('/robots.txt', seo.robots);
  app.get('/manifest.webmanifest', seo.manifest);
  if (config.storefrontDist) app.use(storefront(config.storefrontDist, config.siteUrl));
  else app.get(SHARED_PAGES, ipLimit('shared-pages', config.requestLimits.suggestions), sharedPage(config.siteUrl));
  app.use((_req, res) => { res.status(404).json({ message: NOT_FOUND_MESSAGE }); }); app.use(errorHandler);
  return app;
}
