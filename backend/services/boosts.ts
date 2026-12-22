/**
 * Paid Product Boosts and the home page's Sponsored Products (2026-12-22). Module: promotions.
 * Used by controllers/boostController.ts (sellers, staff, the public row) and controllers/momoController.ts (Paystack's
 * notices for boost payments). Models: BoostSettings (packages, Super Admin only), ProductBoost, SellerAdjustment.
 *
 * A seller picks one of its live products, a package ("7 days, GH₵40") and how to pay:
 * - mobile money: Paystack charges the seller's own number for the package's exact price and the seller approves the
 *   prompt on their phone with their PIN (some networks first send a one-time code, which the seller types in). The
 *   boost starts only when GreenFarm has read the payment back from Paystack and the amount, currency and reference are
 *   what it asked for. Not approved within 10 minutes, it fails and nothing is owed.
 * - earnings: the price is taken from money GreenFarm already holds for the seller (orders delivered and paid, holding
 *   or ready to pay, less corrections), as a "boost" SellerAdjustment that counts in the next payout. Only while seller
 *   payments are open (Finance), and only up to what GreenFarm holds. The boost starts at once.
 * Rules:
 * - Prices come from the saved package, never from the request; a boost keeps a copy of what it was bought with.
 * - Only a live listing of the seller's own, in stock, with no other boost waiting or running; at most
 *   BoostSettings.maxPerSeller waiting or running per seller.
 * - Shoppers see a boost only between startsAt and endsAt, only while the product is public and in stock, labelled
 *   Sponsored. Unpaid, failed, stopped and expired boosts are never shown.
 * - Paying twice is impossible: one open boost per product (unique index), and settling is done once in a transaction.
 */
import { randomBytes } from 'node:crypto';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import BoostSettings, { BOOST_LIMITS, MAX_PACKAGES } from '../models/BoostSettings.js';
import ProductBoost, { type ProductBoostDocument } from '../models/ProductBoost.js';
import Product, { listingAvailability } from '../models/Product.js';
import SellerAdjustment from '../models/SellerAdjustment.js';
import { lockSellingVendor } from '../models/Vendor.js';
import { ownedByVendor } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import { transaction } from './orders.js';
import { financeSettings } from './finance.js';
import { sellerBalance } from './sellerEarnings.js';
import { notifyAdmin, notifyVendor } from './notifications.js';
import { publicCardFields, publicListings, type PublicProduct } from './publicCatalogue.js';
import { chargeCall, maskPhone, MOMO_NETWORKS, paystackOn, verifyTransaction, type ChargeData, type MomoNetwork } from './paystack.js';

const DAY = 24 * 60 * 60 * 1000;
/** A mobile money prompt not approved in this time has lapsed on the seller's phone. */
export const BOOST_PROMPT_MS = 10 * 60_000;
/** Paystack references for boosts: GF-BST then the boost's last 8 characters, then 10 random hex characters. */
export const BOOST_REFERENCE = /^GF-BST[A-F0-9]{8}-[A-F0-9]{10}$/;
const cedis = (amount: number) => `GH₵${amount.toFixed(2)}`;
const day = (date: Date) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Accra' });

/** The saved settings, or the starting ones (boosts off, no packages) before the Super Admin saves any. */
export async function boostSettings() {
  return (await BoostSettings.findById('boost').lean()) ?? { _id: 'boost', enabled: false, packages: [], maxPerSeller: 3, updatedBy: '' };
}

/** Checks the Super Admin's packages and switches (controllers/boostController.ts). Returns the clean values. */
export function cleanSettings(body: unknown) {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (typeof input.enabled !== 'boolean') throw new HttpError(400, 'Choose whether sellers can buy boosts');
  const max = Number(input.maxPerSeller);
  if (!Number.isInteger(max) || max < BOOST_LIMITS.maxPerSeller[0] || max > BOOST_LIMITS.maxPerSeller[1])
    throw new HttpError(400, `Boosts per seller must be a whole number from ${BOOST_LIMITS.maxPerSeller[0]} to ${BOOST_LIMITS.maxPerSeller[1]}`);
  if (!Array.isArray(input.packages) || input.packages.length > MAX_PACKAGES) throw new HttpError(400, `Add at most ${MAX_PACKAGES} packages`);
  const packages = input.packages.map((raw, index) => {
    const entry = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    const days = Number(entry.days);
    const price = Number(entry.price);
    const label = `Package ${index + 1}`;
    if (!name || name.length > 40) throw new HttpError(400, `${label}: give it a name of at most 40 characters`);
    if (!Number.isInteger(days) || days < BOOST_LIMITS.days[0] || days > BOOST_LIMITS.days[1]) throw new HttpError(400, `${label}: days must be a whole number from 1 to 60`);
    if (!Number.isFinite(price) || price < BOOST_LIMITS.price[0] || price > BOOST_LIMITS.price[1] || Math.round(price * 100) / 100 !== price)
      throw new HttpError(400, `${label}: the price must be from GH₵1 to GH₵100,000, with at most two decimal places`);
    const id = typeof entry._id === 'string' && mongoose.isObjectIdOrHexString(entry._id) ? entry._id : undefined;
    return { ...(id && { _id: new mongoose.Types.ObjectId(id) }), name, days, price, active: entry.active !== false };
  });
  if (input.enabled && !packages.some((entry) => entry.active)) throw new HttpError(400, 'Add at least one active package before switching boosts on');
  return { enabled: input.enabled, maxPerSeller: max, packages };
}

