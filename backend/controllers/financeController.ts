/**
 * GreenFarm's money for platform staff (/api/admin/finance). Module: finance.
 * - overview: what came in over a period, kept apart (goods, GreenFarm's percentage, delivery, boosts, tax), and what is owed now.
 * - income, incomeEntries: every source of GreenFarm's money over a period, with its chart, and the payments behind one
 *   source (services/income.ts).
 * - settings, saveSettings: tax, the rider's part of the delivery fee, the percentage's start date, opening payments.
 * - rates, products, saveRate: the percentages (normal, per category, per product and size).
 * - sellers, seller, pay, finish, correct, payouts: what each seller is owed, and paying them.
 * - refunds, refundable, refundSums, refund: money given back to customers.
 * Routes: routes/adminRoutes.ts. finance:read to look, finance:write to pay and refund; only the Super Admin changes
 * settings and percentages. Rules: services/finance.ts, commission.ts, sellerEarnings.ts, refunds.ts.
 * Every change goes to the platform operations log (or the seller's log) with who made it. Nothing here sends money:
 * staff send it by bank or mobile money and record the reference.
 */
import mongoose, { Types } from 'mongoose';
import type { Request, Response } from 'express';
import Category from '../models/Category.js';
import CommissionRate, { rateKey } from '../models/CommissionRate.js';
import { HISTORY_KEPT } from '../models/DeliveryRate.js';
import FinanceSettings, { MAX_COMMISSION, MAX_HOLD_DAYS, MAX_TAX, isPercent, type FinanceValues } from '../models/FinanceSettings.js';
import Order from '../models/Order.js';
import PlatformOperation, { recordOperation } from '../models/PlatformOperation.js';
import Product from '../models/Product.js';
import { optionsOf } from '../models/productOptions.js';
import Refund, { REFUND_BEARERS } from '../models/Refund.js';
import SellerAdjustment, { MAX_CORRECTION } from '../models/SellerAdjustment.js';
import SellerPayout, { type SellerPayoutDocument } from '../models/SellerPayout.js';
import SellerPayoutDetails, { maskedNumber } from '../models/SellerPayoutDetails.js';
import User from '../models/User.js';
import Vendor from '../models/Vendor.js';
import VendorMembership from '../models/VendorMembership.js';
import { auditPlatformOrder } from '../models/VendorActivity.js';
import { roundMoney } from '../config/pricing.js';
import { COMMISSION_NOTICE_DAYS, PAYMENT_DAYS } from '../config/sellerAgreements.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import * as validate from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import { noticeDay, raises, rateFor, rateRows, ruleAt, sheetAt, type RateRule } from '../services/commission.js';
import { agreementProgress } from '../services/vendorAgreements.js';
import { commissionOn, financeSettings } from '../services/finance.js';
import { boostIncome, brandIncome, INCOME_DAYS, INCOME_SOURCES, incomeEntries, incomeOver, type IncomeSource } from '../services/income.js';
import { createNotification } from '../services/notifications.js';
import { queueOrderEmail } from '../services/orderEmails.js';
import { transaction } from '../services/orders.js';
import { operatorCan } from '../services/platformOverview.js';
import { isOwnOrder, refundOrder, refundProblem, refundSums, refundable, rethrowRefundReference, type RefundBearer, type RefundPick } from '../services/refunds.js';
import { cashHeld, shortagesLeft } from '../services/riderPayments.js';
import { cancelPayout, emptyBalance, markPaid, nextPayout, rethrowPayoutClash, sellerBalance, sellerBalances, startPayout, unpaidOrders } from '../services/sellerEarnings.js';
import { tellSellers } from '../services/sellerNotices.js';

const DAY = 86_400_000;
const PAGE = 20;
const independent = { $nin: [GREENFARM_VENDOR_ID, null] };
const cedis = (value: number) => `GH₵${value.toFixed(2)}`;
const pageOf = (req: Request) => Math.max(1, Number.parseInt(String(req.query.page ?? ''), 10) || 1);
const pagination = (page: number, total: number) => ({ page, limit: PAGE, total, totalPages: Math.max(1, Math.ceil(total / PAGE)) });
const day = (date: Date) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** When a record was written: the schema's timestamps write createdAt, which its inferred type leaves out. */
const madeAt = (row: object) => (row as { createdAt?: Date }).createdAt;
const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function percentage(value: unknown, max: number, what: string) {
  if (!isPercent(value, max)) throw new HttpError(400, `Enter ${what} from 0 to ${max}%, with at most two decimals`);
  return value;
}
function yesNo(value: unknown, message: string) {
  if (typeof value !== 'boolean') throw new HttpError(400, message);
  return value;
}

/** Saves values on a settings document with a history entry; someone else's save in between is refused, never lost. */
async function keep<T extends object>(document: { set: (values: object) => unknown; history: { push: (entry: never) => unknown; length: number; splice: (start: number, count: number) => unknown }; save: () => Promise<unknown> }, values: T, by: string, entry: object = values) {
  document.set({ ...values, updatedBy: by });
  document.history.push({ ...entry, by, at: new Date() } as never);
  if (document.history.length > HISTORY_KEPT) document.history.splice(0, document.history.length - HISTORY_KEPT);
  await document.save().catch((error: unknown) => {
    if (error instanceof mongoose.Error.VersionError || (error as { code?: number }).code === 11000)
      throw new HttpError(409, 'Someone else changed this just now. Reload the page and try again.');
    throw error;
  });
}

