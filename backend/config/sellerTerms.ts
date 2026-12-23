/**
 * The current version of GreenFarm's seller terms (Seller Center Phase B). Module: seller onboarding.
 * The terms themselves are shown at /sell/terms (frontend/src/pages/sellerCenter/SellerTerms.tsx). When their
 * wording changes, change this date too: each application records the version its owner accepted
 * (Vendor.administration.termsVersion), so GreenFarm can tell which sellers agreed to which wording.
 * 2026-12-19 (seller onboarding redesign): section 7 now says the owner's ID is required for verification.
 * 2026-12-20: section 5 (fees), and new sections on sellers' money, payments and refunds.
 * 2026-12-23: section 5 says the percentage can depend on the price of one unit.
 */
export const SELLER_TERMS_VERSION = '2026-12-23';