/**
 * Brings this seller's (or this product's) boosts up to date: running ones whose days are over become "ended", which
 * frees the product for a new boost. Mobile money requests are settled by settleBoostPayment.
 */
async function closeEnded(filter: { vendorId?: Types.ObjectId; product?: Types.ObjectId }, now = new Date()) {
  await ProductBoost.updateMany({ ...filter, status: 'active', endsAt: { $lte: now } }, { $set: { status: 'ended' }, $unset: { open: 1 } });
}

/** Mobile money requests of this seller (or product) still waiting, checked with Paystack (they may have lapsed). */
async function settleWaiting(filter: { vendorId?: Types.ObjectId; product?: Types.ObjectId }) {
  const waiting = await ProductBoost.find({ ...filter, status: 'awaiting-payment' }).select('payment.reference').lean();
  for (const boost of waiting) if (boost.payment.reference) await settleBoostPayment(boost.payment.reference);
}

/** What GreenFarm holds for the seller and could take a boost from; null while seller payments aren't open. */
export async function earningsForBoosts(vendorId: Types.ObjectId) {
  if (!(await financeSettings()).payoutsOpen) return null;
  const balance = await sellerBalance(vendorId);
  return Math.max(0, Math.round((balance.holding.amount + balance.ready.amount + balance.corrections) * 100) / 100);
}

/** A seller's boosts, newest first, brought up to date. */
export async function sellerBoosts(vendorId: Types.ObjectId) {
  await closeEnded({ vendorId });
  await settleWaiting({ vendorId }).catch(() => undefined); // Paystack down: shown as still waiting
  return ProductBoost.find({ vendorId }).sort({ createdAt: -1 }).limit(50).lean();
}

export interface BuyInput {
  vendorId: Types.ObjectId; by: string; email: string;
  productId: unknown; packageId: unknown; method: unknown; phone?: string | null; network?: MomoNetwork | null;
}
export type BoostAnswer = { state: 'active' | 'pending' | 'code' | 'failed' | 'problem'; message: string; boost: ProductBoostDocument | null };

