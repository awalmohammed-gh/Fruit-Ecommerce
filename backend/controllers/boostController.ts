/**
 * Product Boosts (paid Sponsored Products, 2026-12-22). Module: promotions. The rules are in services/boosts.ts.
 * Seller (/api/vendors/:slug/boosts, routes/vendorRoutes.ts):
 * - GET (catalog:read): the packages on sale, the seller's boosts, the products that can be boosted, and which ways of
 *   paying are open (mobile money set up; earnings held and seller payments open).
 * - POST (payouts:write, the owner, while selling): buy. Body { productId, packageId, method: momo|earnings, phone,
 *   network }. The price always comes from the saved package.
 * - POST /:id/code (one-time code), /:id/check (has the payment arrived), /:id/cancel (stop a waiting request).
 * Staff (/api/admin/marketplace/boosts, routes/adminRoutes.ts): the list and stopping a boost (marketplace:manage); the packages
 * and prices (Super Admin only).
 * Public (/api/home/sponsored, routes/homeRoutes.ts): the Sponsored Products row.
 * Security: the business always comes from vendorAuth, never from the request; a boost is looked up with its vendorId.
 * The full phone number is sent to Paystack only and never stored or returned.
 */
import type { Request, Response } from 'express';
import ProductBoost, { BOOST_STATUSES } from '../models/ProductBoost.js';
import BoostSettings from '../models/BoostSettings.js';
import Product, { listingAvailability } from '../models/Product.js';
import { ownedByVendor } from '../config/vendorOwnership.js';
import * as validate from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import { sharedCache } from '../middleware/cache.js';
import { authorizedVendor } from '../middleware/vendorAuth.js';
import { isMomoNetwork, momoPhone, paystackOn } from '../services/paystack.js';
import { rowSize } from '../services/homeDiscovery.js';
import {
  boostSettings, buyBoost, cancelBoost, cleanSettings, earningsForBoosts, sellerBoosts, settleBoostPayment,
  sponsoredCards, stopBoost, submitBoostCode,
} from '../services/boosts.js';

/** One of this seller's boosts, or 404 (another seller's boost is never found). */
async function ownBoost(req: Request) {
  const { id: vendorId } = authorizedVendor(req);
  const boost = await ProductBoost.findOne({ _id: validate.id(req.params.id, 'Boost ID'), vendorId });
  if (!boost) throw new HttpError(404, 'Boost not found');
  return boost;
}

const STATE_MESSAGE: Record<string, string> = {
  active: 'Paid. Your boost is running.',
  'awaiting-payment': "Not paid yet. Approve the request on your phone with your mobile money PIN.",
  failed: "The payment didn't go through, or wasn't approved within 10 minutes. Nothing was taken. Try again.",
  cancelled: 'Request cancelled. Nothing was taken.',
  problem: 'GreenFarm is checking this payment. We will tell you when the boost starts.',
};

export const sellerBoostController = {
  overview: async (req: Request, res: Response) => {
    const { id: vendorId } = authorizedVendor(req);
    const [settings, boosts, earnings] = await Promise.all([boostSettings(), sellerBoosts(vendorId), earningsForBoosts(vendorId)]);
    const busy = new Set(boosts.filter((boost) => boost.open).map((boost) => String(boost.product)));
    const products = await Product.find({ ...ownedByVendor(vendorId), ...listingAvailability(vendorId), stock: { $gt: 0 } })
      .select('name image price unit stock').sort({ name: 1 }).limit(200).lean();
    res.json({
      enabled: settings.enabled,
      maxPerSeller: settings.maxPerSeller,
      packages: settings.packages.filter((entry) => entry.active !== false).map(({ _id, name, days, price }) => ({ _id, name, days, price })),
      payWith: { momo: paystackOn(), earnings },
      products: products.map((product) => ({ ...product, boosted: busy.has(String(product._id)) })),
      boosts,
    });
  },
  buy: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const { id: vendorId } = authorizedVendor(req);
    const momo = req.body.method === 'momo';
    const phone = momo ? momoPhone(req.body.phone) : null;
    if (momo && !phone) throw new HttpError(400, 'Type the mobile money number to charge: 10 digits, like 024 123 4567.');
    if (momo && !isMomoNetwork(req.body.network)) throw new HttpError(400, 'Choose the network: MTN, Telecel or AirtelTigo.');
    const answer = await buyBoost({
      vendorId, by: req.user.email, email: req.user.email,
      productId: req.body.productId, packageId: req.body.packageId, method: req.body.method,
      phone, network: momo && isMomoNetwork(req.body.network) ? req.body.network : null,
    });
    res.status(answer.state === 'failed' ? 200 : 201).json(answer);
  },
  code: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const code = typeof req.body.code === 'string' ? req.body.code.replace(/\s/g, '') : '';
    res.json(await submitBoostCode(await ownBoost(req), code));
  },
  check: async (req: Request, res: Response) => {
    const boost = await ownBoost(req);
    const state = boost.payment.reference && boost.status === 'awaiting-payment' ? await settleBoostPayment(boost.payment.reference) ?? boost.status : boost.status;
    res.json({ state, message: STATE_MESSAGE[state] ?? '', boost: await ProductBoost.findById(boost._id).lean() });
  },
  cancel: async (req: Request, res: Response) => {
    const state = (await cancelBoost(await ownBoost(req))) ?? 'cancelled';
    res.json({ state, message: STATE_MESSAGE[state] ?? '' });
  },
};

export const adminBoostController = {
  /** GET /api/admin/marketplace/boosts?status=: the settings and the latest 100 boosts, with the seller's name. */
  list: async (req: Request, res: Response) => {
    const status = BOOST_STATUSES.find((entry) => entry === req.query.status) ?? null;
    const [settings, boosts] = await Promise.all([
      boostSettings(),
      ProductBoost.find(status ? { status } : {}).sort({ createdAt: -1 }).limit(100).populate('vendorId', 'name slug').lean(),
    ]);
    res.json({ settings, boosts, payWith: { momo: paystackOn() } });
  },
  /** PUT /api/admin/marketplace/boosts/settings (Super Admin): packages, prices, on/off and the per-seller limit. */
  saveSettings: async (req: Request, res: Response) => {
    const values = cleanSettings(req.body);
    const saved = await BoostSettings.findOneAndUpdate({ _id: 'boost' }, { $set: { ...values, updatedBy: req.admin.email } },
      { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true }).lean();
    res.json({ settings: saved, message: 'Boost packages saved' });
  },
  /** POST /api/admin/marketplace/boosts/:id/stop { reason }: takes a running boost down; the seller is told why. */
  stop: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
    const boost = await stopBoost(String(req.params.id), reason, req.admin.email);
    res.json({ boost, message: 'Boost stopped. The seller has been told.' });
  },
};

export const sponsoredController = {
  /**
   * GET /api/home/sponsored?limit=: products with a paid boost running now. The CDN may keep it for 30 seconds, so a
   * boost appears or disappears within about a minute of starting, ending or being stopped.
   */
  list: async (req: Request, res: Response) => {
    const products = await sponsoredCards(rowSize(req.query.limit));
    sharedCache(res, 30, 30);
    res.json({ products });
  },
};

