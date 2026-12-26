/**
 * Paid adverts on the home page (2026-12-22). Module: promotions.
 * - Product Boosts: one product in Sponsored Products (models/ProductBoost.ts).
 * - Official Store adverts: the seller's whole store, with its products, in the "<Store> Official Store" row
 *   (models/StoreBoost.ts).
 * Used by controllers/boostController.ts (sellers, staff, the public rows) and controllers/momoController.ts (Paystack's
 * notices for advert payments). Models: BoostSettings (packages, Super Admin only), ProductBoost, StoreBoost,
 * SellerAdjustment. Both kinds are bought and paid the same way, by the same code below.
 *
 * A seller picks a package ("7 days, GH₵40"), for a Product Boost one of its live products, and how to pay:
 * - mobile money: Paystack charges the seller's own number for the package's exact price and the seller approves the
 *   prompt on their phone with their PIN (some networks first send a one-time code, which the seller types in). The
 *   advert starts only when GreenFarm has read the payment back from Paystack and the amount, currency and reference
 *   are what it asked for. Not approved within 10 minutes, it fails and nothing is owed.
 * - earnings: the price is taken from money GreenFarm already holds for the seller (orders delivered and paid, holding
 *   or ready to pay, less corrections), as a "boost" SellerAdjustment that counts in the next payout. Only while seller
 *   payments are open (Finance), and only up to what GreenFarm holds. The advert starts at once.
 * Rules:
 * - Prices come from the saved package, never from the request; an advert keeps a copy of what it was bought with. The
 *   page also sends the price and days the seller saw: when they are no longer the package's, nothing is bought.
 * - The Super Admin chooses where each package's boosts are shown (config/boostPlaces.ts). A boost keeps a copy and is
 *   shown only there, so changing a package is only for new boosts.
 * - A package that includes the home page can't be bought while the Super Admin hides that kind's row there (homeRows).
 * - Product Boosts: only a live listing of the seller's own, in stock, with no other boost waiting or running; at most
 *   BoostSettings.maxPerSeller waiting or running per seller.
 * - Official Store adverts: only a business that can sell and has at least one live product in stock; one waiting or
 *   running per seller.
 * - Shoppers see an advert only between startsAt and endsAt, only with products that are public and in stock, labelled
 *   Sponsored. Unpaid, failed, stopped and expired adverts are never shown.
 * - Paying twice is impossible: one open advert per product or store (unique indexes), and settling is done once in a
 *   transaction.
 */
import { randomBytes } from 'node:crypto';
import mongoose, { type ClientSession, type HydratedDocument, type Model, type QueryFilter, type Types } from 'mongoose';
import BoostSettings, { BOOST_LIMITS, MAX_DESCRIPTION, MAX_PACKAGES } from '../models/BoostSettings.js';
import ProductBoost, { type BoostStatus } from '../models/ProductBoost.js';
import StoreBoost from '../models/StoreBoost.js';
import Product, { listingAvailability, type ProductDocument } from '../models/Product.js';
import { recordOperation } from '../models/PlatformOperation.js';
import SellerAdjustment from '../models/SellerAdjustment.js';
import Vendor, { availableVendorStatus, lockSellingVendor } from '../models/Vendor.js';
import { inPlace, KIND_PLACES, placesOf, placeWords, type BoostPlace } from '../config/boostPlaces.js';
import { GREENFARM_VENDOR_ID, ownedByVendor } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import { transaction } from './orders.js';
import { financeSettings } from './finance.js';
import { siteContent } from './content.js';
import { sellerBalance } from './sellerEarnings.js';
import { notifyAdmin, notifyVendor } from './notifications.js';
import { publicCardFields, publicListings, publicListingSummary, type PublicProduct } from './publicCatalogue.js';
import { publicVendorsInOrder, publicVendorText } from './publicVendors.js';
import { resultsFor } from './boostCounts.js';
import { flyerOf, sellerFlyer } from './boostFlyer.js';
import { chargeCall, maskPhone, MOMO_NETWORKS, paystackOn, verifyTransaction, type ChargeData, type MomoNetwork } from './paystack.js';
import { sameText } from '../config/filledIndex.js';

const DAY = 24 * 60 * 60 * 1000;
/** A mobile money prompt not approved in this time has lapsed on the seller's phone. */
export const BOOST_PROMPT_MS = 10 * 60_000;
/** Paystack references for both kinds: GF-BST then the advert's last 8 characters, then 10 random hex characters. */
export const BOOST_REFERENCE = /^GF-BST[A-F0-9]{8}-[A-F0-9]{10}$/;
const cedis = (amount: number) => `GH₵${amount.toFixed(2)}`;
const day = (date: Date) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Accra' });

/** The copy of a package an advert keeps. */
interface Pack { packageId?: Types.ObjectId | null; name: string; days: number; price: number; places?: BoostPlace[] | null }
/** What both kinds of advert have, so the payment code is written once. */
export interface AdvertFields {
  vendorId: Types.ObjectId;
  product?: Types.ObjectId | null; productName?: string | null;
  storeName?: string | null;
  package: Pack;
  status: BoostStatus; open?: boolean | null; startsAt?: Date | null; endsAt?: Date | null;
  payment: {
    method: 'momo' | 'earnings'; reference?: string | null; phone?: string | null; network?: string | null;
    paystackStatus?: string | null; paidAt?: Date | null; adjustment?: Types.ObjectId | null;
  };
  note: string; by: string; stoppedBy?: string | null; hiddenAt?: Date | null; sellerHidden?: boolean | null;
  remindedAt?: Date | null; endNoticeAt?: Date | null; counted?: boolean | null; createdAt: Date; updatedAt: Date;
}
export type Advert = HydratedDocument<AdvertFields>;
export type AdvertKind = 'product' | 'store';
export const MODELS: Record<AdvertKind, Model<AdvertFields>> = {
  product: ProductBoost as unknown as Model<AdvertFields>,
  store: StoreBoost as unknown as Model<AdvertFields>,
};
export const kindOf = (advert: Pick<AdvertFields, 'storeName'>): AdvertKind => (advert.storeName ? 'store' : 'product');
/** The one thing an open advert holds: its product, or its store. */
const subject = (advert: Pick<AdvertFields, 'storeName' | 'product' | 'vendorId'>) =>
  kindOf(advert) === 'store' ? { vendorId: advert.vendorId } : { product: advert.product };
