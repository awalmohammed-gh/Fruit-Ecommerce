import type { UserDocument } from './models/User.js';
import type { DeliveryPartnerDocument } from './models/DeliveryPartner.js';
import type { AccountType, SessionDocument } from './models/Session.js';
import type { AdminProfile } from './middleware/auth.js';
import type { RequestLimits } from './config/rateLimits.js';
import type { VendorQuotas } from './config/vendorQuotas.js';
import type { EmailSettings } from './services/email.js';
import type { PushSettings } from './services/pushConfig.js';
export interface AppConfig {
  // JWT_SECRET_KEY. Signs the sign-in tokens (through a separate key per account type) unless jwtSecrets has one.
  jwtSecret: string;
  // JWT_CUSTOMER_SECRET / JWT_ADMIN_SECRET / JWT_PARTNER_SECRET, when set.
  jwtSecrets: Partial<Record<AccountType, string>>;
  origins: string[];
  // Sign-in cookies: Secure (HTTPS only, in production), SameSite, and an optional shared domain (COOKIE_DOMAIN).
  secureCookies: boolean; sameSite: 'lax' | 'strict' | 'none'; cookieDomain: string | null;
  // TRUST_PROXY: how many proxies are in front of the API, so rate limits see the visitor's address.
  trustProxy: number | string | false;
  // Requests per IP per 15 minutes on each sign-in endpoint. Failed sign-ins before a lockout: per account from one
  // address (loginLockout), and per account from all addresses together (accountLockout).
  authLimit: number; loginLockout: number; accountLockout: number;
  // How often other costly endpoints (quotes, search, orders, uploads...) may be called: config/rateLimits.ts.
  requestLimits: RequestLimits;
  // How much of the shared marketplace one seller's data may take up (Phase 18): config/vendorQuotas.ts.
  vendorQuotas: VendorQuotas;
  // SLOW_REQUEST_MS: requests that take at least this long are written to the request log (middleware/requestLog.ts).
  slowRequestMs: number;
  // From ADMIN_EMAIL / ADMIN_PSD. The admin is never stored in the database.
  admin: { email: string; password: string } | null;
  // ADMIN_LOGIN_PATH: the secret address of the admin sign-in page (middleware/auth.ts adminLoginPath); null when
  // not set, and then no address opens the form while the sign-in API works as before.
  adminLoginPath: string | null;
  // The storefront's public address (PUBLIC_SITE_URL), used for canonical links, sharing tags and the sitemap.
  siteUrl: string;
  // Built storefront to serve with page metadata in the HTML (STOREFRONT_DIST); null when it's hosted elsewhere.
  storefrontDist: string | null;
  // Outgoing email (services/email.ts): SMTP, or a development outbox; null when not configured, and features
  // that need email (password reset) then say they are unavailable instead of pretending to send.
  email: EmailSettings | null;
  // New customers confirm their email with a code before the account exists (controllers/signUpController.ts).
  // Always on in production (where sign-up is unavailable until email works); elsewhere on whenever email is set up.
  verifySignUps: boolean;
  // The super admin, and administrators with money, seller or customer duties (config/platformPermissions.ts
  // twoStepPermissions), must turn on the second sign-in step before the dashboard opens. Always on in production;
  // off on a development computer and in tests unless they ask for it. Not an environment setting, so it can't be switched off live.
  requireAdminTwoStep: boolean;
  // SUPER_ADMIN_TWO_STEP=later: only the super admin may open the dashboard without the second step, until the owner
  // turns it on (2026-12-25, the owner's choice). Staff with money, seller or customer duties still need it. Remove it
  // once the step is on; LAUNCH_CHECKLIST.md.
  superAdminTwoStepLater: boolean;
  // MARKETPLACE_CHECKOUT=on: customers can buy independent sellers' listings, one order per seller under one
  // checkout receipt (Phase 11, config/marketplaceCheckout.ts). Off by default: GreenFarm's catalogue only.
  marketplaceCheckout: boolean;
  // Paystack, for customers paying by mobile money on their order page (services/paystack.ts): the secret key from
  // PAYSTACK_SECRET_KEY or TEST_SECRET_KEY. Null: that payment isn't offered and riders take cash as before. apiUrl
  // is only for tests, which talk to a fake Paystack.
  paystack: { secretKey: string; apiUrl?: string } | null;
  // Web push (services/pushConfig.ts): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT. Null: push notifications
  // are off and everything else works as before (the in-app bell is unchanged).
  push: PushSettings | null;
}
declare global {
  // requestId: set for every request by createApp (app.ts), returned as X-Request-Id and written to the security log.
  namespace Express { interface Request { user: UserDocument; admin: AdminProfile; adminSession: SessionDocument; deliveryPartner: DeliveryPartnerDocument; requestId: string } }
}