async function shownSettings() {
  const [current, saved] = await Promise.all([financeSettings(), FinanceSettings.findById('finance').lean()]);
  return {
    ...current, commissionOn: commissionOn(current), noticeDays: COMMISSION_NOTICE_DAYS, earliestStart: noticeDay().toISOString().slice(0, 10),
    updatedBy: saved?.updatedBy ?? null, updatedAt: saved?.updatedAt ?? null, history: [...(saved?.history ?? [])].reverse(),
  };
}

/** The seller behind a vendor ID; GreenFarm's own store is never one. */
async function sellerOf(req: Request) {
  const id = validate.id(req.params.vendorId, 'Seller');
  const vendor = id === String(GREENFARM_VENDOR_ID) ? null : await Vendor.findById(id).select('name slug status').lean();
  if (!vendor) throw new HttpError(404, 'Seller not found');
  return vendor;
}
/** Staff who also work for a business can't pay it or add money to it. */
async function refuseOwnBusiness(email: string, vendorId: Types.ObjectId) {
  const user = await User.findOne({ email: email.toLowerCase() }).select('_id').lean();
  if (user && await VendorMembership.exists({ vendorId, userId: user._id, active: true })) throw new HttpError(403, 'Someone else has to handle the money of your own business');
}

/** A payment as staff see it. Without finance:write the account number is masked. */
const shownPayout = (payout: Pick<SellerPayoutDocument, '_id' | 'amount' | 'status' | 'to' | 'orders' | 'corrections' | 'startedBy'> & { [key: string]: unknown }, full: boolean) => ({
  _id: payout._id, amount: payout.amount, status: payout.status, to: { ...payout.to, number: full ? payout.to.number : maskedNumber(payout.to.number) },
  orders: payout.orders, corrections: payout.corrections, reference: payout.reference ?? '', cancelReason: payout.cancelReason ?? '',
  startedBy: payout.startedBy, createdAt: payout.createdAt, finishedBy: payout.finishedBy ?? null, finishedAt: payout.finishedAt ?? null,
});

/** Reads { items: [{ line, quantity }], deliveryFee, paidBy } from a refund request. */
function readPicks(body: Record<string, unknown>) {
  const { items } = body;
  if (!Array.isArray(items) || items.length > 200) throw new HttpError(400, 'Choose the items to refund');
  const picks = items.map((item: unknown): RefundPick => {
    validate.bodyObject(item);
    if (!Number.isInteger(item.line) || !Number.isInteger(item.quantity)) throw new HttpError(400, 'Choose the items to refund');
    return { line: item.line as number, quantity: item.quantity as number };
  });
  if (new Set(picks.map((pick) => pick.line)).size !== picks.length) throw new HttpError(400, 'Choose each item once');
  const paidBy = body.paidBy as RefundBearer;
  if (!REFUND_BEARERS.includes(paidBy)) throw new HttpError(400, 'Choose who pays for this refund');
  return { picks, withDelivery: yesNo(body.deliveryFee, 'Choose whether the delivery fee goes back'), paidBy };
}

/** The day an increase saved now would start; null when it counts with the rest because the percentages haven't started. */
const increaseDay = (settings: FinanceValues, now = new Date()) => (settings.commissionStartsAt && settings.commissionStartsAt < noticeDay(now) ? noticeDay(now) : null);
/** A planned increase that hasn't started, as the page shows it. */
const plannedOf = (row: { next?: { rate?: number | null; sizes: { variant: unknown; rate: number }[]; from: Date } | null } | undefined) =>
  (row?.next && row.next.from > new Date() ? { rate: row.next.rate ?? null, sizes: row.next.sizes, from: row.next.from } : null);

async function shownRates() {
  const [categories, rows, settings] = await Promise.all([
    Category.find().select('name slug isActive').sort({ name: 1 }).lean(),
    CommissionRate.find({ scope: { $ne: 'product' } }).lean(),
    shownSettings(),
  ]);
  const byKey = new Map(rows.map((row) => [row._id, row]));
  const shown = (key: string) => {
    const row = byKey.get(key);
    return { rate: row ? ruleAt(row, new Date()).rate : null, next: plannedOf(row), updatedBy: row?.updatedBy ?? null, updatedAt: row?.updatedAt ?? null, history: [...(row?.history ?? [])].reverse() };
  };
  return {
    normal: shown(rateKey.normal), max: MAX_COMMISSION,
    categories: categories.map(({ name, slug, isActive }) => ({ name, slug, isActive, ...shown(rateKey.category(slug)) })),
    startsAt: settings.commissionStartsAt, on: settings.commissionOn, raisesFrom: increaseDay(settings),
  };
}

/**
 * Tells the sellers a changed percentage matters to, once a start date has been announced. `starts` is the day of an
 * increase that waits; `stopped` says an increase they were told about won't happen.
 */
