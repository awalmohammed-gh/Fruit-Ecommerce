/**
 * Paid adverts (2026-12-22): Product Boosts (Sponsored Products) and Official Store adverts (the "<Store> Official
 * Store" row). Module: promotions. The rules are in services/boosts.ts.
 * Seller (/api/vendors/:slug/boosts, routes/vendorRoutes.ts):
 * - GET (catalog:read): the packages on sale, the seller's boosts, the products that can be boosted, and which ways of
 *   paying are open (mobile money set up; earnings held and seller payments open).
 * - GET /summary (catalog:read): the running boosts, what could be bought, and the owner's promotional flyer, for the Home page.
 * - POST (payouts:write, the owner, while selling): buy. Body { kind?: "store", productId (a Product Boost only),
 *   packageId, method: momo|earnings, phone, network, seenPrice, seenDays, seenPlaces }. The price and places always
 *   come from the saved package; the seen values are what the page showed, and a package changed since is refused (409).
 * - POST /:id/code (one-time code), /:id/check (has the payment arrived), /:id/cancel (stop a waiting request).
 * - DELETE /:id (the owner): takes an advert that is over off the seller's own list; GreenFarm still has it.
 * Staff (/api/admin/marketplace/boosts, routes/adminRoutes.ts): the list and stopping a boost (marketplace:manage); the packages
 * and prices, deleting an advert and bringing it back (services/advertDeletion.ts), and the sellers' promotional flyer
 * (services/boostFlyer.ts) are for the Super Admin only.
 * Public (routes/homeRoutes.ts): /api/home/sponsored (the Sponsored Products row) and /api/home/official-store (one paid
 * store and its products). POST /api/home/shown counts how often boosts are seen and opened (services/boostCounts.ts).
 * GET /api/home/boost-plans: the packages on sale, for the page with all the plans (/promote).
 * Security: the business always comes from vendorAuth, never from the request; a boost is looked up with its vendorId.
 * The full phone number is sent to Paystack only and never stored or returned.
 */
import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import ProductBoost, { BOOST_STATUSES } from '../models/ProductBoost.js';
import StoreBoost from '../models/StoreBoost.js';
import BoostSettings from '../models/BoostSettings.js';
import { recordOperation } from '../models/PlatformOperation.js';
import Product, { listingAvailability } from '../models/Product.js';
import { placesOf } from '../config/boostPlaces.js';
import { ownedByVendor } from '../config/vendorOwnership.js';
import * as validate from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import { sharedCache } from '../middleware/cache.js';
import { authorizedVendor } from '../middleware/vendorAuth.js';
import { deleteBoost, removeFromSellerList, restoreBoost } from '../services/advertDeletion.js';
import { isMomoNetwork, momoPhone, paystackOn } from '../services/paystack.js';
import { flyerOf, saveFlyer } from '../services/boostFlyer.js';
import { countBoosts } from '../services/boostCounts.js';
import { rowSize } from '../services/homeDiscovery.js';
import { typeFilter } from '../services/productTypes.js';
import { searchFilter } from '../services/publicCatalogue.js';
import {
  boostDeletion, boostSettings, boostSummary, buyBoost, buyStoreAd, cancelBoost, cleanSettings, earningsForBoosts, findAdvert, homeRows, kindOf, officialStore,
  plansOnSale, sellerBoosts, settleBoostPayment, soldPackages, sponsoredCards, stopBoost, submitBoostCode, sponsoredStores,
} from '../services/boosts.js';

/** One of this seller's adverts (a boost or a store advert), or 404 (another seller's is never found). */
async function ownBoost(req: Request) {
  const { id: vendorId } = authorizedVendor(req);
  const boost = await findAdvert({ _id: validate.id(req.params.id, 'Boost ID'), vendorId });
  if (!boost) throw new HttpError(404, 'Boost not found');
  return boost;
}
/** An advert for a response, with which kind it is. */
const shown = <T extends { storeName?: string | null }>(advert: T) => ({ ...advert, kind: kindOf(advert) });

const STATE_MESSAGE: Record<string, string> = {
  active: 'Paid. Your boost is running.',
  'awaiting-payment': "Not paid yet. Approve the request on your phone with your mobile money PIN.",
  failed: "The payment didn't go through, or wasn't approved within 10 minutes. Nothing was taken. Try again.",
  cancelled: 'Request cancelled. Nothing was taken.',
  problem: 'GreenFarm is checking this payment. We will tell you when the boost starts.',
};

