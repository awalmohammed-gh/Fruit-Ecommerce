/**
 * A seller's own money (/api/vendors/:slug). Module: finance, seller workspace.
 * - commission (catalog:read): the percentages that count for this business, so the product page can say what it receives.
 * - earnings (earnings:read): what it earned, GreenFarm's percentage, and, once the admin has opened payments, what is
 *   waiting, ready and paid. chart and orders (the same permission): its money over time, and every order.
 * - payoutDetails (payouts:write, the owner only): where GreenFarm sends the money. Asks for the password again.
 * - withdraw, stopWithdrawal (the owner only): asking for the money that is ready (services/withdrawals.ts), with the
 *   password again, and taking that back.
 * Security: the business always comes from vendorAuth, never from the request, and every query is scoped to it. The
 * account number is never sent back in full. No customer, rider or other seller appears here.
 */
import type { Request, Response } from 'express';
import CommissionRate, { rateKey } from '../models/CommissionRate.js';
import { MOMO_NETWORKS, type MomoNetwork } from '../models/RiderPaymentSettings.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import SellerAdjustment from '../models/SellerAdjustment.js';
import SellerPayout from '../models/SellerPayout.js';
import SellerPayoutDetails, { maskedNumber } from '../models/SellerPayoutDetails.js';
import Vendor from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import { roundMoney } from '../config/pricing.js';
import { PAYMENT_DAYS } from '../config/sellerAgreements.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import * as validate from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import { requireOwnPassword } from '../middleware/ownerPassword.js';
import { authorizedVendor } from '../middleware/vendorAuth.js';
import { plannedDays, sheetAt, type Place } from '../services/commission.js';
import { commissionOn, financeSettings } from '../services/finance.js';
import { transaction } from '../services/orders.js';
import { incomePeriod, splitPeriod } from '../services/income.js';
import { earningOrders, sellerBalance } from '../services/sellerEarnings.js';
import { earningsOver, ORDER_STATES, ordersOf, payoutTotals, type OrderState } from '../services/sellerEarningsReport.js';
import { notifyAdmin } from '../services/notifications.js';
import { tellSellers } from '../services/sellerNotices.js';
import { ACCOUNT_WAIT_HOURS, endRequest, requestWithdrawal, withdrawalOf } from '../services/withdrawals.js';

const SHOWN = 100, DAY = 86_400_000;
/** The periods to choose from, and the longest one a seller can choose with two dates. */
const PERIODS = [7, 30, 90], MAX_DAYS = 366;

/** ?days=7|30|90, or null when it is left out. */
function chosenDays(value: unknown) {
  if (value === undefined) return null;
  if (!PERIODS.includes(Number(value))) throw new HttpError(400, 'Choose 7, 30 or 90 days');
  return Number(value);
}
/** ?page= and ?size=: a whole number within its limits; anything else is the default. */
const whole = (value: unknown, fallback: number, max: number) => (typeof value === 'string' && /^[1-9]\d{0,4}$/.test(value) ? Math.min(Number(value), max) : fallback);