/**
 * Buys a boost. Earnings: paid and started at once. Mobile money: the request goes to the seller's phone and the
 * answer says what to do next. Every check is on the server: the package and price from the saved settings, the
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
  if (input.method !== 'momo' && input.method !== 'earnings') throw new HttpError(400, 'Choose how to pay: mobile money or your earnings');
  const productId = new mongoose.Types.ObjectId(input.productId);
  const product = await Product.findOne({ _id: productId, ...ownedByVendor(input.vendorId), ...listingAvailability(input.vendorId) })
    .select('name stock').lean();
  if (!product) throw new HttpError(409, 'Only your products that are live in the store can be boosted');
  if (!(product.stock > 0)) throw new HttpError(409, `${product.name} is out of stock. Add stock before boosting it`);
  await closeEnded({ product: productId });
  await settleWaiting({ product: productId }).catch(() => undefined);
  if (await ProductBoost.exists({ product: productId, open: true })) throw new HttpError(409, `${product.name} already has a boost running or waiting for payment`);
  if (await ProductBoost.countDocuments({ vendorId: input.vendorId, open: true }) >= settings.maxPerSeller)
    throw new HttpError(409, `You can have ${settings.maxPerSeller} boosts running or waiting at a time`);
  const pack = { name: chosen.name, days: chosen.days, price: chosen.price };
  const base = { vendorId: input.vendorId, product: productId, productName: product.name.slice(0, 200), package: pack, by: input.by };
  return input.method === 'earnings' ? payFromEarnings(base) : payByMomo(base, input);
}

type Base = { vendorId: Types.ObjectId; product: Types.ObjectId; productName: string; package: { name: string; days: number; price: number }; by: string };

const started = (boost: Pick<ProductBoostDocument, 'productName' | 'endsAt'>) =>
  `${boost.productName} is now in Sponsored Products on the home page until ${day(boost.endsAt!)}.`;

/** Takes the price from what GreenFarm holds for the seller and starts the boost, in one transaction. */
async function payFromEarnings(base: Base): Promise<BoostAnswer> {
  const boost = await transaction(async (session) => {
    // Locks the seller's row, so two purchases at once can't both spend the same money: the second waits and re-reads.
    if (!(await lockSellingVendor(base.vendorId, session))) throw new HttpError(409, 'Your business must be active to buy a boost');
    const held = await earningsForBoosts(base.vendorId);
    if (held === null) throw new HttpError(409, "Paying from your earnings isn't open yet. Pay with mobile money instead.");
    if (held < base.package.price) throw new HttpError(409, `GreenFarm holds ${cedis(held)} of your earnings, less than ${cedis(base.package.price)}. Pay with mobile money instead.`);
    const now = new Date();
    const boostId = new mongoose.Types.ObjectId();
    const [adjustment] = await SellerAdjustment.create([{
      vendorId: base.vendorId, kind: 'boost', amount: -base.package.price, boost: boostId, by: base.by,
      note: `Boost: ${base.productName.slice(0, 150)}, ${base.package.name} (${base.package.days} days)`,
    }], { session });
    const [created] = await ProductBoost.create([{
      ...base, _id: boostId, status: 'active', open: true, startsAt: now, endsAt: new Date(now.getTime() + base.package.days * DAY),
      payment: { method: 'earnings', paidAt: now, adjustment: adjustment!._id },
    }], { session });
    await notifyVendor(base.vendorId, { title: 'Boost started', message: `${started(created!)} ${cedis(base.package.price)} was taken from your earnings.`, type: 'vendor-money', permission: 'catalog:read', page: 'boosts' }, session);
    return created!;
  }).catch(rethrowClash);
  return { state: 'active', message: `Paid from your earnings. ${started(boost)}`, boost };
}

/** Another boost for the same product was opened at the same moment. */
function rethrowClash(error: unknown): never {
  if ((error as { code?: number }).code === 11000) throw new HttpError(409, 'This product already has a boost running or waiting for payment');
  throw error;
}

/** Sends a Paystack mobile money request to the seller's own phone for the package price. */
async function payByMomo(base: Base, input: BuyInput): Promise<BoostAnswer> {
  if (!paystackOn()) throw new HttpError(503, "Mobile money isn't set up yet. Pay from your earnings, or ask GreenFarm.");
  if (!input.phone) throw new HttpError(400, 'Enter the mobile money number to charge, such as 024 123 4567');
  if (!input.network) throw new HttpError(400, 'Choose the network: MTN, Telecel or AirtelTigo');
  const id = new mongoose.Types.ObjectId();
  const reference = `GF-BST${String(id).slice(-8).toUpperCase()}-${randomBytes(5).toString('hex').toUpperCase()}`;
  const boost = await ProductBoost.create({
    ...base, _id: id, status: 'awaiting-payment', open: true,
    payment: { method: 'momo', reference, phone: maskPhone(input.phone), network: input.network },
  }).catch(rethrowClash);
  let answer: Awaited<ReturnType<typeof chargeCall>>;
  try {
    answer = await chargeCall('/charge', {
      email: input.email, amount: Math.round(base.package.price * 100), currency: 'GHS', reference,
      mobile_money: { phone: input.phone, provider: input.network },
      metadata: {
        boostId: String(id), product: base.productName,
        custom_fields: [
          { display_name: 'For', variable_name: 'for', value: `Product Boost: ${base.productName.slice(0, 150)}` },
          { display_name: 'Package', variable_name: 'package', value: `${base.package.name} (${base.package.days} days)` },
        ],
      },
    });
  } catch (error) {
    await ProductBoost.updateOne({ _id: id, status: 'awaiting-payment' }, { $set: { status: 'failed', note: 'Paystack could not be reached' }, $unset: { open: 1 } });
    throw error;
  }
  return afterBoostCharge(boost, answer.data, answer.said);
}