export const sellerBoostController = {
  summary: async (req: Request, res: Response) => {
    const { id, permissions } = authorizedVendor(req);
    res.json(await boostSummary(id, permissions.includes('payouts:write')));
  },
  overview: async (req: Request, res: Response) => {
    const { id: vendorId } = authorizedVendor(req);
    const [settings, boosts, earnings, onHome] = await Promise.all([boostSettings(), sellerBoosts(vendorId), earningsForBoosts(vendorId), homeRows()]);
    const busy = new Set(boosts.filter((boost) => boost.open && boost.kind === 'product').map((boost) => String('product' in boost ? boost.product : '')));
    const products = await Product.find({ ...ownedByVendor(vendorId), ...listingAvailability(vendorId), stock: { $gt: 0 } })
      .select('name image price unit stock').sort({ name: 1 }).limit(200).lean();
    const forSale = (kind: 'product' | 'store') => (kind === 'store' ? settings.storePackages : settings.packages).filter((entry) => entry.active !== false)
      .map(({ _id, name, days, price, description, recommended, places }) => ({ _id, name, days, price, description: description ?? '', recommended: !!recommended, places: placesOf(kind, places) }));
    res.json({
      enabled: settings.enabled,
      maxPerSeller: settings.maxPerSeller,
      onHome,
      packages: forSale('product'),
      storePackages: forSale('store'),
      // An Official Store advert needs a live product in stock, and only one can be running or waiting at a time.
      store: { advertised: boosts.some((boost) => boost.open && boost.kind === 'store'), hasProducts: products.length > 0 },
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
    const input = {
      vendorId, by: req.user.email, email: req.user.email, packageId: req.body.packageId, method: req.body.method,
      phone, network: momo && isMomoNetwork(req.body.network) ? req.body.network : null,
      seenPrice: req.body.seenPrice, seenDays: req.body.seenDays, seenPlaces: req.body.seenPlaces,
    };
    const answer = req.body.kind === 'store' ? await buyStoreAd(input) : await buyBoost({ ...input, productId: req.body.productId });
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
    const fresh = await findAdvert({ _id: boost._id });
    res.json({ state, message: STATE_MESSAGE[state] ?? '', boost: fresh && shown(fresh.toObject()) });
  },
  cancel: async (req: Request, res: Response) => {
    const state = (await cancelBoost(await ownBoost(req))) ?? 'cancelled';
    res.json({ state, message: STATE_MESSAGE[state] ?? '' });
  },
  remove: async (req: Request, res: Response) => { await removeFromSellerList(await ownBoost(req)); res.json({ message: 'Removed from your list' }); },
};

export const adminBoostController = {
  /**
   * GET /api/admin/marketplace/boosts?status= (a status, or "deleted"): the settings and the latest 100 adverts of both kinds, newest first,
   * with the seller's name; how many of each package were sold; and the sellers' flyer (the Super Admin only, else null).
   */
  list: async (req: Request, res: Response) => {
    const status = BOOST_STATUSES.find((entry) => entry === req.query.status) ?? null;
    const filter = req.query.status === 'deleted' ? { hiddenAt: { $exists: true } } : { hiddenAt: { $exists: false }, ...(status && { status }) };
    const [{ settings, sold }, onHome, boosts, stores] = await Promise.all([
      boostSettings().then(async (saved) => ({ settings: saved, sold: await soldPackages(saved) })), homeRows(),
      ProductBoost.find(filter).sort({ createdAt: -1 }).limit(100).populate('vendorId', 'name slug').lean(),
      StoreBoost.find(filter).sort({ createdAt: -1 }).limit(100).populate('vendorId', 'name slug').lean(),
    ]);
    const now = new Date();
    const adverts = [...boosts.map((boost) => ({ ...boost, kind: 'product' as const })), ...stores.map((store) => ({ ...store, kind: 'store' as const }))].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 100)
      .map((advert) => ({ ...advert, deletion: boostDeletion(advert, now) }));
    const { flyer, ...rest } = settings;
    res.json({ settings: rest, sold, boosts: adverts, onHome, payWith: { momo: paystackOn() }, flyer: req.admin.platformRole === 'super-admin' ? flyerOf(flyer) : null });
  },
  /**
   * PUT /api/admin/marketplace/boosts/settings (Super Admin): packages, prices, on/off and the per-seller limit, all
   * together. seenUpdatedAt: the updatedAt of the settings the page showed (null: none saved yet). When they were saved
   * again since, by another window or person, nothing changes (409), so an old page never puts an old price back.
   */
  saveSettings: async (req: Request, res: Response) => {
    const values = cleanSettings(req.body);
    const { seenUpdatedAt } = req.body;
    if (seenUpdatedAt !== undefined && seenUpdatedAt !== null && (typeof seenUpdatedAt !== 'string' || Number.isNaN(Date.parse(seenUpdatedAt)))) throw new HttpError(400, 'Refresh the page and try again');
    const unchanged = seenUpdatedAt === undefined ? {} : { updatedAt: seenUpdatedAt === null ? { $exists: false } : new Date(seenUpdatedAt) };
    const saved = await BoostSettings.findOneAndUpdate({ _id: 'boost', ...unchanged }, { $set: { ...values, updatedBy: req.admin.email } },
      { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true }).select('-flyer').lean()
      .catch((error: { code?: number }) => {
        // The settings exist with another date, so the upsert tried to make a second document.
        if (error.code === 11000) throw new HttpError(409, 'The packages were changed somewhere else. Nothing was saved. Check them and try again.');
        throw error;
      });
    await recordOperation(req.admin, 'boost-settings-saved', { kind: 'boost', id: 'settings', label: 'Boost packages' }, saved.enabled ? 'on' : 'off');
    res.json({ settings: saved, message: 'Boost packages saved' });
  },
  /** PUT /api/admin/marketplace/boosts/flyer (Super Admin): saves and publishes the flyer on sellers' Home pages. */
  saveFlyer: async (req: Request, res: Response) => {
    const flyer = await saveFlyer(req.body, req.admin.email);
    await recordOperation(req.admin, 'boost-flyer-saved', { kind: 'boost', id: 'flyer', label: `Sellers' boost flyer: ${flyer.headline}` }, flyer.enabled ? 'on' : 'off');
    res.json({ flyer, message: 'Flyer saved' });
  },
  /** POST /api/admin/marketplace/boosts/:id/stop { reason }: takes a running boost down; the seller is told why. */
  stop: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
    const boost = await stopBoost(String(req.params.id), reason, req.admin);
    res.json({ boost, message: 'Boost stopped. The seller has been told.' });
  },
  /** DELETE /api/admin/marketplace/boosts/:id (Super Admin): an advert that was ever paid only leaves the list. */
  remove: async (req: Request, res: Response) => {
    const result = await deleteBoost(String(req.params.id), req.admin);
    res.json({ result, message: result === 'erased' ? 'Advert deleted for good' : 'Advert deleted. You find it under Deleted.' });
  },
  restore: async (req: Request, res: Response) => { await restoreBoost(String(req.params.id), req.admin); res.json({ message: 'Advert is back in the list' }); },
};

