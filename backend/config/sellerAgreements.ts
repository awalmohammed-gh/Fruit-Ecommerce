/**
 * The agreements a seller accepts before submitting an application (seller onboarding redesign, step 6).
 * Module: seller onboarding. Read by services/sellerApplication.ts (validation and completeness), served to the
 * onboarding page by GET /api/vendors/application/agreements, and shown to admins next to each acceptance.
 *
 * Every agreement is mandatory. Each has its own version: when an agreement's wording changes, change its version
 * too. An application stores { key, version, acceptedAt } for each acceptance, and an acceptance of an older version
 * no longer counts, so a seller who has not submitted yet must accept the new wording before submitting.
 * The seller terms keep the version from config/sellerTerms.ts so earlier records stay comparable.
 *
 * Fees: GreenFarm has not set seller fees or commissions yet. The "fees" agreement says so and promises notice
 * before any are introduced. Payment: GreenFarm only takes cash on delivery and has no seller payouts, so the
 * onboarding has no settlement step (see SELLER_ONBOARDING.md).
 */
import { SELLER_TERMS_VERSION } from './sellerTerms.js';

export interface SellerAgreement {
  key: string;
  title: string;
  version: string;
  summary: string;
  points: string[];
}

export const SELLER_AGREEMENTS: readonly SellerAgreement[] = [
  {
    key: 'seller-terms', title: 'Seller terms and conditions', version: SELLER_TERMS_VERSION,
    summary: 'The agreement between your business and GreenFarm for selling on the marketplace.',
    points: [
      'You sell under your registered business name and keep your business details accurate and up to date.',
      'GreenFarm may review, pause or remove listings and suspend a seller that breaks these terms.',
      'The full seller terms are published at /sell/terms.',
    ],
  },
  {
    key: 'marketplace-policies', title: 'Marketplace policies', version: '2026-12-19',
    summary: 'How sellers behave on a shared marketplace.',
    points: [
      'Describe products honestly, with real photos, correct units and prices that include any packaging.',
      'Do not contact shoppers outside GreenFarm to move a sale off the marketplace.',
      'Treat shoppers, riders and GreenFarm staff with respect.',
    ],
  },
  {
    key: 'prohibited-products', title: 'Prohibited products', version: '2026-12-19',
    summary: 'Products that must never be listed on GreenFarm.',
    points: [
      'Expired, spoiled, contaminated or recalled food, and food without the labelling Ghanaian law requires.',
      'Alcohol, tobacco, medicines, weapons, counterfeit goods and anything illegal to sell in Ghana.',
      'Wild or protected animals and products from them.',
    ],
  },
  {
    key: 'product-quality', title: 'Product quality requirements', version: '2026-12-19',
    summary: 'The standard every product must meet.',
    points: [
      'Fresh produce is clean, sorted and fit to eat on the day it is collected.',
      'Packaged goods are sealed, undamaged and within their best-before or expiry date.',
      'Chilled and frozen goods are kept at the right temperature until a rider collects them.',
    ],
  },
  {
    key: 'order-fulfillment', title: 'Order fulfillment responsibilities', version: '2026-12-19',
    summary: 'What you must do when a shopper orders from you.',
    points: [
      'Confirm or decline new orders promptly, and keep stock levels accurate so shoppers can only buy what you have.',
      'Pack orders securely and have them ready when the GreenFarm rider arrives at your pickup address.',
      'Tell GreenFarm straight away if you cannot fulfil an order.',
    ],
  },
  {
    key: 'cancellations-refunds', title: 'Cancellation and refund policy', version: '2026-12-19',
    summary: 'How cancellations and refunds are handled.',
    points: [
      'Shoppers may cancel an order before it is confirmed. You may decline an order you cannot fulfil, with a reason.',
      'Shoppers pay in cash on delivery. If a delivered product is wrong, damaged or spoiled, GreenFarm decides the outcome and you cooperate with any refund or replacement.',
      'Repeated cancellations or quality complaints can lead to suspension.',
    ],
  },
  {
    key: 'privacy', title: 'Privacy policy', version: '2026-12-19',
    summary: 'How GreenFarm handles your data and how you handle shoppers\u2019 data.',
    points: [
      'GreenFarm keeps your identity and verification documents private. Only authorised GreenFarm staff can view them, to review your application.',
      'Shopper names, phone numbers and addresses you receive are used only to fulfil their orders.',
      'You never share, sell or keep shopper data for other purposes.',
    ],
  },
  {
    key: 'fees', title: 'Marketplace fees and commissions', version: '2026-12-19',
    summary: 'What it costs to sell on GreenFarm.',
    points: [
      'GreenFarm charges no seller fees or commissions at this time.',
      'Before introducing any fee or commission, GreenFarm will notify you in Seller Center and by email, with time to decide whether to continue selling.',
    ],
  },
];

export const agreementKeys = SELLER_AGREEMENTS.map((agreement) => agreement.key);
export const agreementByKey = new Map(SELLER_AGREEMENTS.map((agreement) => [agreement.key, agreement]));