/** Saves what Paystack said about a boost charge and turns it into what the seller is told. */
async function afterBoostCharge(boost: ProductBoostDocument, data: ChargeData | null, said: string): Promise<BoostAnswer> {
  const status = data?.status ?? 'failed';
  const reference = boost.payment.reference!;
  if (status === 'success') {
    const state = await settleBoostPayment(reference);
    const fresh = await ProductBoost.findById(boost._id);
    if (state === 'active') return { state: 'active', message: `Paid. ${started(fresh!)}`, boost: fresh };
    if (state === 'problem') return { state: 'problem', message: 'GreenFarm is checking this payment. We will tell you when the boost starts.', boost: fresh };
    return { state: 'pending', message: 'Waiting for Paystack to confirm the payment.', boost: fresh };
  }
  if (['failed', 'declined', 'abandoned', 'reversed'].includes(status)) {
    await ProductBoost.updateOne({ _id: boost._id, status: 'awaiting-payment' }, { $set: { status: 'failed', 'payment.paystackStatus': status, note: `Paystack: ${said || status}`.slice(0, 300) }, $unset: { open: 1 } });
    return { state: 'failed', message: `The payment didn't go through${said ? `: ${said}` : '.'} Check the number and network and try again.`, boost: await ProductBoost.findById(boost._id) };
  }
  await ProductBoost.updateOne({ _id: boost._id, status: 'awaiting-payment' }, { 'payment.paystackStatus': status.slice(0, 40) });
  const fresh = await ProductBoost.findById(boost._id);
  const network = MOMO_NETWORKS[boost.payment.network as MomoNetwork] ?? 'Your network';
  if (status === 'send_otp')
    return { state: 'code', message: `${network} sent a one-time code to ${boost.payment.phone}. Type it in to continue.`, boost: fresh };
  return { state: 'pending', message: `Approve the request on ${boost.payment.phone} with your mobile money PIN. Never tell anyone your PIN.`, boost: fresh };
}

/** The one-time code the seller's network sent them, for a boost request waiting for one. */
export async function submitBoostCode(boost: ProductBoostDocument, code: string): Promise<BoostAnswer> {
  if (!paystackOn()) throw new HttpError(503, "Mobile money isn't set up yet");
  if (!/^\d{4,8}$/.test(code)) throw new HttpError(400, 'Type the code you received: numbers only.');
  if (boost.status !== 'awaiting-payment' || boost.payment.paystackStatus !== 'send_otp') throw new HttpError(409, 'This boost is not waiting for a code');
  const answer = await chargeCall('/charge/submit_otp', { otp: code, reference: boost.payment.reference });
  return afterBoostCharge(boost, answer.data, answer.said);
}

/**
 * Brings a boost's mobile money payment up to date with Paystack (its notice, or a check). Paid with the right amount,
 * currency and reference: the boost starts now, for its days. Paid otherwise: "problem", and the office is told. Failed,
 * or not approved within BOOST_PROMPT_MS: "failed". Done once, however many notices arrive.
 * @returns the boost's status afterwards, or null when no boost has this reference.
 */
export async function settleBoostPayment(reference: string, now = new Date()) {
  const boost = await ProductBoost.findOne({ 'payment.reference': reference });
  if (!boost) return null;
  if (!['awaiting-payment', 'failed', 'cancelled'].includes(boost.status)) return boost.status;
  const found = await verifyTransaction(reference);
  const status = found?.status ?? 'missing';
  const pesewas = Math.round(boost.package.price * 100);
  if (status === 'success') {
    return transaction(async (session: ClientSession) => {
      const current = await ProductBoost.findById(boost._id).session(session);
      if (!current || !['awaiting-payment', 'failed', 'cancelled'].includes(current.status)) return current?.status ?? null;
      const right = found!.reference === reference && found!.amount === pesewas && found!.currency === 'GHS';
      // Money for a boost the seller cancelled, or that lapsed, still starts it if nothing else is running for the product.
      const clash = await ProductBoost.exists({ product: current.product, open: true, _id: { $ne: current._id } }).session(session);
      if (!right || clash) {
        current.set({ status: 'problem', 'payment.paystackStatus': status, note: !right ? `Paystack reported ${found!.amount} ${found!.currency}, expected ${pesewas} GHS` : 'Paid while another boost was running for this product' });
        current.set('open', undefined);
        await current.save({ session });
        await notifyAdmin('systemAlerts', {
          title: 'Boost payment to check',
          message: `A mobile money payment for a boost of ${current.productName} (reference ${reference}) needs checking: ${current.note}. Check it in the Paystack dashboard and refund it if needed.`,
          link: '/admin/marketplace/boosts',
        }, session);
        return current.status;
      }
      current.set({ status: 'active', open: true, startsAt: now, endsAt: new Date(now.getTime() + current.package.days * DAY), 'payment.paidAt': now, 'payment.paystackStatus': status });
      await current.save({ session });
      await notifyVendor(current.vendorId, { title: 'Boost started', message: `${started(current)} Paid ${cedis(current.package.price)} by mobile money.`, type: 'vendor-money', permission: 'catalog:read', page: 'boosts' }, session);
      return current.status;
    });
  }
  if (boost.status !== 'awaiting-payment') return boost.status;
  const lapsed = now.getTime() - boost.createdAt.getTime() >= BOOST_PROMPT_MS;
  if (['failed', 'reversed'].includes(status) || lapsed) {
    await ProductBoost.updateOne({ _id: boost._id, status: 'awaiting-payment' }, {
      $set: { status: 'failed', 'payment.paystackStatus': status, note: lapsed ? 'Not approved within 10 minutes' : `Paystack: ${status}` }, $unset: { open: 1 },
    });
    return 'failed';
  }
  const stillCode = boost.payment.paystackStatus === 'send_otp' && ['ongoing', 'pending'].includes(status);
  if (found && boost.payment.paystackStatus !== status && !stillCode)
    await ProductBoost.updateOne({ _id: boost._id }, { 'payment.paystackStatus': status });
  return 'awaiting-payment';
}

