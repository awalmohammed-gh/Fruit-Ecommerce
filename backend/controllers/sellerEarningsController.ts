/**
 * A seller's own money (/api/vendors/:slug). Module: finance, seller workspace.
 * - commission (catalog:read): the percentages that count for this business, so the product page can say what it receives.
 * - earnings (earnings:read): what it earned, GreenFarm's percentage, and, once the admin has opened payments, what is
 *   waiting, ready and paid.
 * - payoutDetails (payouts:write, the owner only): where GreenFarm sends the money. Asks for the password again.
 * Security: the business always comes from vendorAuth, never from the request, and every query is scoped to it. The
 * account number is never sent back in full. No customer, rider or other seller appears here.
 */
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import CommissionRate, { rateKey } from '../models/CommissionRate.js';
import { MOMO_NETWORKS, type MomoNetwork } from '../models/RiderPaymentSettings.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import SellerAdjustment from '../models/SellerAdjustment.js';
import SellerPayout from '../models/SellerPayout.js';
import SellerPayoutDetails, { maskedNumber } from '../models/SellerPayoutDetails.js';
import User from '../models/User.js';
import VendorActivity from '../models/VendorActivity.js';
import { roundMoney } from '../config/pricing.js';
import { PAYMENT_DAYS } from '../config/sellerAgreements.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import * as validate from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import { authorizedVendor } from '../middleware/vendorAuth.js';
import { plannedDays, sheetAt, type Place } from '../services/commission.js';
import { commissionOn, financeSettings } from '../services/finance.js';
import { transaction } from '../services/orders.js';
import { earningOrders, sellerBalance, unpaidOrders } from '../services/sellerEarnings.js';
import { tellSellers } from '../services/sellerNotices.js';

const SHOWN = 100;
/** The seller's account as their own pages show it. */
async function shownDetails(vendorId: typeof GREENFARM_VENDOR_ID) {
  const saved = await SellerPayoutDetails.findById(vendorId).lean();
  return saved && { method: saved.method, provider: saved.provider, number: maskedNumber(saved.number), name: saved.name, branch: saved.branch, changedAt: saved.changedAt };
}

