/**
 * The agreements a seller accepts before submitting an application (seller onboarding redesign, step 6).
 * Module: seller onboarding. Read by services/sellerApplication.ts (validation and completeness), served to the
 * onboarding page by GET /api/vendors/application/agreements, and shown to admins next to each acceptance.
 *
 * Every agreement is mandatory. Each has its own version: when an agreement's wording changes, change its version
 * too. An application stores { key, version, acceptedAt } for each acceptance, and an acceptance of an older version
 * no longer counts: an applicant accepts the new wording before submitting, and a business that already sells is asked
 * to accept it in Seller Center (services/vendorAgreements.ts).
 * The seller terms keep the version from config/sellerTerms.ts so earlier records stay comparable.
 *
 * "your-money", "fees", "payments" and "cancellations-refunds" are also printed on the public terms page
 * (frontend/src/pages/sellerCenter/SellerTerms.tsx): change both together, tests/seller-agreements.test.ts compares them.
 * Approved by the owner on 2026-12-20; "fees" also says since 2026-12-23 that the price can decide the percentage. A lawyer
 * should still read them. The two numbers below are promises the system helps
 * to keep: raised percentages wait (controllers/financeController.ts), and late payments are shown to staff
 * (services/sellerEarnings.ts).
 */
import { SELLER_TERMS_VERSION } from './sellerTerms.js';

/** Sellers hear about GreenFarm's percentage, and about any increase, at least this many days before it counts. */
export const COMMISSION_NOTICE_DAYS = 7;
/** A seller's money is sent within this many days after it is ready. */
export const PAYMENT_DAYS = 7;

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
    key: 'your-money', title: 'Your money is safe with GreenFarm', version: '2026-12-20',
    summary: 'GreenFarm will never run away with your money.',
    points: [
      'Your share of every sale belongs to you, not to GreenFarm. GreenFarm receives it for you and holds it in trust until we pay you.',
      'We keep sellers\u2019 money separate from GreenFarm\u2019s own money. We do not spend it, lend it or use it to run our business.',
      'We take only what this agreement allows: our percentage, your share of refunds that came from your side, and corrections we explain to you.',
      'If you stop selling, if we close your shop, or if GreenFarm itself closes, we still owe you your money and must pay it.',
      'Ghanaian law protects you. Under sections 128 and 129 of the Criminal Offences Act, 1960 (Act 29), a person who dishonestly takes money they hold in trust for someone else commits a crime called fraudulent breach of trust.',
      'This agreement counts even though you accept it online. Section 23 of the Electronic Transactions Act, 2008 (Act 772) says an agreement made electronically is valid.',
      'If we disagree about money, contact us first. We can then both agree to use a mediator under the Alternative Dispute Resolution Act, 2010 (Act 798). You can always report to the police or go to court.',
    ],
  },
  {
    key: 'payments', title: 'How you are paid', version: '2026-12-20',
    summary: 'When and how you receive your money.',
    points: [
      'Customers pay GreenFarm by cash or mobile money when their order is delivered.',
      'Your money is ready after GreenFarm has received the payment and the waiting days are over. Your Earnings page shows the number of waiting days.',
      `We send it within ${PAYMENT_DAYS} days after it is ready, to the mobile money or bank account you added. You must give the correct account details.`,
      'If a rider loses or does not hand in the cash, you still receive your full share.',
      'Your Earnings page shows every order, GreenFarm\u2019s part, refunds and payments. Each payment has a reference you can check.',
    ],
  },
  {
    key: 'cancellations-refunds', title: 'Cancellation and refund policy', version: '2026-12-20',
    summary: 'How cancellations and refunds are handled.',
    points: [
      'Shoppers may cancel an order before it is confirmed. You may decline an order you cannot fulfil, with a reason.',
      'Customers pay by cash or mobile money on delivery. If a product is wrong, damaged or spoiled, GreenFarm looks at what happened and decides on the refund. You agree to help.',
      'If the problem came from your side, your share of the refunded goods is taken from your next payment. GreenFarm also gives up its percentage on those goods.',
      'If it did not come from your side, GreenFarm pays for the refund and you keep your money.',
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
    key: 'fees', title: 'Marketplace fees and commissions', version: '2026-12-23',
    summary: 'What it costs to sell on GreenFarm.',
    points: [
      'It is free to join and to list your products. There is no monthly fee.',
      'GreenFarm keeps a percentage of the price of the goods you sell. It starts on a day we announce. Orders placed before that day have no percentage.',
      'The percentage comes out of your price. It is not added to what the customer pays, and it is never taken from the delivery fee or tax.',
      'It can be different for each category, product or size, and for different prices. The price of one unit decides, not the total of the order. When you set a price, Seller Center shows how much you will receive.',
      'GreenFarm may keep a higher percentage from a certain price. Then a price just above it can leave you a little less than a price just below it. Seller Center tells you when this happens, and you choose your price.',
      'For example, if you sell goods for GH\u20b5100 and the percentage is 10%, GreenFarm keeps GH\u20b510 and you receive GH\u20b590.',
      `We will tell you in Seller Center and by email at least ${COMMISSION_NOTICE_DAYS} days before the percentage starts, and at least ${COMMISSION_NOTICE_DAYS} days before any increase. You can decide whether to continue selling.`,
      'A change never affects orders already placed.',
    ],
  },
];

export const agreementKeys = SELLER_AGREEMENTS.map((agreement) => agreement.key);
export const agreementByKey = new Map(SELLER_AGREEMENTS.map((agreement) => [agreement.key, agreement]));