/** Paid products or stores above one search's results. */
const SEARCH_SPOTS = 2;

export const sponsoredController = {
  /** GET /api/home/boost-plans: { product, store }, the packages sellers can buy now, in the Super Admin's order. */
  plans: async (_req: Request, res: Response) => {
    const plans = await plansOnSale();
    sharedCache(res, 30, 30);
    res.json(plans);
  },
  /** POST /api/home/shown: which sponsored products and stores were seen or opened. The same empty answer whether they counted or not. */
  count: async (req: Request, res: Response) => { await countBoosts(req.body, req.get('user-agent')); res.status(204).end(); },
  /**
   * GET /api/home/sponsored?limit=: products with a paid boost running now. The CDN may keep it for 30 seconds, so a
   * boost appears or disappears within about a minute of starting, ending or being stopped.
   * ?category= (with ?subcategory= or ?type=) and ?q= give only the ones that belong on that category page or in that
   * search, found the same way as the products below them. A search is never kept, like the search itself, and has at
   * most 2. ?beside=<product ID>&category= gives at most one for that product's page: another product of its category.
   * Each of the four has only the boosts bought for that place.
   */
  list: async (req: Request, res: Response) => {
    const text = (key: string) => (typeof req.query[key] === 'string' ? (req.query[key] as string).trim().slice(0, 100) : '');
    const category = text('category').toLowerCase(), words = searchFilter(text('q'));
    const beside = text('beside');
    if (beside) {
      const products = category && mongoose.isObjectIdOrHexString(beside) ? await sponsoredCards('detail', 1, new Date(), [{ category }, { _id: { $ne: new mongoose.Types.ObjectId(beside) } }]) : [];
      sharedCache(res, 30, 30);
      res.json({ products });
      return;
    }
    const shelf = await typeFilter(text('subcategory').toLowerCase(), text('type').toLowerCase());
    const place = words ? 'search' : category || shelf ? 'category' : 'home';
    const products = await sponsoredCards(place, words ? SEARCH_SPOTS : rowSize(req.query.limit), new Date(), [...(category ? [{ category }] : []), ...(shelf ? [shelf] : []), ...(words ? [words] : [])]);
    if (!words) sharedCache(res, 30, 30);
    res.json({ products });
  },
  /**
   * GET /api/home/sponsored-stores: at most 3 stores with a paid Official Store advert running now, for the Vendors page.
   * ?q=: for a search there, at most 2 whose name it finds; never kept, like the search.
   */
  stores: async (req: Request, res: Response) => {
    const name = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const vendors = await sponsoredStores(name ? SEARCH_SPOTS : 3, new Date(), name);
    if (!name) sharedCache(res, 30, 30);
    res.json({ vendors });
  },
  /**
   * GET /api/home/official-store?limit=: one store with a paid Official Store advert running now ({ name, slug, logo })
   * and its public, in-stock products; { store: null, products: [] } while none is running. Cached like Sponsored.
   */
  officialStore: async (req: Request, res: Response) => {
    const answer = await officialStore(rowSize(req.query.limit));
    sharedCache(res, 30, 30);
    res.json(answer);
  },
};