export const sellerEarnings = {
  /**
   * GET ?product=id: { on, startsAt, normal, categories: { slug: place }, product: { ...place, sizes: { optionId: place } } | null }.
   * A place is { rate, bands }: its one percentage (null: none) and its price ranges, in pesewas. The page works out the
   * percentage the same way checkout does: size, product, category, normal, by the price typed. Before the start date
   * `on` is false, the seller receives the whole price, and the percentages are those of the start date. GreenFarm's own store has none.
   * `upcoming`: the same percentages from each day a planned increase starts, soonest first.
   */
  commission: async (req: Request, res: Response) => {
    const { id: vendorId, data } = authorizedVendor(req);
    const settings = await financeSettings();
    if (vendorId.equals(GREENFARM_VENDOR_ID) || !settings.commissionStartsAt) return void res.json({ on: false, startsAt: null, normal: { rate: null, bands: [] }, categories: {}, product: null, upcoming: [] });
    const productId = typeof req.query.product === 'string' && req.query.product ? validate.id(req.query.product, 'Product ID') : null;
    const mine = productId && await Product.exists(data.where({ _id: productId }, true));
    const rows = await CommissionRate.find({ $or: [{ scope: { $in: ['normal', 'category'] } }, ...(mine ? [{ _id: rateKey.product(productId) }] : [])] }).select('scope category product rate bands sizes next').lean();
    const at = (moment: Date) => {
      const sheet = sheetAt(rows, moment), product = productId ? sheet.products.get(productId) : undefined;
      const shown = ({ rate, bands }: Place) => ({ rate, bands }), all = (places: Map<string, Place>) => Object.fromEntries([...places].map(([key, place]) => [key, shown(place)]));
      return { normal: shown(sheet.normal), categories: all(sheet.categories), product: product ? { ...shown(product), sizes: all(product.sizes) } : null };
    };
    // Before the start date: the percentages that will count on that day, with any change planned before it already in.
    const on = commissionOn(settings), first = on ? new Date() : settings.commissionStartsAt;
    res.json({ on, startsAt: settings.commissionStartsAt, ...at(first), upcoming: plannedDays(rows, first).map((from) => ({ from, ...at(from) })) });
  },

  /** GET: totals for all time, the orders not paid yet, corrections and payments. States and balances only once payments are open. */
  earnings: async (req: Request, res: Response) => {
    const { id: vendorId, permissions } = authorizedVendor(req);
    const settings = await financeSettings();
    const [[totals], balance, orders, corrections, payouts, details] = await Promise.all([
      Order.aggregate<{ orders: number; sales: number; commission: number }>([
        { $match: earningOrders(vendorId) }, { $group: { _id: null, orders: { $sum: 1 }, sales: { $sum: '$subtotal' }, commission: { $sum: { $ifNull: ['$commission', 0] } } } },
      ]),
      settings.payoutsOpen ? sellerBalance(vendorId) : null, unpaidOrders(vendorId, { limit: SHOWN }),
      SellerAdjustment.find({ vendorId, payout: null }).sort({ createdAt: -1 }).limit(SHOWN).select('kind amount note createdAt').lean(),
      SellerPayout.find({ vendorId, status: { $ne: 'cancelled' } }).sort({ createdAt: -1, _id: -1 }).limit(24).lean(), shownDetails(vendorId),
    ]);
    res.json({
      open: settings.payoutsOpen, holdDays: settings.holdDays, paymentDays: PAYMENT_DAYS, percentage: { on: commissionOn(settings), startsAt: settings.commissionStartsAt },
      totals: { orders: totals?.orders ?? 0, sales: roundMoney(totals?.sales ?? 0), commission: roundMoney(totals?.commission ?? 0), earned: roundMoney((totals?.sales ?? 0) - (totals?.commission ?? 0)) },
      balance,
      orders: orders.map(({ _id, number, paidAt, subtotal, part, net, state }) => ({ _id, number, at: paidAt, sales: subtotal, commission: part, receive: net, ...(settings.payoutsOpen && { state }) })),
      corrections,
      // Who at GreenFarm handled a payment is not shown.
      payouts: payouts.map(({ _id, amount, status, to, orders, corrections, reference, createdAt, finishedAt }) => ({
        _id, amount, status, to: `${to.provider} ${maskedNumber(to.number)}`, orders: orders.map(({ order, number, sales, commission, amount }) => ({ _id: order, number, sales, commission, receive: amount })),
        corrections: corrections.map(({ note, amount }) => ({ note, amount })), reference: reference ?? '', at: finishedAt ?? createdAt,
      })),
      details, canChangeDetails: permissions.includes('payouts:write'),
      networks: Object.entries(MOMO_NETWORKS).map(([key, label]) => ({ key, label })),
    });
  },

  /**
   * PUT: where the money goes. Body: { method: "mobile-money", network, number, name } or { method: "bank", bank, branch,
   * number, name }, and { password }. Takes effect for the next payment; one already being sent keeps its account.
   */
  payoutDetails: async (req: Request, res: Response) => {
    const { id: vendorId, data } = authorizedVendor(req);
    if (vendorId.equals(GREENFARM_VENDOR_ID)) throw new HttpError(409, "GreenFarm's own store isn't paid as a seller");
    validate.bodyObject(req.body);
    const { body } = req;
    const method = body.method as 'mobile-money' | 'bank';
    if (method !== 'mobile-money' && method !== 'bank') throw new HttpError(400, 'Choose mobile money or a bank account');
    const name = validate.text(body, 'name', { max: 80 });
    if (name.length < 2) throw new HttpError(400, 'Enter the name on the account');
    const typed = validate.text(body, 'number', { max: 40 }).replace(/[\s-]/g, '');
    let provider: string, branch = '', number = typed;
    if (method === 'mobile-money') {
      if (!Object.hasOwn(MOMO_NETWORKS, String(body.network))) throw new HttpError(400, 'Choose the mobile money network');
      provider = MOMO_NETWORKS[body.network as MomoNetwork];
      number = typed.replace(/^(\+?233)/, '0');
      if (!/^0\d{9}$/.test(number)) throw new HttpError(400, 'Enter a Ghana mobile money number with 10 digits, for example 0244000111');
    } else {
      provider = validate.text(body, 'bank', { max: 80 });
      if (provider.length < 2) throw new HttpError(400, "Enter the bank's name");
      branch = validate.text(body, 'branch', { max: 80 });
      if (!/^\d{6,20}$/.test(number)) throw new HttpError(400, 'Enter the account number, 6 to 20 digits');
    }
    const user = await User.findById(req.user._id).select('+password');
    if (!user || typeof body.password !== 'string' || !(await bcrypt.compare(body.password, user.password))) throw new HttpError(400, "That password isn't right. Enter the password you sign in with.");
    const changedAt = new Date();
    await transaction(async (session) => {
      await SellerPayoutDetails.findOneAndUpdate({ _id: vendorId }, { $set: { method, provider, number, name, branch, changedAt, changedBy: user._id } }, { upsert: true, runValidators: true, session });
      await VendorActivity.create([data.insert({ actor: String(user._id), action: 'payout-details-changed' })], { session });
    });
    // Also by email: if someone else did this, the owner hears about it outside the account.
    void tellSellers({ title: 'Where your money goes was changed', message: `GreenFarm will send your money to ${provider} ${maskedNumber(number)}, ${name}.`, more: ['If you did not change this, change your password and contact GreenFarm now.'] }, [vendorId]);
    res.json({ message: 'Saved. GreenFarm will send your money there.', details: await shownDetails(vendorId) });
  },
};