/** "Kale" or "Lake Farm Official Store", in messages. */
export const advertName = (advert: Pick<AdvertFields, 'storeName' | 'productName'>) =>
  advert.storeName ? `${advert.storeName} Official Store` : advert.productName ?? '';
/**
 * What deleting an advert does (services/advertDeletion.ts): nothing is left ("erased"), it leaves the list and its
 * payment record stays ("hidden"), or it can't be deleted yet (null: running, or the seller is still paying).
 * An unpaid one stays hidden for a day after it was asked for, in case its money still arrives.
 */
export function boostDeletion(advert: Pick<AdvertFields, 'status' | 'endsAt' | 'createdAt' | 'payment'>, now: Date) {
  if (advert.status === 'awaiting-payment' || (advert.status === 'active' && (!advert.endsAt || advert.endsAt > now))) return null;
  const unpaid = !advert.payment.paidAt && ['failed', 'cancelled'].includes(advert.status);
  return unpaid && now.getTime() - advert.createdAt.getTime() >= DAY ? 'erased' as const : 'hidden' as const;
}

/** The saved settings, or the starting ones (boosts off, no packages) before the Super Admin saves any. */
export async function boostSettings() {
  const saved = await BoostSettings.findById('boost').lean();
  if (!saved) return { _id: 'boost', enabled: false, packages: [], storePackages: [], maxPerSeller: 3, updatedBy: '', flyer: undefined };
  // Settings saved before Official Store adverts existed have no store packages.
  return { ...saved, storePackages: saved.storePackages ?? [] };
}

/** Whether the home page shows each kind's row now (Admin → Settings → Homepage sections). */
export async function homeRows(): Promise<Record<AdvertKind, boolean>> {
  const hidden: readonly string[] = (await siteContent()).home?.hidden ?? [];
  return { product: !hidden.includes('sponsored'), store: !hidden.includes('officialStore') };
}

/**
 * The packages sellers can buy now, for the public page with all the plans (/promote): none while boosts are off, and
 * none that would be refused because the home page hides its row. Prices are public; who bought what never is.
 */
export async function plansOnSale() {
  const settings = await boostSettings();
  if (!settings.enabled) return { product: [], store: [] };
  const rows = await homeRows();
  const list = (kind: AdvertKind, packages: typeof settings.packages) => packages
    .map(({ _id, name, days, price, active, description, recommended, places }) =>
      ({ _id, name, days, price, active, description: description ?? '', recommended: recommended === true, places: placesOf(kind, places) }))
    .filter((pack) => pack.active !== false && (rows[kind] || !pack.places.includes('home')))
    .map(({ active: _active, ...pack }) => pack);
  return { product: list('product', settings.packages), store: list('store', settings.storePackages) };
}

/** Checks one list of packages ("Package 1" or "Store package 1" in messages). */
function cleanPackages(list: unknown, kind: AdvertKind) {
  const word = kind === 'store' ? 'Store package' : 'Package';
  if (list === undefined) return [];
  if (!Array.isArray(list) || list.length > MAX_PACKAGES) throw new HttpError(400, `Add at most ${MAX_PACKAGES} ${word.toLowerCase()}s`);
  const cleaned = list.map((raw, index) => {
    const entry = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    const days = Number(entry.days);
    const price = Number(entry.price);
    const label = `${word} ${index + 1}`;
    if (!name || name.length > 40) throw new HttpError(400, `${label}: give it a name of at most 40 characters`);
    if (!Number.isInteger(days) || days < BOOST_LIMITS.days[0] || days > BOOST_LIMITS.days[1]) throw new HttpError(400, `${label}: days must be a whole number from 1 to 60`);
    if (!Number.isFinite(price) || price < BOOST_LIMITS.price[0] || price > BOOST_LIMITS.price[1] || Math.round(price * 100) / 100 !== price)
      throw new HttpError(400, `${label}: the price must be from GH₵1 to GH₵100,000, with at most two decimal places`);
    const description = typeof entry.description === 'string' ? entry.description.trim() : '';
    if (description.length > MAX_DESCRIPTION) throw new HttpError(400, `${label}: the description must be at most ${MAX_DESCRIPTION} characters`);
    // A package from before places existed stays without them until its places are chosen.
    const chosen: unknown[] | undefined = entry.places === undefined ? undefined : Array.isArray(entry.places) ? entry.places : [];
    if (chosen && (!chosen.length || chosen.some((place) => !KIND_PLACES[kind].includes(place as BoostPlace)))) throw new HttpError(400, `${label}: choose at least one place where it is shown`);
    const id = typeof entry._id === 'string' && mongoose.isObjectIdOrHexString(entry._id) ? entry._id : undefined;
    return { ...(id && { _id: new mongoose.Types.ObjectId(id) }), name, days, price, active: entry.active !== false, description, recommended: entry.recommended === true, ...(chosen && { places: placesOf(kind, chosen as string[]) }) };
  });
  if (cleaned.filter((entry) => entry.recommended).length > 1) throw new HttpError(400, `Only one ${word.toLowerCase()} can be recommended`);
  return cleaned;
}

/**
 * How many of each package were sold: paid adverts, whatever happened to them later, by package ID. Boosts bought before
 * 2026-12-23 don't say which package it was; they count for the first one with the same name and days.
 */