/** The seller's account as their own pages show it. `isNew`: changed so lately that no money can be withdrawn to it yet. */
async function shownDetails(vendorId: typeof GREENFARM_VENDOR_ID) {
  const saved = await SellerPayoutDetails.findById(vendorId).lean();
  return saved && { method: saved.method, provider: saved.provider, number: maskedNumber(saved.number), name: saved.name, branch: saved.branch, changedAt: saved.changedAt,
    isNew: saved.changedAt.getTime() + ACCOUNT_WAIT_HOURS * 3_600_000 > Date.now() };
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

  /**
   * GET: totals for all time, the last 30 days beside the 30 before, corrections and payments. Balances only once
   * payments are open. The orders themselves come from `orders`.
   */
  earnings: async (req: Request, res: Response) => {
    const { id: vendorId, permissions } = authorizedVendor(req);
    const settings = await financeSettings();
    const recent = incomePeriod(30), before = splitPeriod(recent.since.getTime() - 30 * DAY, recent.since.getTime());
    const [[totals], balance, corrections, payouts, details, withdrawal, payments, last30, earlier] = await Promise.all([
      Order.aggregate<{ orders: number; sales: number; commission: number }>([
        { $match: earningOrders(vendorId) }, { $group: { _id: null, orders: { $sum: 1 }, sales: { $sum: '$subtotal' }, commission: { $sum: { $ifNull: ['$commission', 0] } } } },
      ]),
      settings.payoutsOpen ? sellerBalance(vendorId) : null,
      SellerAdjustment.find({ vendorId, payout: null }).sort({ createdAt: -1 }).limit(SHOWN).select('kind amount note createdAt').lean(),
      SellerPayout.find({ vendorId, status: { $ne: 'cancelled' } }).sort({ createdAt: -1, _id: -1 }).limit(24).lean(), shownDetails(vendorId),
      settings.payoutsOpen ? withdrawalOf(vendorId) : null, payoutTotals(vendorId), earningsOver(vendorId, recent), earningsOver(vendorId, before),
    ]);
    res.json({
      open: settings.payoutsOpen, holdDays: settings.holdDays, paymentDays: PAYMENT_DAYS, percentage: { on: commissionOn(settings), startsAt: settings.commissionStartsAt },
      totals: { orders: totals?.orders ?? 0, sales: roundMoney(totals?.sales ?? 0), commission: roundMoney(totals?.commission ?? 0), earned: roundMoney((totals?.sales ?? 0) - (totals?.commission ?? 0)) },
      recent: { sales: last30.totals.sales, before: earlier.totals.sales, daily: last30.columns.map((day) => day.sales) },
      balance, payments, corrections,
      // Who at GreenFarm handled a payment is not shown.
      payouts: payouts.map(({ _id, amount, status, to, orders, corrections, reference, createdAt, finishedAt }) => ({
        _id, amount, status, to: `${to.provider} ${maskedNumber(to.number)}`, orders: orders.map(({ order, number, sales, commission, amount }) => ({ _id: order, number, sales, commission, receive: amount })),
        corrections: corrections.map(({ note, amount }) => ({ note, amount })), reference: reference ?? '', at: finishedAt ?? createdAt,
      })),
      // Without the account itself: its full number stays on the server.
      withdrawal: withdrawal && { amount: withdrawal.amount, minimum: withdrawal.minimum, request: withdrawal.request, sending: withdrawal.sending, refused: withdrawal.refused, whyNot: withdrawal.whyNot },
      details, canChangeDetails: permissions.includes('payouts:write'),
      networks: Object.entries(MOMO_NETWORKS).map(([key, label]) => ({ key, label })),
    });
  },

  /** GET ?days=7|30|90 or ?from=&to= (both days included, at most a year): what was sold and earned, by day, week or month. */
  chart: async (req: Request, res: Response) => {
    const { id: vendorId } = authorizedVendor(req);
    const { from, to } = req.query;
    if (from === undefined && to === undefined) return void res.json(await earningsOver(vendorId, incomePeriod(chosenDays(req.query.days) ?? 30)));
    const firstDay = validate.day(from, 'the first day'), lastDay = validate.day(to, 'the last day');
    if (!firstDay || !lastDay) throw new HttpError(400, 'Choose the first and the last day');
    const first = firstDay.getTime(), last = lastDay.getTime();
    if (last < first) throw new HttpError(400, "The last day can't be before the first");
    if (last > Date.now()) throw new HttpError(400, 'Choose days up to today');
    if ((last - first) / DAY >= MAX_DAYS) throw new HttpError(400, 'Choose a year or less');
    res.json(await earningsOver(vendorId, splitPeriod(first, last + DAY)));
  },

  /**
   * GET ?days=&state=&page=&size=: every order that earned something, the newest payment first. Where its money is
   * (`state`) is only told once payments are open; before that, only that an order was paid earlier.
   */
  orders: async (req: Request, res: Response) => {
    const { id: vendorId } = authorizedVendor(req);
    const { payoutsOpen } = await financeSettings();
    const days = chosenDays(req.query.days), state = (req.query.state ?? null) as OrderState | null;
    if (state && !ORDER_STATES.includes(state)) throw new HttpError(400, 'Choose where the money is from the list');
    if (state && !payoutsOpen) throw new HttpError(409, "GreenFarm doesn't pay sellers through this page yet");
    const page = whole(req.query.page, 1, 10_000), size = whole(req.query.size, 10, 100);
    const { orders, total } = await ordersOf(vendorId, { since: days ? incomePeriod(days).since : null, state, page, size });
    res.json({
      orders: orders.map(({ state: where, ...order }) => ({ ...order, state: payoutsOpen || where === 'paid' ? where : null })),
      page, size, total, pages: Math.max(1, Math.ceil(total / size)),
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
    await requireOwnPassword(req, res);
    const changedAt = new Date();
    await transaction(async (session) => {
      // A withdrawal request was for the old account, so it ends here.
      await SellerPayoutDetails.findOneAndUpdate({ _id: vendorId }, { $set: { method, provider, number, name, branch, changedAt, changedBy: req.user._id }, $unset: { request: 1, refused: 1 } }, { upsert: true, runValidators: true, session });
      await VendorActivity.create([data.insert({ actor: String(req.user._id), action: 'payout-details-changed' })], { session });
    });
    // Also by email: if someone else did this, the owner hears about it outside the account.
    void tellSellers({ title: 'Where your money goes was changed', message: `GreenFarm will send your money to ${provider} ${maskedNumber(number)}, ${name}.`, more: ['If you did not change this, change your password and contact GreenFarm now.'] }, [vendorId]);
    res.json({ message: 'Saved. GreenFarm will send your money there.', details: await shownDetails(vendorId) });
  },

  /** POST { expected, password }: asks GreenFarm to send everything that is ready. `expected` is the amount on screen. */
  withdraw: async (req: Request, res: Response) => {
    const { id: vendorId, data } = authorizedVendor(req);
    validate.bodyObject(req.body);
    const { expected } = req.body;
    if (typeof expected !== 'number') throw new HttpError(400, 'Reload the page and try again');
    await requireOwnPassword(req, res);
    const { amount, to } = await transaction(async (session) => {
      const asked = await requestWithdrawal(vendorId, expected, req.user._id, session);
      const seller = await Vendor.findById(vendorId).select('name').session(session).lean();
      await VendorActivity.create([data.insert({ actor: String(req.user._id), action: 'withdrawal-requested' })], { session });
      await notifyAdmin('systemAlerts', { title: 'A seller asks for their money', message: `${seller?.name ?? 'A seller'} asked for a withdrawal. Check it, then pay them.`, link: `/admin/finance/sellers/${vendorId}` }, session);
      return asked;
    });
    // Also by email: if someone else asked, the owner hears about it outside the account.
    void tellSellers({ title: 'You asked for your money', message: `We will check it and send GH₵${amount.toFixed(2)} to ${to.provider} ${maskedNumber(to.number)}, ${to.name}.`, more: ['If you did not ask for this, change your password and contact GreenFarm now.'] }, [vendorId]);
    res.status(201).json({ message: 'GreenFarm has your request. You will hear when the money is sent.' });
  },
  /** DELETE: the owner takes the request back, while nobody has started sending the money. */
  stopWithdrawal: async (req: Request, res: Response) => {
    const { id: vendorId, data } = authorizedVendor(req);
    await transaction(async (session) => {
      await endRequest(vendorId, session);
      await VendorActivity.create([data.insert({ actor: String(req.user._id), action: 'withdrawal-stopped' })], { session });
    });
    res.json({ message: 'Your request was taken back. The money is still yours.' });
  },
};