/** The seller cancels a request still waiting for payment (unless Paystack already has the money: then it starts). */
export async function cancelBoost(boost: ProductBoostDocument) {
  if (boost.status !== 'awaiting-payment') throw new HttpError(409, 'Only a boost waiting for payment can be cancelled');
  const state = await settleBoostPayment(boost.payment.reference!);
  if (state !== 'awaiting-payment') return state;
  await ProductBoost.updateOne({ _id: boost._id, status: 'awaiting-payment' }, { $set: { status: 'cancelled', note: 'Cancelled by the seller' }, $unset: { open: 1 } });
  return 'cancelled';
}

/** GreenFarm takes a running boost down, with a reason the seller reads. Any refund is decided by staff, by hand. */
export async function stopBoost(id: string, reason: string, by: string) {
  if (!mongoose.isObjectIdOrHexString(id)) throw new HttpError(404, 'Boost not found');
  if (reason.length < 5 || reason.length > 300) throw new HttpError(400, 'Give a reason of 5 to 300 characters');
  return transaction(async (session) => {
    const boost = await ProductBoost.findById(id).session(session);
    if (!boost) throw new HttpError(404, 'Boost not found');
    if (boost.status !== 'active') throw new HttpError(409, 'Only a running boost can be stopped');
    boost.set({ status: 'stopped', note: reason, stoppedBy: by });
    boost.set('open', undefined);
    await boost.save({ session });
    await notifyVendor(boost.vendorId, { title: 'Boost stopped', message: `GreenFarm stopped the boost of ${boost.productName}: ${reason}`, type: 'vendor-money', permission: 'catalog:read', page: 'boosts' }, session);
    return boost;
  });
}

type Card = Pick<PublicProduct, keyof typeof publicCardFields & keyof PublicProduct> & { _id: Types.ObjectId };
/** Sponsored Products take turns every 10 minutes, so each paid boost gets the front of the row in turn. */
const ROTATE_MS = 10 * 60_000;

/**
 * The Sponsored Products row: products with a boost running now that shoppers can see and buy (public, in stock),
 * starting at a different boost every 10 minutes. Two reads, whatever the number of boosts.
 */
export async function sponsoredCards(limit: number, now = new Date()) {
  const running = await ProductBoost.find({ status: 'active', startsAt: { $lte: now }, endsAt: { $gt: now } })
    .select('product').sort({ startsAt: 1, _id: 1 }).limit(200).lean();
  if (!running.length) return [];
  const ids = running.map((boost) => boost.product);
  const cards = await publicListings<Card>({ _id: { $in: ids }, stock: { $gt: 0 } }, [{ $project: publicCardFields }]);
  const byId = new Map(cards.map((card) => [String(card._id), card]));
  const ordered = ids.flatMap((id) => byId.get(String(id)) ?? []);
  const shift = ordered.length ? Math.floor(now.getTime() / ROTATE_MS) % ordered.length : 0;
  return [...ordered.slice(shift), ...ordered.slice(0, shift)].slice(0, limit);
}