export async function soldPackages(settings: Awaited<ReturnType<typeof boostSettings>>) {
  type Sold = { _id: { packageId?: Types.ObjectId; name: string; days: number }; count: number };
  const count = async (kind: AdvertKind) => {
    const packages = kind === 'store' ? settings.storePackages : settings.packages;
    const rows = await MODELS[kind].aggregate<Sold>([
      { $match: { 'payment.paidAt': { $type: 'date' } } },
      { $group: { _id: { packageId: '$package.packageId', name: '$package.name', days: '$package.days' }, count: { $sum: 1 } } },
    ]);
    const sold: Record<string, number> = Object.fromEntries(packages.map((entry) => [String(entry._id), 0]));
    for (const { _id: bought, count: paid } of rows) {
      const key = bought.packageId ? String(bought.packageId) : String(packages.find((entry) => entry.name === bought.name && entry.days === bought.days)?._id);
      if (sold[key] !== undefined) sold[key] += paid;
    }
    return sold;
  };
  const [product, store] = await Promise.all([count('product'), count('store')]);
  return { product, store };
}

/** Checks the Super Admin's packages and switches (controllers/boostController.ts). Returns the clean values. */
export function cleanSettings(body: unknown) {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (typeof input.enabled !== 'boolean') throw new HttpError(400, 'Choose whether sellers can buy boosts');
  const max = Number(input.maxPerSeller);
  if (!Number.isInteger(max) || max < BOOST_LIMITS.maxPerSeller[0] || max > BOOST_LIMITS.maxPerSeller[1])
    throw new HttpError(400, `Boosts per seller must be a whole number from ${BOOST_LIMITS.maxPerSeller[0]} to ${BOOST_LIMITS.maxPerSeller[1]}`);
  if (!Array.isArray(input.packages)) throw new HttpError(400, `Add at most ${MAX_PACKAGES} packages`);
  const packages = cleanPackages(input.packages, 'product');
  const storePackages = cleanPackages(input.storePackages, 'store');
  if (input.enabled && ![...packages, ...storePackages].some((entry) => entry.active))
    throw new HttpError(400, 'Boosts need at least one package on sale. Put one on sale, or switch boosts off first');
  return { enabled: input.enabled, maxPerSeller: max, packages, storePackages };
}

/**
 * Brings adverts up to date: running ones whose days are over become "ended", which frees the product (or the store)
 * for a new one. Mobile money requests are settled by settleBoostPayment.
 */
export async function closeEnded(kind: AdvertKind, filter: { _id?: Types.ObjectId; vendorId?: Types.ObjectId; product?: Types.ObjectId }, now = new Date()) {
  await MODELS[kind].updateMany({ ...filter, status: 'active', endsAt: { $lte: now } }, { $set: { status: 'ended' }, $unset: { open: 1 } });
}

/** Mobile money requests still waiting, checked with Paystack (they may have lapsed). */
async function settleWaiting(kind: AdvertKind, filter: { vendorId?: Types.ObjectId; product?: Types.ObjectId }) {
  const waiting = await MODELS[kind].find({ ...filter, status: 'awaiting-payment' }).select('payment.reference').lean();
  for (const advert of waiting) if (advert.payment.reference) await settleBoostPayment(advert.payment.reference);
}

/** What GreenFarm holds for the seller and could take a boost from; null while seller payments aren't open. */
export async function earningsForBoosts(vendorId: Types.ObjectId) {
  if (!(await financeSettings()).payoutsOpen) return null;
  const balance = await sellerBalance(vendorId);
  return Math.max(0, Math.round((balance.holding.amount + balance.ready.amount + balance.corrections) * 100) / 100);
}

/**
 * A seller's Product Boosts and Official Store adverts, newest first, brought up to date. results: how often each was
 * seen and opened (services/boostCounts.ts); null when it never started or started before counting existed.
 */