function announceRate(settings: FinanceValues, where: string, { rate, sizes: { length: sizes } }: RateRule, starts: Date | null, stopped: boolean, vendorIds?: Types.ObjectId[]) {
  if (!settings.commissionStartsAt || vendorIds?.length === 0) return;
  if (starts) return void tellSellers({ title: "GreenFarm's percentage will change", message: sizes
    ? `From ${day(starts)} GreenFarm changes its percentage for sizes of ${where}. Open the product to see what you will receive.` : rate === null ? `From ${day(starts)} ${where} no longer has its own percentage, so the more general one counts.` : `From ${day(starts)} GreenFarm keeps ${rate}% of your price on ${where}.`,
    more: ['Orders placed before that day are not affected.', 'You decide whether to continue selling. If you have questions, contact GreenFarm before that day.'] }, vendorIds);
  const from = (stopped ? 'The change planned before is cancelled. ' : '') + (commissionOn(settings) ? 'It counts for new orders from now on; orders already placed keep theirs.' : `It starts on ${day(settings.commissionStartsAt)}.`);
  void tellSellers({ title: "GreenFarm's percentage changed", message: sizes
    ? `GreenFarm changed its percentage for sizes of ${where}. Open the product to see what you will receive. ${from}` : rate === null ? `${where} no longer has its own percentage, so the more general one counts. ${from}` : `GreenFarm keeps ${rate}% of your price on ${where}. ${from}` }, vendorIds);
}