export async function sellerBoosts(vendorId: Types.ObjectId) {
  await Promise.all([closeEnded('product', { vendorId }), closeEnded('store', { vendorId })]);
  await settleWaiting('product', { vendorId }).catch(() => undefined); // Paystack down: shown as still waiting
  await settleWaiting('store', { vendorId }).catch(() => undefined);
  const [boosts, stores] = await Promise.all([
    ProductBoost.find({ vendorId, sellerHidden: { $ne: true } }).sort({ createdAt: -1 }).limit(50).select('-hiddenAt').lean(),
    StoreBoost.find({ vendorId, sellerHidden: { $ne: true } }).sort({ createdAt: -1 }).limit(20).select('-hiddenAt').lean(),
  ]);
  const found = await resultsFor([...boosts, ...stores].filter((advert) => advert.counted).map((advert) => advert._id));
  const results = (advert: { _id: Types.ObjectId; counted?: boolean | null }) => (advert.counted ? found.get(String(advert._id)) ?? { views: 0, clicks: 0, places: [] } : null);
  return [...boosts.map((boost) => ({ ...boost, kind: 'product' as const, results: results(boost) })), ...stores.map((store) => ({ ...store, kind: 'store' as const, results: results(store) }))]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/** At most this many running boosts on the seller's Home page; the Boosts page has them all. */
const SUMMARY_SHOWN = 2;

/**
 * For the seller's Home page: its running boosts, the one ending first on top, which kinds it could buy now (a plan on
 * sale, a way to pay, and a product or store that qualifies), and the promotional flyer for the owner, whenever it is on. Only reads, and never asks Paystack: the
 * Boosts page brings payments up to date, and buying checks everything again.
 */
export async function boostSummary(vendorId: Types.ObjectId, owner: boolean, now = new Date()) {
  const fields = 'product productName storeName package status startsAt endsAt counted';
  const [settings, rows, finance, products, stores] = await Promise.all([
    boostSettings(), homeRows(), financeSettings(),
    ProductBoost.find({ vendorId, open: true }).select(fields).lean(), StoreBoost.find({ vendorId, open: true }).select(fields).lean(),
  ]);
  // One whose days are over is still "active" until something looks at it.
  const open = [...products.map((boost) => ({ ...boost, kind: 'product' as const })), ...stores.map((boost) => ({ ...boost, kind: 'store' as const }))]
    .filter((boost) => boost.status !== 'active' || (boost.endsAt && boost.endsAt > now));
  const running = open.filter((boost) => boost.status === 'active').sort((a, b) => a.endsAt!.getTime() - b.endsAt!.getTime());
  const shown = running.slice(0, SUMMARY_SHOWN);
  const counts = await resultsFor(shown.filter((boost) => boost.counted).map((boost) => boost._id));

  const selling = settings.enabled && (paystackOn() || finance.payoutsOpen);
  const forSale = (kind: AdvertKind) => selling && (kind === 'store' ? settings.storePackages : settings.packages)
    .some((pack) => pack.active !== false && (rows[kind] || !placesOf(kind, pack.places).includes('home')));
  const own = { ...ownedByVendor(vendorId), ...listingAvailability(vendorId), stock: { $gt: 0 } };
  const boosted = open.flatMap((boost) => ('product' in boost ? [boost.product] : []));
  const [product, store] = await Promise.all([
    forSale('product') && boosted.length < settings.maxPerSeller ? Product.exists({ ...own, _id: { $nin: boosted } }) : null,
    forSale('store') && !open.some((boost) => boost.kind === 'store') ? Product.exists(own) : null,
  ]);
  const canBoost = { product: !!product, store: !!store };
  return {
    canBoost,
    flyer: owner ? await sellerFlyer(flyerOf(settings.flyer), vendorId, new Set(running.map((boost) => boost.kind))) : null,
    runningCount: running.length,
    running: shown.map(({ _id, kind, package: pack, startsAt, endsAt, counted, ...boost }) => ({
      _id, kind, ...('storeName' in boost ? { storeName: boost.storeName } : { productName: boost.productName }),
      package: { name: pack.name, days: pack.days }, startsAt, endsAt,
      results: counted ? { views: counts.get(String(_id))?.views ?? 0, clicks: counts.get(String(_id))?.clicks ?? 0 } : null,
    })),
  };
}

/** One advert of either kind (the controllers look one up by ID, always with its vendorId). */
export async function findAdvert(filter: { _id: Types.ObjectId | string; vendorId?: Types.ObjectId }) {
  return (await MODELS.product.findOne(filter)) ?? MODELS.store.findOne(filter);
}

export interface BuyInput {
  vendorId: Types.ObjectId; by: string; email: string;
  productId: unknown; packageId: unknown; method: unknown; phone?: string | null; network?: MomoNetwork | null;
  /**
   * The price, days and places on the seller's screen: only compared with the package, never used. A page opened before
   * places existed sends none: it promised the places all boosts had then.
   */
  seenPrice?: unknown; seenDays?: unknown; seenPlaces?: unknown;
}
/** The copy a boost keeps. Refuses the purchase when the package was changed after the seller's page showed it. */
function packAsSeen(kind: AdvertKind, chosen: { _id: Types.ObjectId; name: string; days: number; price: number; places?: string[] | null }, { seenPrice, seenDays, seenPlaces }: Pick<BuyInput, 'seenPrice' | 'seenDays' | 'seenPlaces'>) {
  const places = placesOf(kind, chosen.places);
  const pack = { packageId: chosen._id, name: chosen.name, days: chosen.days, price: chosen.price, places };
  const seen: unknown[] = seenPlaces === undefined ? placesOf(kind) : Array.isArray(seenPlaces) ? seenPlaces : [];
  const samePlaces = new Set(seen).size === places.length && places.every((place) => seen.includes(place));
  if (!samePlaces || (seenPrice !== undefined && seenPrice !== pack.price) || (seenDays !== undefined && seenDays !== pack.days))
    throw new HttpError(409, `${pack.name} has changed. It is now ${cedis(pack.price)} for ${pack.days} ${pack.days === 1 ? 'day' : 'days'}${samePlaces ? '' : `, shown ${placeWords(kind, places)}`}. Nothing was taken. Check it and pay again if you still want it.`);
  return pack;
}
export type BoostAnswer = { state: 'active' | 'pending' | 'code' | 'failed' | 'problem'; message: string; boost: Advert | null };

/**
 * Buys a Product Boost. Earnings: paid and started at once. Mobile money: the request goes to the seller's phone and
 * the answer says what to do next. Every check is on the server: the package and price from the saved settings, the
 * product from the database.
 * @throws 400 a bad choice; 403 boosts off; 409 the product can't be boosted now, too many boosts, not enough earnings;
 *   503 without Paystack (mobile money); 502 when Paystack can't be reached (nothing is left open).
 */
export async function buyBoost(input: BuyInput): Promise<BoostAnswer> {
  const settings = await boostSettings();
  if (!settings.enabled) throw new HttpError(403, "GreenFarm isn't selling boosts right now");
  if (typeof input.productId !== 'string' || !mongoose.isObjectIdOrHexString(input.productId)) throw new HttpError(400, 'Choose a product to boost');
  const chosen = settings.packages.find((entry) => String(entry._id) === input.packageId && entry.active !== false);
  if (!chosen) throw new HttpError(400, 'Choose one of the boost packages');
  const pack = packAsSeen('product', chosen, input);
  if (pack.places.includes('home') && !(await homeRows()).product) throw new HttpError(409, `Sponsored Products isn't on the home page right now, so ${pack.name} can't be bought`);
  if (input.method !== 'momo' && input.method !== 'earnings') throw new HttpError(400, 'Choose how to pay: mobile money or your earnings');
  const productId = new mongoose.Types.ObjectId(input.productId);
  const product = await Product.findOne({ _id: productId, ...ownedByVendor(input.vendorId), ...listingAvailability(input.vendorId) })
    .select('name stock').lean();
  if (!product) throw new HttpError(409, 'Only your products that are live in the store can be boosted');
  if (!(product.stock > 0)) throw new HttpError(409, `${product.name} is out of stock. Add stock before boosting it`);
  // All of the seller's boosts, so one that has just ended doesn't count towards the limit below.
  await Promise.all([closeEnded('product', { product: productId }), closeEnded('product', { vendorId: input.vendorId })]);
  await settleWaiting('product', { product: productId }).catch(() => undefined);
  if (await ProductBoost.exists({ product: productId, open: true })) throw new HttpError(409, `${product.name} already has a boost running or waiting for payment`);
  const atLimit = async () => await ProductBoost.countDocuments({ vendorId: input.vendorId, open: true }) >= settings.maxPerSeller;
  if (await atLimit()) {
    // A request that lapsed on the phone doesn't count either.
    await settleWaiting('product', { vendorId: input.vendorId }).catch(() => undefined);
    if (await atLimit()) throw new HttpError(409, `You can have ${settings.maxPerSeller} boosts running or waiting at a time`);
  }
  const base: Base = { kind: 'product', vendorId: input.vendorId, fields: { product: productId, productName: product.name.slice(0, 200) }, package: pack, by: input.by };
  return input.method === 'earnings' ? payFromEarnings(base) : payByMomo(base, input);
}

/**
 * Buys an Official Store advert: the seller's store in the places of its package. Paid like a Product Boost. @throws as buyBoost; 409 when the business can't sell, has no live product in stock, or already has
 * an advert running or waiting.
 */
export async function buyStoreAd(input: Omit<BuyInput, 'productId'>): Promise<BoostAnswer> {
  const settings = await boostSettings();
  if (!settings.enabled) throw new HttpError(403, "GreenFarm isn't selling boosts right now");
  const chosen = settings.storePackages.find((entry) => String(entry._id) === input.packageId && entry.active !== false);
  if (!chosen) throw new HttpError(400, 'Choose one of the store packages');
  const pack = packAsSeen('store', chosen, input);
  if (pack.places.includes('home') && !(await homeRows()).store) throw new HttpError(409, `The Official Store row isn't on the home page right now, so ${pack.name} can't be bought`);
  if (input.method !== 'momo' && input.method !== 'earnings') throw new HttpError(400, 'Choose how to pay: mobile money or your earnings');
  const vendor = await Vendor.findOne({ _id: input.vendorId, ...availableVendorStatus }).select('name').lean();
  if (!vendor) throw new HttpError(409, 'Your business must be open for orders to advertise its store');
  const vendorId = input.vendorId;
  if (!(await Product.exists({ ...ownedByVendor(vendorId), ...listingAvailability(vendorId), stock: { $gt: 0 } })))
    throw new HttpError(409, 'Your store needs at least one live product in stock before it can be advertised');
  await closeEnded('store', { vendorId });
  await settleWaiting('store', { vendorId }).catch(() => undefined);
  if (await StoreBoost.exists({ vendorId, open: true })) throw new HttpError(409, 'Your store already has an advert running or waiting for payment');
  const base: Base = { kind: 'store', vendorId, fields: { storeName: vendor.name.slice(0, 120) }, package: pack, by: input.by };
  return input.method === 'earnings' ? payFromEarnings(base) : payByMomo(base, input);
}

type Base = {
  kind: AdvertKind; vendorId: Types.ObjectId; by: string; package: Pack;
  fields: { product: Types.ObjectId; productName: string } | { storeName: string };
};
const nameOf = (base: Base) => ('storeName' in base.fields ? `${base.fields.storeName} Official Store` : base.fields.productName);

/** "Kale is now in Sponsored Products on the home page until 30 December 2026.", with the other places when it isn't there. */
const started = (advert: Pick<AdvertFields, 'productName' | 'storeName' | 'endsAt' | 'package'>) => {
  const kind = kindOf(advert), places = placesOf(kind, advert.package.places), until = `until ${day(advert.endsAt!)}.`;
  if (!places.includes('home')) return `${advert.storeName ? 'Your store' : advert.productName} is now shown as Sponsored ${placeWords(kind, places)} ${until}`;
  return advert.storeName ? `Your store is now in its own Official Store row on the home page ${until}` : `${advert.productName} is now in Sponsored Products on the home page ${until}`;
};

/** Takes the price from what GreenFarm holds for the seller and starts the advert, in one transaction. */
export async function payFromEarnings(base: Base): Promise<BoostAnswer> {
  const advert = await transaction(async (session) => {
    // Locks the seller's row, as paying the seller does: two purchases at once, or a purchase and a payment, can't both
    // spend the same money. The second waits and re-reads.
    if (!(await lockSellingVendor(base.vendorId, session))) throw new HttpError(409, 'Your business must be active to buy a boost');
    const held = await earningsForBoosts(base.vendorId);
    if (held === null) throw new HttpError(409, "Paying from your earnings isn't open yet. Pay with mobile money instead.");
    if (held < base.package.price) throw new HttpError(409, `GreenFarm holds ${cedis(held)} of your earnings, less than ${cedis(base.package.price)}. Pay with mobile money instead.`);
    const now = new Date();
    const advertId = new mongoose.Types.ObjectId();
    const [adjustment] = await SellerAdjustment.create([{
      vendorId: base.vendorId, kind: 'boost', amount: -base.package.price, by: base.by,
      ...(base.kind === 'store' ? { storeBoost: advertId } : { boost: advertId }),
      note: `${base.kind === 'store' ? 'Store advert' : 'Boost'}: ${nameOf(base).slice(0, 150)}, ${base.package.name} (${base.package.days} days)`,
    }], { session });
    const [created] = await MODELS[base.kind].create([{
      ...base.fields, vendorId: base.vendorId, package: base.package, by: base.by,
      _id: advertId, status: 'active', open: true, counted: true, startsAt: now, endsAt: new Date(now.getTime() + base.package.days * DAY),
      payment: { method: 'earnings', paidAt: now, adjustment: adjustment!._id },
    }], { session });
    await notifyVendor(base.vendorId, { title: 'Boost started', message: `${started(created!)} Paid ${cedis(base.package.price)} from your earnings.`, type: 'vendor-promotion', permission: 'catalog:read', page: 'boosts' }, session);
    return created!;
  }).catch((error: unknown) => rethrowClash(error, base.kind));
  return { state: 'active', message: `Paid from your earnings. ${started(advert)}`, boost: advert };
}

/** Another advert for the same product (or store) was opened at the same moment. */
function rethrowClash(error: unknown, kind: AdvertKind): never {
  if ((error as { code?: number }).code === 11000)
    throw new HttpError(409, kind === 'store' ? 'Your store already has an advert running or waiting for payment' : 'This product already has a boost running or waiting for payment');
  throw error;
}

/** Sends a Paystack mobile money request to the seller's own phone for the package price. */
async function payByMomo(base: Base, input: Pick<BuyInput, 'email' | 'phone' | 'network'>): Promise<BoostAnswer> {
  if (!paystackOn()) throw new HttpError(503, "Mobile money isn't set up yet. Pay from your earnings, or ask GreenFarm.");
  if (!input.phone) throw new HttpError(400, 'Enter the mobile money number to charge, such as 024 123 4567');
  if (!input.network) throw new HttpError(400, 'Choose the network: MTN, Telecel or AirtelTigo');
  const id = new mongoose.Types.ObjectId();
  const reference = `GF-BST${String(id).slice(-8).toUpperCase()}-${randomBytes(5).toString('hex').toUpperCase()}`;
  const model = MODELS[base.kind];
  const advert = await model.create({
    ...base.fields, vendorId: base.vendorId, package: base.package, by: base.by, _id: id, status: 'awaiting-payment', open: true,
    payment: { method: 'momo', reference, phone: maskPhone(input.phone), network: input.network },
  }).catch((error: unknown) => rethrowClash(error, base.kind));
  const name = nameOf(base);
  let answer: Awaited<ReturnType<typeof chargeCall>>;
  try {
    answer = await chargeCall('/charge', {
      email: input.email, amount: Math.round(base.package.price * 100), currency: 'GHS', reference,
      mobile_money: { phone: input.phone, provider: input.network },
      metadata: {
        boostId: String(id), ...(base.kind === 'store' ? { store: name } : { product: name }),
        custom_fields: [
          { display_name: 'For', variable_name: 'for', value: `${base.kind === 'store' ? 'Official Store advert' : 'Product Boost'}: ${name.slice(0, 150)}` },
          { display_name: 'Package', variable_name: 'package', value: `${base.package.name} (${base.package.days} days)` },
        ],
      },
    });
  } catch (error) {
    await model.updateOne({ _id: id, status: 'awaiting-payment' }, { $set: { status: 'failed', note: 'Paystack could not be reached' }, $unset: { open: 1 } });
    throw error;
  }
  return afterBoostCharge(advert, answer.data, answer.said);
}

/** Saves what Paystack said about an advert charge and turns it into what the seller is told. */
async function afterBoostCharge(advert: Advert, data: ChargeData | null, said: string): Promise<BoostAnswer> {
  const model = MODELS[kindOf(advert)];
  const status = data?.status ?? 'failed';
  const reference = advert.payment.reference!;
  if (status === 'success') {
    const state = await settleBoostPayment(reference);
    const fresh = await model.findById(advert._id);
    if (state === 'active') return { state: 'active', message: `Paid. ${started(fresh!)}`, boost: fresh };
    if (state === 'problem') return { state: 'problem', message: 'GreenFarm is checking this payment. We will tell you when the boost starts.', boost: fresh };
    return { state: 'pending', message: 'Waiting for Paystack to confirm the payment.', boost: fresh };
  }
  if (['failed', 'declined', 'abandoned', 'reversed'].includes(status)) {
    await model.updateOne({ _id: advert._id, status: 'awaiting-payment' }, { $set: { status: 'failed', 'payment.paystackStatus': status, note: `Paystack: ${said || status}`.slice(0, 300) }, $unset: { open: 1 } });
    return { state: 'failed', message: `The payment didn't go through${said ? `: ${said}` : '.'} Check the number and network and try again.`, boost: await model.findById(advert._id) };
  }
  await model.updateOne({ _id: advert._id, status: 'awaiting-payment' }, { 'payment.paystackStatus': status.slice(0, 40) });
  const fresh = await model.findById(advert._id);
  const network = MOMO_NETWORKS[advert.payment.network as MomoNetwork] ?? 'Your network';
  if (status === 'send_otp')
    return { state: 'code', message: `${network} sent a one-time code to ${advert.payment.phone}. Type it in to continue.`, boost: fresh };
  return { state: 'pending', message: `Approve the request on ${advert.payment.phone} with your mobile money PIN. Never tell anyone your PIN.`, boost: fresh };
}

/** The one-time code the seller's network sent them, for an advert request waiting for one. */
export async function submitBoostCode(advert: Advert, code: string): Promise<BoostAnswer> {
  if (!paystackOn()) throw new HttpError(503, "Mobile money isn't set up yet");
  if (!/^\d{4,8}$/.test(code)) throw new HttpError(400, 'Type the code you received: numbers only.');
  if (advert.status !== 'awaiting-payment' || advert.payment.paystackStatus !== 'send_otp') throw new HttpError(409, 'This boost is not waiting for a code');
  const answer = await chargeCall('/charge/submit_otp', { otp: code, reference: advert.payment.reference });
  return afterBoostCharge(advert, answer.data, answer.said);
}

/**
 * Brings an advert's mobile money payment up to date with Paystack (its notice, or a check). Paid with the right
 * amount, currency and reference: the advert starts now, for its days. Paid otherwise: "problem", and the office is
 * told. Failed, or not approved within BOOST_PROMPT_MS: "failed". Done once, however many notices arrive.
 * @returns the advert's status afterwards, or null when no advert has this reference.
 */
export async function settleBoostPayment(reference: string, now = new Date()) {
  const advert = (await MODELS.product.findOne({ 'payment.reference': sameText(reference) })) ?? (await MODELS.store.findOne({ 'payment.reference': sameText(reference) }));
  if (!advert) return null;
  const model = MODELS[kindOf(advert)];
  if (!['awaiting-payment', 'failed', 'cancelled'].includes(advert.status)) return advert.status;
  const found = await verifyTransaction(reference);
  const status = found?.status ?? 'missing';
  const pesewas = Math.round(advert.package.price * 100);
  if (status === 'success') {
    // One whose days are over no longer stands in the way of this one.
    await closeEnded(kindOf(advert), { vendorId: advert.vendorId }, now);
    return transaction(async (session: ClientSession) => {
      const current = await model.findById(advert._id).session(session);
      if (!current || !['awaiting-payment', 'failed', 'cancelled'].includes(current.status)) return current?.status ?? null;
      // Money came after all, so a deleted advert is back in both lists.
      current.set({ hiddenAt: undefined, sellerHidden: undefined });
      const right = found!.reference === reference && found!.amount === pesewas && found!.currency === 'GHS';
      // Money for an advert the seller cancelled, or that lapsed, still starts it if nothing else is running for it.
      const clash = await model.exists({ ...subject(current), open: true, _id: { $ne: current._id } } as QueryFilter<AdvertFields>).session(session);
      if (!right || clash) {
        const store = kindOf(current) === 'store';
        current.set({ status: 'problem', 'payment.paystackStatus': status, note: !right ? `Paystack reported ${found!.amount} ${found!.currency}, expected ${pesewas} GHS` : `Paid while another ${store ? 'advert was running for this store' : 'boost was running for this product'}` });
        current.set('open', undefined);
        await current.save({ session });
        await notifyAdmin('systemAlerts', {
          title: 'Boost payment to check',
          message: `A mobile money payment for ${store ? 'an Official Store advert of' : 'a boost of'} ${store ? current.storeName : current.productName} (reference ${reference}) needs checking: ${current.note}. Check it in the Paystack dashboard and refund it if needed.`,
          link: '/admin/marketplace/boosts',
        }, session);
        return current.status;
      }
      current.set({ status: 'active', open: true, counted: true, startsAt: now, endsAt: new Date(now.getTime() + current.package.days * DAY), 'payment.paidAt': now, 'payment.paystackStatus': status });
      await current.save({ session });
      await notifyVendor(current.vendorId, { title: 'Boost started', message: `${started(current)} Paid ${cedis(current.package.price)} by mobile money.`, type: 'vendor-promotion', permission: 'catalog:read', page: 'boosts' }, session);
      return current.status;
    });
  }
  if (advert.status !== 'awaiting-payment') return advert.status;
  const lapsed = now.getTime() - advert.createdAt.getTime() >= BOOST_PROMPT_MS;
  if (['failed', 'reversed'].includes(status) || lapsed) {
    await model.updateOne({ _id: advert._id, status: 'awaiting-payment' }, {
      $set: { status: 'failed', 'payment.paystackStatus': status, note: lapsed ? 'Not approved within 10 minutes' : `Paystack: ${status}` }, $unset: { open: 1 },
    });
    return 'failed';
  }
  const stillCode = advert.payment.paystackStatus === 'send_otp' && ['ongoing', 'pending'].includes(status);
  if (found && advert.payment.paystackStatus !== status && !stillCode)
    await model.updateOne({ _id: advert._id }, { 'payment.paystackStatus': status });
  return 'awaiting-payment';
}

/** The seller cancels a request still waiting for payment (unless Paystack already has the money: then it starts). */
export async function cancelBoost(advert: Advert) {
  if (advert.status !== 'awaiting-payment') throw new HttpError(409, 'Only a boost waiting for payment can be cancelled');
  const state = await settleBoostPayment(advert.payment.reference!);
  if (state !== 'awaiting-payment') return state;
  await MODELS[kindOf(advert)].updateOne({ _id: advert._id, status: 'awaiting-payment' }, { $set: { status: 'cancelled', note: 'Cancelled by the seller' }, $unset: { open: 1 } });
  return 'cancelled';
}

/** GreenFarm takes a running advert down, with a reason the seller reads. Any refund is decided by staff, by hand. */
export async function stopBoost(id: string, reason: string, admin: { _id: string; email: string }) {
  if (!mongoose.isObjectIdOrHexString(id)) throw new HttpError(404, 'Boost not found');
  if (reason.length < 5 || reason.length > 300) throw new HttpError(400, 'Give a reason of 5 to 300 characters');
  const found = await findAdvert({ _id: new mongoose.Types.ObjectId(id) });
  if (!found) throw new HttpError(404, 'Boost not found');
  const model = MODELS[kindOf(found)];
  // The seller already had every day of one that is over: that is an end, not a stop.
  await closeEnded(kindOf(found), { _id: found._id });
  return transaction(async (session) => {
    const advert = await model.findById(id).session(session);
    if (!advert) throw new HttpError(404, 'Boost not found');
    if (advert.status !== 'active') throw new HttpError(409, 'Only a running boost can be stopped');
    advert.set({ status: 'stopped', note: reason, stoppedBy: admin.email });
    advert.set('open', undefined);
    await advert.save({ session });
    await recordOperation(admin, 'boost-stopped', { kind: 'boost', id, label: advertName(advert) }, undefined, session, reason);
    const what = advert.storeName ? 'your Official Store advert' : `the boost of ${advert.productName}`;
    await notifyVendor(advert.vendorId, { title: 'Boost stopped', message: `GreenFarm stopped ${what}: ${reason}`, type: 'vendor-promotion', permission: 'catalog:read', page: 'boosts' }, session);
    return advert;
  });
}

type Card = Pick<PublicProduct, keyof typeof publicCardFields & keyof PublicProduct> & { _id: Types.ObjectId };
/** Paid adverts take turns every 10 minutes, so each one gets the front of the row in turn. */
const ROTATE_MS = 10 * 60_000;
export const turn = (now: Date, count: number) => (count ? Math.floor(now.getTime() / ROTATE_MS) % count : 0);

/** The boosts of one kind that run now and were bought for this place, the oldest first. */
export const runningBoosts = (kind: AdvertKind, place: BoostPlace, now: Date) =>
  MODELS[kind].find({ status: 'active', startsAt: { $lte: now }, endsAt: { $gt: now }, ...inPlace(kind, place) })
    .select('product vendorId startsAt endsAt').sort({ startsAt: 1, _id: 1 }).limit(200).lean();

/** Which of these stores have a public product in stock, in the order given. */
export async function stockedStores(vendorIds: Types.ObjectId[]) {
  if (!vendorIds.length) return [];
  const stocked = await publicListingSummary<{ _id: Types.ObjectId }>({ $or: vendorIds.map((vendorId) => ownedByVendor(vendorId)), stock: { $gt: 0 } },
    [{ $group: { _id: { $ifNull: ['$vendorId', GREENFARM_VENDOR_ID] } } }]);
  const selling = new Set(stocked.map(({ _id }) => String(_id)));
  return vendorIds.filter((id) => selling.has(String(id)));
}

/**
 * A Sponsored row: products with a boost running now that shoppers can see and buy (public, in stock), starting at a
 * different boost every 10 minutes. place: only boosts bought for it. `only` (conditions on the product: a category, a
 * search) makes the row of a category page or a search. Two reads, whatever the number of boosts.
 */
export async function sponsoredCards(place: BoostPlace, limit: number, now = new Date(), only: QueryFilter<ProductDocument>[] = []) {
  const running = await ProductBoost.find({ status: 'active', startsAt: { $lte: now }, endsAt: { $gt: now }, ...inPlace('product', place) })
    .select('product').sort({ startsAt: 1, _id: 1 }).limit(200).lean();
  if (!running.length) return [];
  const ids = running.map((boost) => boost.product);
  const cards = await publicListings<Card>({ $and: [{ _id: { $in: ids }, stock: { $gt: 0 } }, ...only] }, [{ $project: publicCardFields }]);
  const byId = new Map(cards.map((card) => [String(card._id), card]));
  const ordered = ids.flatMap((id) => byId.get(String(id)) ?? []);
  const shift = turn(now, ordered.length);
  return [...ordered.slice(shift), ...ordered.slice(0, shift)].slice(0, limit);
}

/**
 * "Sponsored stores" on the Vendors page: stores with a paid Official Store advert running now, open and with a product
 * in stock, as directory cards, taking turns like the products.
 * name: a search on that page. Then only stores the search itself finds, and only boosts bought for vendor searches.
 */
export async function sponsoredStores(limit: number, now = new Date(), name = '') {
  const boosted = (await runningBoosts('store', name ? 'vendorsearch' : 'vendors', now)).map(({ vendorId }) => vendorId);
  const named = name && boosted.length ? new Set((await Vendor.find({ _id: { $in: boosted }, name: publicVendorText(name) }).select('_id').lean()).map(({ _id }) => String(_id))) : null;
  const stores = await stockedStores(named ? boosted.filter((id) => named.has(String(id))) : boosted);
  const shift = turn(now, stores.length);
  return publicVendorsInOrder([...stores.slice(shift), ...stores.slice(0, shift)].slice(0, limit));
}

/** At most this many paid stores are tried for one answer (one whose products are all sold out is skipped). */
const STORES_TRIED = 3;

/**
 * The "<Store> Official Store" row: one store with a paid advert running now, and its public, in-stock products, best
 * rated first. When several stores have paid, they take turns every 10 minutes. Nothing while none is running.
 */
export async function officialStore(limit: number, now = new Date()) {
  const running = await StoreBoost.find({ status: 'active', startsAt: { $lte: now }, endsAt: { $gt: now }, ...inPlace('store', 'home') })
    .select('vendorId').sort({ startsAt: 1, _id: 1 }).limit(50).lean();
  const shift = turn(now, running.length);
  for (const { vendorId } of [...running.slice(shift), ...running.slice(0, shift)].slice(0, STORES_TRIED)) {
    // Only public listings of a store that is open (publicListings applies the storefront's rules).
    const products = await publicListings<Card>({ ...ownedByVendor(vendorId), stock: { $gt: 0 } }, [{ $project: publicCardFields }], undefined,
      [{ $sort: { rating: -1, reviewCount: -1, _id: 1 } }, { $limit: limit }]);
    if (!products.length) continue;
    const store = await Vendor.findById(vendorId).select('name slug logo').lean();
    if (store) return { store: { name: store.name, slug: store.slug, logo: store.logo ?? '' }, products };
  }
  return { store: null, products: [] as Card[] };
}