export const financeController = {
  /** GET ?days=7|30|90|365: money in over the period (by the day it was paid) and what is owed right now. */
  overview: async (req: Request, res: Response) => {
    const days = req.query.days === undefined ? 30 : Number(req.query.days);
    if (![7, 30, 90, 365].includes(days)) throw new HttpError(400, 'Choose 7, 30, 90 or 365 days');
    const today = new Date(); today.setUTCHours(0, 0, 0, 0);
    const since = new Date(today.getTime() - (days - 1) * DAY);
    const seller = { $not: [{ $in: [{ $ifNull: ['$vendorId', GREENFARM_VENDOR_ID] }, [GREENFARM_VENDOR_ID]] }] };
    const when = (condition: unknown, field: string) => ({ $sum: { $cond: [condition, { $ifNull: [field, 0] }, 0] } });
    const [[sales], refunds, [paidOut], held, unchecked, shortages, balances, [sending], settings] = await Promise.all([
      Order.aggregate<Record<'orders' | 'own' | 'sellers' | 'commission' | 'delivery' | 'riders' | 'tax' | 'total', number>>([
        { $match: { status: 'Delivered', isPaid: true, paidAt: { $gte: since } } },
        { $group: { _id: null, orders: { $sum: 1 }, own: when({ $not: [seller] }, '$subtotal'), sellers: when(seller, '$subtotal'), commission: when(true, '$commission'),
          // An order the customer's own rider collected used no GreenFarm rider.
          delivery: when(true, '$deliveryFee'), riders: when({ $ne: ['$fulfilment', 'pickup'] }, '$riderShare'), tax: when(true, '$tax'), total: when(true, '$total') } },
      ]),
      Refund.aggregate<{ _id: string; count: number; goods: number; tax: number; delivery: number; commission: number; total: number }>([
        { $match: { createdAt: { $gte: since } } },
        { $group: { _id: '$paidBy', count: { $sum: 1 }, goods: { $sum: '$goods' }, tax: { $sum: '$tax' }, delivery: { $sum: '$deliveryFee' }, commission: { $sum: '$commission' }, total: { $sum: '$total' } } },
      ]),
      SellerPayout.aggregate<{ amount: number; count: number }>([{ $match: { status: 'paid', finishedAt: { $gte: since } } }, { $group: { _id: null, amount: { $sum: '$amount' }, count: { $sum: 1 } } }]),
      cashHeld(),
      Order.aggregate<{ amount: number; count: number }>([{ $match: { 'payment.method': 'mobile-money', 'payment.check.state': { $in: ['pending', 'problem'] } } }, { $group: { _id: null, amount: { $sum: '$payment.amount' }, count: { $sum: 1 } } }]),
      shortagesLeft(), sellerBalances(),
      SellerPayout.aggregate<{ amount: number; count: number }>([{ $match: { open: true } }, { $group: { _id: null, amount: { $sum: '$amount' }, count: { $sum: 1 } } }]),
      shownSettings(),
    ]);
    // Product Boosts and Official Store adverts sellers paid for are GreenFarm's too.
    const [boosts, brandAdverts] = await Promise.all([boostIncome(since), brandIncome(since)]);
    const back = (key: 'count' | 'goods' | 'tax' | 'delivery' | 'commission' | 'total', by?: string) => roundMoney(refunds.filter((row) => !by || row._id === by).reduce((sum, row) => sum + row[key], 0));
    const money = (value: number | undefined) => roundMoney(value ?? 0);
    const owed = [...balances.values()].reduce((sum, balance) => ({
      waiting: sum.waiting + balance.waiting.amount, holding: sum.holding + balance.holding.amount, ready: sum.ready + balance.ready.amount, corrections: sum.corrections + balance.corrections,
    }), { waiting: 0, holding: 0, ready: 0, corrections: 0 });
    const delivery = { fees: money(sales?.delivery), riders: money(sales?.riders), refunded: back('delivery') };
    const commission = { taken: money(sales?.commission), returned: back('commission') };
    const ownGoods = { sold: money(sales?.own), refunded: back('goods', 'greenfarm') };
    res.json({
      days, since, orders: sales?.orders ?? 0, collected: money(sales?.total),
      sellerGoods: money(sales?.sellers), ownGoods, commission, delivery, boosts, brandAdverts,
      tax: { on: settings.taxEnabled, collected: money(sales?.tax), refunded: back('tax') },
      // What is really GreenFarm's: its own goods, its percentage, its part of delivery, paid boosts and brand adverts, less refunds. Tax is not income.
      income: roundMoney(ownGoods.sold - ownGoods.refunded + commission.taken - commission.returned + delivery.fees - delivery.riders - delivery.refunded + boosts.products.amount + boosts.stores.amount + brandAdverts.amount),
      refunds: { count: refunds.reduce((sum, row) => sum + row.count, 0), total: back('total') },
      paidToSellers: { amount: money(paidOut?.amount), count: paidOut?.count ?? 0 },
      now: {
        cashWithRiders: roundMoney([...held.values()].reduce((sum, row) => sum + row.amount, 0)),
        mobileMoneyToCheck: { amount: money(unchecked[0]?.amount), count: unchecked[0]?.count ?? 0 },
        shortages: roundMoney([...shortages.values()].reduce((sum, left) => sum + left, 0)),
        sellers: { waiting: roundMoney(owed.waiting), holding: roundMoney(owed.holding), ready: roundMoney(owed.ready), corrections: roundMoney(owed.corrections),
          late: [...balances.values()].filter((balance) => balance.late).length, sending: money(sending?.amount), total: roundMoney(owed.waiting + owed.holding + owed.ready + owed.corrections + (sending?.amount ?? 0)) },
      },
      payoutsOpen: settings.payoutsOpen, commissionStartsAt: settings.commissionStartsAt, commissionOn: settings.commissionOn,
    });
  },

  /** GET ?days=7|30|90|365: every source of GreenFarm's money over the period, column by column for the chart. */
  income: async (req: Request, res: Response) => {
    const days = req.query.days === undefined ? 30 : Number(req.query.days);
    if (!(INCOME_DAYS as readonly number[]).includes(days)) throw new HttpError(400, 'Choose 7, 30, 90 or 365 days');
    res.json(await incomeOver(days));
  },
  /** GET /income/:source?days=&page=: the payments behind one source, newest first, 20 to a page. */
  incomeEntries: async (req: Request, res: Response) => {
    const source = String(req.params.source) as IncomeSource;
    if (!INCOME_SOURCES.includes(source)) throw new HttpError(404, 'There is no such source of money');
    const days = req.query.days === undefined ? 30 : Number(req.query.days);
    if (!(INCOME_DAYS as readonly number[]).includes(days)) throw new HttpError(400, 'Choose 7, 30, 90 or 365 days');
    res.json(await incomeEntries(source, days, Math.min(pageOf(req), 500)));
  },

  settings: async (_req: Request, res: Response) => res.json({ settings: await shownSettings() }),
  /**
   * PUT (Super Admin): every finance rule at once. Body: { taxEnabled, taxRate, riderShare, commissionStartsAt:
   * "YYYY-MM-DD" | null, payoutsOpen, holdDays }. A new start date gives sellers COMMISSION_NOTICE_DAYS whole days, because
   * sellers were promised time to decide; they are told at once. New orders use the rest straight away.
   */
  saveSettings: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const { body } = req;
    const current = await financeSettings();
    let commissionStartsAt: Date | null = null;
    if (body.commissionStartsAt !== null) {
      const text = body.commissionStartsAt;
      commissionStartsAt = typeof text === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00.000Z`) : null;
      if (!commissionStartsAt || Number.isNaN(commissionStartsAt.getTime()) || commissionStartsAt.toISOString().slice(0, 10) !== text) throw new HttpError(400, 'Choose the date the percentages start');
    }
    const sameStart = (current.commissionStartsAt?.toISOString().slice(0, 10) ?? null) === (commissionStartsAt?.toISOString().slice(0, 10) ?? null);
    if (sameStart) commissionStartsAt = current.commissionStartsAt;
    const today = new Date(); today.setUTCHours(0, 0, 0, 0);
    if (!sameStart && commissionStartsAt) {
      if (commissionStartsAt < noticeDay()) throw new HttpError(400, `Sellers need at least ${COMMISSION_NOTICE_DAYS} days' notice. Choose ${day(noticeDay())} or later.`);
      if (commissionStartsAt.getTime() > today.getTime() + 366 * DAY) throw new HttpError(400, 'Choose a date within the next year');
    }
    const holdDays = body.holdDays;
    if (!Number.isInteger(holdDays) || (holdDays as number) < 0 || (holdDays as number) > MAX_HOLD_DAYS) throw new HttpError(400, `Enter 0 to ${MAX_HOLD_DAYS} waiting days`);
    const values: FinanceValues = {
      taxEnabled: yesNo(body.taxEnabled, 'Choose whether customers pay tax'), taxRate: percentage(body.taxRate, MAX_TAX, 'a tax percentage'),
      riderShare: percentage(body.riderShare, 100, "the rider's part"), commissionStartsAt,
      payoutsOpen: yesNo(body.payoutsOpen, 'Choose whether sellers can be paid'), holdDays: holdDays as number,
    };
    if ((Object.keys(values) as (keyof FinanceValues)[]).every((key) => key === 'commissionStartsAt' ? sameStart : current[key] === values[key]))
      return void res.json({ message: 'Nothing changed', settings: await shownSettings() });
    const by = req.admin.email;
    await keep(await FinanceSettings.findById('finance') ?? new FinanceSettings({ _id: 'finance', ...values, updatedBy: by }), values, by);
    await recordOperation(req.admin, 'finance-settings-saved', { kind: 'finance', id: 'finance',
      label: `Tax ${values.taxEnabled ? `${values.taxRate}%` : 'off'}, rider ${values.riderShare}% of delivery, wait ${values.holdDays} days` },
      `percentages ${commissionStartsAt ? commissionStartsAt.toISOString().slice(0, 10) : 'off'}, pay ${values.payoutsOpen ? 'open' : 'off'}`);
    if (!sameStart) void tellSellers(commissionStartsAt ? {
      title: 'GreenFarm will keep a percentage of sales', message: `From ${day(commissionStartsAt)}, GreenFarm keeps a percentage of the price of goods you sell. See what you will receive on each product in Seller Center.`,
      more: ['Orders placed before that day are not affected, and the percentage is never taken from delivery or tax.', 'You decide whether to continue selling. If you have questions, contact GreenFarm before that day.'],
    } : { title: 'GreenFarm keeps no percentage', message: "GreenFarm's percentage is switched off. You receive the full price of goods in new orders." });
    if (values.payoutsOpen && !current.payoutsOpen) void tellSellers({
      title: 'GreenFarm now pays sellers here', message: 'You can now see what is ready for you and every payment on your Earnings page. Add where we should send your money, if you have not yet.',
    });
    res.json({ message: 'Finance settings saved', settings: await shownSettings() });
  },

  /** GET: who on GreenFarm has accepted the seller agreement as it reads now. */
  agreements: async (_req: Request, res: Response) => {
    const { waitingIds: _ids, ...progress } = await agreementProgress();
    res.json(progress);
  },
  /** POST (Super Admin): asks every seller who hasn't accepted to read it, in Seller Center and by email. Once a day. */
  remindAgreements: async (req: Request, res: Response) => {
    const { waitingIds } = await agreementProgress();
    if (!waitingIds.length) throw new HttpError(409, 'Every seller has accepted the agreement');
    if (await PlatformOperation.exists({ action: 'seller-agreement-reminder', createdAt: { $gt: new Date(Date.now() - DAY) } })) throw new HttpError(409, 'Sellers were already reminded today. Try again tomorrow.');
    const asked = `${waitingIds.length} ${waitingIds.length === 1 ? 'seller' : 'sellers'}`;
    await recordOperation(req.admin, 'seller-agreement-reminder', { kind: 'finance', id: 'agreements', label: asked });
    void tellSellers({
      title: 'Please read the new seller agreement', message: 'GreenFarm changed the seller agreement: how your money is kept safe, when you are paid, the percentage and refunds. Read it and accept it in Seller Center.',
      more: ['Only the owner of the business can accept it.', 'You decide whether to continue selling. If you have questions, contact GreenFarm.'], page: 'agreements',
    }, waitingIds);
    res.json({ message: `${asked} asked to read the agreement` });
  },

  rates: async (_req: Request, res: Response) => res.json(await shownRates()),
  /** GET ?search&own=true&page: sellers' products with the percentage each size has now and where it comes from. */
  products: async (req: Request, res: Response) => {
    const page = pageOf(req);
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : '';
    const own = req.query.own === 'true' ? await CommissionRate.find({ scope: 'product' }).sort({ updatedAt: -1 }).limit(500).distinct('product') : null;
    const filter = { vendorId: independent, publicationStatus: { $ne: 'archived' as const }, ...(search && { name: { $regex: escapeRegex(search), $options: 'i' } }), ...(own && { _id: { $in: own } }) };
    const [products, total] = await Promise.all([
      Product.find(filter).sort({ name: 1, _id: 1 }).skip((page - 1) * PAGE).limit(PAGE).select('name image category vendorId unit price stock variants').lean(),
      Product.countDocuments(filter),
    ]);
    const [rates, sellers, saved] = await Promise.all([
      rateRows(products), Vendor.find({ _id: { $in: products.map((product) => product.vendorId!) } }).select('name').lean(),
      CommissionRate.find({ _id: { $in: products.map((product) => rateKey.product(product._id)) } }).select('next updatedBy updatedAt history').lean(),
    ]);
    const sheet = sheetAt(rates, new Date());
    const names = new Map(sellers.map((seller) => [String(seller._id), seller.name])), rows = new Map(saved.map((row) => [row._id, row]));
    res.json({
      products: products.map((product) => {
        const row = rows.get(rateKey.product(product._id)), set = sheet.products.get(String(product._id));
        return {
          _id: product._id, name: product.name, image: product.image, category: product.category, seller: names.get(String(product.vendorId)) ?? '', rate: set?.rate ?? null,
          sizes: optionsOf(product).map((option) => ({ _id: option._id, label: option.label, price: option.price, own: set?.sizes.get(String(option._id)) ?? null, now: rateFor(sheet, product, option._id) })),
          next: plannedOf(row), updatedBy: row?.updatedBy ?? null, updatedAt: row?.updatedAt ?? null, history: [...(row?.history ?? [])].reverse(),
        };
      }), pagination: pagination(page, total),
    });
  },
  /**
   * PUT (Super Admin) /rates/normal, /rates/category/:id or /rates/product/:id. Body: { rate: number | null, sizes? }.
   * null takes the percentage away, so the more general one counts; 0 means GreenFarm takes nothing there. `sizes` (a
   * product only): [{ variant, rate }] for the sizes with their own.
   * While the percentages count, or start within days, a change that costs a seller more waits for noticeDay and the
   * old one counts until then. Anything else counts at once and replaces an increase that was still waiting.
   */
  saveRate: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const scope = String(req.params.scope);
    const rate = req.body.rate === null ? null : percentage(req.body.rate, MAX_COMMISSION, 'a percentage');
    let key: string, where: string, fixed: { category?: string; product?: Types.ObjectId; vendorId?: Types.ObjectId | null | undefined } = {}, about = { _id: '' as unknown, category: '' }, parts: unknown[] = [''], sizes: { variant: Types.ObjectId; rate: number }[] = [], sellers: Types.ObjectId[] | undefined, label: string;
    if (scope === 'normal') { key = rateKey.normal; where = 'products without another percentage'; label = 'All other products'; }
    else if (scope === 'category') {
      const category = await Category.findOne({ slug: String(req.params.id) }).select('name slug').lean();
      if (!category) throw new HttpError(404, 'Category not found');
      key = rateKey.category(category.slug); where = label = category.name; fixed = { category: category.slug }; about = { _id: '', category: category.slug };
      sellers = (await Product.distinct('vendorId', { category: category.slug, vendorId: independent, publicationStatus: { $ne: 'archived' } })) as Types.ObjectId[];
    } else if (scope === 'product') {
      const product = await Product.findOne({ _id: validate.id(req.params.id, 'Product ID'), vendorId: independent }).select('name category vendorId unit price stock variants').lean();
      if (!product) throw new HttpError(404, "Seller's product not found");
      const options = optionsOf(product), given: unknown = req.body.sizes ?? [];
      if (!Array.isArray(given) || given.length > options.length) throw new HttpError(400, 'Choose the sizes again');
      sizes = given.map((size: unknown) => {
        validate.bodyObject(size);
        const option = options.find((entry) => String(entry._id) === size.variant);
        if (!option) throw new HttpError(409, 'The sizes of this product changed. Close this and open it again.');
        return { variant: new Types.ObjectId(String(option._id)), rate: percentage(size.rate, MAX_COMMISSION, `a percentage for ${option.label}`) };
      });
      if (new Set(sizes.map((size) => String(size.variant))).size !== sizes.length) throw new HttpError(400, 'Choose the sizes again');
      key = rateKey.product(product._id); where = label = product.name; fixed = { product: product._id, vendorId: product.vendorId }; sellers = [product.vendorId!];
      about = product; parts = options.map((option) => option._id);
    } else throw new HttpError(404, 'Choose what the percentage is for');
    const now = new Date();
    const [existing, rows, settings] = await Promise.all([CommissionRate.findById(key), rateRows([about]), financeSettings()]);
    const same = (rule: RateRule) => rule.rate === rate && rule.sizes.length === sizes.length && sizes.every((size) => rule.sizes.some((entry) => String(entry.variant) === String(size.variant) && entry.rate === size.rate));
    const current: RateRule = existing ? ruleAt(existing, now) : { rate: null, sizes: [] };
    const planned = existing?.next && existing.next.from > now ? existing.next : null;
    if (planned ? same({ rate: planned.rate ?? null, sizes: planned.sizes }) : same(current)) return void res.json({ message: 'Nothing changed' });
    const starts = raises(rows, { _id: key, scope: scope as 'normal', category: fixed.category ?? null, product: fixed.product ?? null }, { rate, sizes }, about, parts, now) ? increaseDay(settings, now) : null;
    const by = req.admin.email;
    await keep(existing ?? new CommissionRate({ _id: key, scope, ...fixed, updatedBy: by }), starts ? { ...current, next: { rate, sizes, from: starts } } : { rate, sizes, next: undefined }, by, { rate, sizes, ...(starts && { from: starts }) });
    await recordOperation(req.admin, 'commission-rate-saved', { kind: 'finance', id: key.slice(0, 60), label }, `${rate === null ? 'not set' : `${rate}%`}${sizes.length ? `, ${sizes.length} sizes` : ''}${starts ? `, from ${starts.toISOString().slice(0, 10)}` : ''}`);
    announceRate(settings, where, { rate, sizes }, starts, !!planned, sellers);
    res.json({ message: `${label}: percentage ${rate === null && !sizes.length ? 'removed' : 'saved'}${starts ? `. It starts on ${day(starts)}, because sellers get ${COMMISSION_NOTICE_DAYS} days' notice` : ''}` });
  },

  /** GET: every seller with something owed, being sent or set up, the most ready money first. */
  sellers: async (_req: Request, res: Response) => {
    const [balances, open, details, settings] = await Promise.all([
      sellerBalances(), SellerPayout.find({ open: true }).select('vendorId amount').lean(), SellerPayoutDetails.find().select('_id').lean(), shownSettings(),
    ]);
    const sending = new Map(open.map((payout) => [String(payout.vendorId), payout.amount])), ready = new Set(details.map((entry) => String(entry._id)));
    const vendors = await Vendor.find({ _id: { $in: [...new Set([...balances.keys(), ...sending.keys(), ...ready])], $ne: GREENFARM_VENDOR_ID } }).select('name slug status').lean();
    res.json({
      sellers: vendors.map(({ _id, name, slug, status }) => ({ _id, name, slug, status, balance: balances.get(String(_id)) ?? emptyBalance(), sending: sending.get(String(_id)) ?? 0, hasDetails: ready.has(String(_id)) }))
        // The money that has to go first comes first.
        .sort((a, b) => (a.balance.payBy?.getTime() ?? Infinity) - (b.balance.payBy?.getTime() ?? Infinity) || b.balance.available - a.balance.available || a.name.localeCompare(b.name)),
      payoutsOpen: settings.payoutsOpen, holdDays: settings.holdDays, paymentDays: PAYMENT_DAYS,
    });
  },
  /** GET: one seller's money: the balance, what the next payment covers, orders still waiting, where it goes, and past payments. */
  seller: async (req: Request, res: Response) => {
    const seller = await sellerOf(req);
    const full = operatorCan(req.admin, 'finance:write');
    const [balance, next, unpaid, details, payouts, settings] = await Promise.all([
      sellerBalance(seller._id), nextPayout(seller._id), unpaidOrders(seller._id, { limit: 200 }), SellerPayoutDetails.findById(seller._id).lean(),
      SellerPayout.find({ vendorId: seller._id }).sort({ createdAt: -1, _id: -1 }).limit(PAGE).lean(), financeSettings(),
    ]);
    res.json({
      seller, balance, payoutsOpen: settings.payoutsOpen, holdDays: settings.holdDays,
      next: { orders: next.orders, corrections: next.corrections.map((entry) => ({ _id: entry._id, kind: entry.kind, amount: entry.amount, note: entry.note, createdAt: madeAt(entry), by: entry.by })), amount: next.amount, more: next.more },
      later: unpaid.filter((order) => order.state !== 'ready'),
      details: details && { method: details.method, provider: details.provider, number: full ? details.number : maskedNumber(details.number), name: details.name, branch: details.branch,
        changedAt: details.changedAt, changedRecently: details.changedAt.getTime() > Date.now() - 7 * DAY },
      payouts: payouts.map((payout) => shownPayout(payout as never, full)),
    });
  },
  /** POST: starts a payment for exactly what was on screen. Body: { expected, detailsAt }. The money is sent by hand next. */
  pay: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const { expected, detailsAt } = req.body;
    if (typeof expected !== 'number' || typeof detailsAt !== 'string') throw new HttpError(400, 'Reload the page and try again');
    const seller = await sellerOf(req);
    await refuseOwnBusiness(req.admin.email, seller._id);
    const payout = await transaction(async (session) => {
      const payout = await startPayout(seller._id, expected, detailsAt, req.admin.email, session);
      await recordOperation(req.admin, 'seller-payout-started', { kind: 'seller', id: String(seller._id), label: seller.name }, `${cedis(payout.amount)} for ${payout.orders.length} orders`, session);
      return payout;
    }).catch(rethrowPayoutClash);
    res.status(201).json({ message: `Send ${cedis(payout.amount)} to ${seller.name} now, then record it`, payout: shownPayout(payout.toObject() as never, true) });
  },
  /** POST /payouts/:id/paid { reference } or /payouts/:id/cancel { reason }: what happened to a payment being sent. */
  finish: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const id = validate.id(req.params.id, 'Payment');
    const paid = req.params.result === 'paid';
    if (!paid && req.params.result !== 'cancel') throw new HttpError(404, 'Choose what happened to this payment');
    const reference = paid ? validate.text(req.body, 'reference', { required: true, max: 60 }).replace(/\s+/g, '').toUpperCase() : '';
    if (paid && !/^(?=.*\d)[A-Z0-9./_-]{4,60}$/.test(reference)) throw new HttpError(400, 'Enter the transaction ID or bank reference of this payment');
    const reason = paid ? '' : validate.text(req.body, 'reason', { required: true, max: 300 });
    const { payout, changed } = await transaction(async (session) => {
      const result = paid ? await markPaid(id, reference, req.admin.email, session) : await cancelPayout(id, reason, req.admin.email, session);
      if (result.changed) await recordOperation(req.admin, paid ? 'seller-payout-paid' : 'seller-payout-cancelled', { kind: 'seller', id: String(result.payout.vendorId), label: `${cedis(result.payout.amount)}${paid ? `, ${reference}` : ''}` }, undefined, session, reason);
      return result;
    }).catch(rethrowPayoutClash);
    if (paid && changed) void tellSellers({ title: 'GreenFarm paid you', message: `We sent ${cedis(payout.amount)} to your ${payout.to.provider} account ${maskedNumber(payout.to.number)} for ${payout.orders.length} ${payout.orders.length === 1 ? 'order' : 'orders'}. Reference: ${reference}.`,
      more: ['If it has not arrived, contact GreenFarm with this reference.'] }, [payout.vendorId]);
    res.json({ message: paid ? `${cedis(payout.amount)} recorded as paid` : 'Payment cancelled. The money is ready to be paid again.', payout: shownPayout(payout.toObject() as never, true) });
  },
  /** POST: puts a mistake right. Body: { amount, reason }; below zero takes money back from the next payment. */
  correct: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const { amount } = req.body;
    if (typeof amount !== 'number' || !Number.isFinite(amount) || !amount || Math.abs(amount) > MAX_CORRECTION || roundMoney(amount) !== amount) throw new HttpError(400, 'Enter an amount in cedis, with at most two decimals');
    const note = validate.text(req.body, 'reason', { required: true, max: 300 });
    const seller = await sellerOf(req);
    await refuseOwnBusiness(req.admin.email, seller._id);
    await transaction(async (session) => {
      await SellerAdjustment.create([{ vendorId: seller._id, kind: 'correction', amount, note, by: req.admin.email }], { session });
      await recordOperation(req.admin, 'seller-correction-added', { kind: 'seller', id: String(seller._id), label: seller.name }, `${amount < 0 ? '-' : '+'}${cedis(Math.abs(amount))}`, session, note);
    });
    void tellSellers({ title: 'A correction to your earnings', message: `GreenFarm ${amount < 0 ? 'took' : 'added'} ${cedis(Math.abs(amount))} ${amount < 0 ? 'from' : 'to'} your next payment: ${note}` }, [seller._id]);
    res.status(201).json({ message: `${cedis(Math.abs(amount))} ${amount < 0 ? 'will be taken from' : 'will be added to'} ${seller.name}'s next payment` });
  },
  /** GET ?page: every payment to a seller, newest first. */
  payouts: async (req: Request, res: Response) => {
    const page = pageOf(req), full = operatorCan(req.admin, 'finance:write');
    const [rows, total] = await Promise.all([
      SellerPayout.find().sort({ createdAt: -1, _id: -1 }).skip((page - 1) * PAGE).limit(PAGE).populate<{ vendorId: { _id: Types.ObjectId; name: string } | null }>('vendorId', 'name').lean(),
      SellerPayout.estimatedDocumentCount(),
    ]);
    res.json({ payouts: rows.map((row) => ({ ...shownPayout(row as never, full), seller: row.vendorId && { _id: row.vendorId._id, name: row.vendorId.name } })), pagination: pagination(page, total) });
  },

  /** GET ?page: refunds, newest first. */
  refunds: async (req: Request, res: Response) => {
    const page = pageOf(req);
    const [refunds, total] = await Promise.all([
      Refund.find().sort({ createdAt: -1, _id: -1 }).skip((page - 1) * PAGE).limit(PAGE).lean(), Refund.estimatedDocumentCount(),
    ]);
    res.json({ refunds, pagination: pagination(page, total) });
  },
  /** GET /refunds/order/:number: the order by its short number, with what can still be given back. */
  refundable: async (req: Request, res: Response) => {
    const number = String(req.params.number).replace(/[#\s]/g, '').toUpperCase();
    if (!/^[A-Z0-9-]{4,20}$/.test(number)) throw new HttpError(400, 'Enter the order number, for example D67DAC12');
    const order = await Order.findOne({ number }).lean();
    if (!order) throw new HttpError(404, 'No order has this number');
    const past = await Refund.find({ order: order._id }).sort({ createdAt: 1 }).lean();
    res.json({
      order: { _id: order._id, number: order.number, customer: order.customer?.name ?? '', paidAt: order.paidAt, total: order.total, seller: isOwnOrder(order) ? null : order.vendorSnapshot?.name ?? 'Seller',
        tax: order.tax, deliveryFee: order.refundedDelivery ? 0 : order.deliveryFee, deliveryRefunded: !!order.refundedDelivery, refunded: order.refunded ?? 0, method: order.payment?.method ?? 'cash' },
      lines: refundable(order, past), past: past.map((refund) => ({ _id: refund._id, total: refund.total, reason: refund.reason, createdAt: madeAt(refund), by: refund.by })), problem: refundProblem(order),
    });
  },
  /** POST /refunds/sums: what a refund would come to, before anything is saved. Body: { order, items, deliveryFee, paidBy }. */
  refundSums: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const { picks, withDelivery, paidBy } = readPicks(req.body);
    const order = await Order.findById(validate.id(req.body.order, 'Order ID')).lean();
    if (!order) throw new HttpError(404, 'Order not found');
    const past = await Refund.find({ order: order._id }).select('items goods').lean();
    res.json({ sums: refundSums(order, past, picks, withDelivery, isOwnOrder(order) ? 'greenfarm' : paidBy) });
  },
  /**
   * POST: records money given back. Body: { order, items, deliveryFee, paidBy, method, reference, reason, expected }.
   * Staff pay the customer first; mobile money needs its transaction ID. The customer and the seller are told.
   */
  refund: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const { body } = req;
    const method = body.method as 'cash' | 'mobile-money';
    if (method !== 'cash' && method !== 'mobile-money') throw new HttpError(400, 'Choose how you paid the customer back');
    const reference = method === 'cash' ? '' : validate.text(body, 'reference', { max: 60 }).replace(/\s+/g, '').toUpperCase();
    if (method === 'mobile-money' && (!/^[A-Z0-9.-]{6,40}$/.test(reference) || !/\d/.test(reference))) throw new HttpError(400, 'Enter the transaction ID from the mobile money message');
    if (typeof body.expected !== 'number') throw new HttpError(400, 'Reload the page and try again');
    const reason = validate.text(body, 'reason', { required: true, max: 300 });
    const input = { ...readPicks(body), method, reference, reason, expected: body.expected };
    const id = validate.id(body.order, 'Order ID');
    const { refund, order, fromSeller } = await transaction(async (session) => {
      const done = await refundOrder(id, input, req.admin.email, session);
      const amount = cedis(done.refund.total), way = method === 'cash' ? 'in cash' : 'by mobile money';
      await auditPlatformOrder(done.order, req.admin, 'platform-order-refunded', session, amount, reason);
      await createNotification({ audience: 'individual', recipient: String(done.order.user), recipientAccount: 'customer', type: 'payment', title: 'You got a refund',
        message: `GreenFarm gave you ${amount} back ${way} for order #${done.order.number}. Reason: ${reason}`, link: `/my-orders/${done.order._id}` }, session);
      queueOrderEmail(done.order, 'Refunded', session, { refund: `${amount} ${way}`, note: reason });
      return done;
    }).catch(rethrowRefundReference);
    if (fromSeller) void tellSellers({ title: 'A customer got a refund', message: `${cedis(fromSeller)} will be taken from your next payment, because goods in order #${order.number} were refunded: ${reason}` }, [order.vendorId!]);
    res.status(201).json({ message: `Refund of ${cedis(refund.total)} recorded for #${order.number}`, refund });
  },
};
