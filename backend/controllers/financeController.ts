/**
 * GreenFarm's money for platform staff (/api/admin/finance). Module: finance.
 * - overview: what came in over a period, kept apart (goods, GreenFarm's percentage, delivery, boosts, tax), and what is owed now.
 * - income, incomePayments: every source of GreenFarm's money over a period, with its chart, and every payment behind it
 *   (services/income.ts).
 * - settings, saveSettings: tax, the rider's part of the delivery fee, the percentage's start date, opening payments.
 * - rates, products, saveRate: the percentages (normal, per category, per product and size).
 * - sellers, seller, pay, finish, correct, payouts: what each seller is owed, and paying them.
 * - checkPayout, confirmPayout: a payment Paystack is sending (services/paystackTransfers.ts).
 * - refuseWithdrawal: saying no to a seller's withdrawal request, with a reason (services/withdrawals.ts).
 * - refunds, refundable, refundSums, refund: money given back to customers.
 * Routes: routes/adminRoutes.ts. finance:read to look, finance:write to pay and refund; only the Super Admin changes
 * settings and percentages. Rules: services/finance.ts, commission.ts, sellerEarnings.ts, refunds.ts.
 * Every change goes to the platform operations log (or the seller's log) with who made it. Money is sent
 * by staff, who record the reference, or by Paystack when the Super Admin allows it and staff choose it.
 */
import mongoose, { Types } from 'mongoose';
import type { Request, Response } from 'express';
import Category from '../models/Category.js';
import CommissionRate, { rateKey } from '../models/CommissionRate.js';
import { HISTORY_KEPT } from '../models/DeliveryRate.js';
import FinanceSettings, { MAX_COMMISSION, MAX_HOLD_DAYS, MAX_TAX, isPercent, type FinanceValues } from '../models/FinanceSettings.js';
import Order from '../models/Order.js';
import { recordOperation } from '../models/PlatformOperation.js';
import Product from '../models/Product.js';
import { optionsOf } from '../models/productOptions.js';
import Refund, { REFUND_BEARERS } from '../models/Refund.js';
import { MAX_CORRECTION } from '../models/SellerAdjustment.js';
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
import { commissionOf, noticeDay, pesewas, placeSays, placesFor, plannedDays, raises, rateFor, rateRows, ruleAt, sheetAt, type RateRow, type RateRule, type RateSheet } from '../services/commission.js';
import { isEmpty, rangesText, rateTarget, readRule, sameRule, shortRule } from '../services/commissionRules.js';
import { agreementProgress } from '../services/vendorAgreements.js';
import { commissionOn, financeSettings } from '../services/finance.js';
import { boostIncome, brandIncome, INCOME_DAYS, INCOME_SOURCES, INCOME_UNITS, incomeOver, incomePayments, MOST_DAY_COLUMNS, PAYMENT_FILTERS } from '../services/income.js';
import { createNotification, notifyAdmin } from '../services/notifications.js';
import { queueOrderEmail } from '../services/orderEmails.js';
import { transaction } from '../services/orders.js';
import { operatorCan } from '../services/platformOverview.js';
import { approveSellerCharge, declineSellerCharge, isOwnOrder, refundOrder, refundProblem, refundSums, refundable, rethrowRefundReference, type RefundBearer, type RefundPick } from '../services/refunds.js';
import { paystackOn, paystackTestKey, PaystackUnavailable } from '../services/paystack.js';
import { checkTransfer, confirmTransfer, sendTransfer, whyNotPaystack } from '../services/paystackTransfers.js';
import { cashHeld, shortagesLeft } from '../services/riderPayments.js';
import { addCorrection, approvePayout, cancelPayout, emptyBalance, markPaid, nextPayout, owedToSellers, rethrowPayoutClash, sellerBalance, sellerBalances, startPayout, unpaidOrders } from '../services/sellerEarnings.js';
import { tellPaid, tellSellers } from '../services/sellerNotices.js';
import { endRequest } from '../services/withdrawals.js';

const DAY = 86_400_000;
const PAGE = 20;
const independent = { $nin: [GREENFARM_VENDOR_ID, null] };
/** The products the commission page is about: independent sellers', and not archived. */
const sellersProducts = { vendorId: independent, publicationStatus: { $ne: 'archived' as const } };
const cedis = (value: number) => `GH₵${value.toFixed(2)}`;
/** The most payments sent at once (the Revenue page's export asks for several pages of these). */
const MOST_PAYMENTS = 500;
/** ?days for the income pages, 30 when left out. @throws 400 for a period that isn't offered. */
function incomeDays(req: Request) {
  const days = req.query.days === undefined ? 30 : Number(req.query.days);
  if (!(INCOME_DAYS as readonly number[]).includes(days)) throw new HttpError(400, 'Choose 7, 30, 90 or 365 days');
  return days;
}
/** An optional choice from a list; undefined when left out or empty. @throws 400 for anything else. */
function oneOf<T extends string>(value: unknown, choices: readonly T[], message: string): T | undefined {
  if (value === undefined || value === '') return undefined;
  if (!choices.includes(value as T)) throw new HttpError(400, message);
  return value as T;
}
/** ?page, 1 when it isn't a number. Capped, as MongoDB refuses to skip an endless number of rows; past the end is an empty page. */
const pageOf = (req: Request) => Math.min(100_000, Math.max(1, Number.parseInt(String(req.query.page ?? ''), 10) || 1));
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

const changedMeanwhile = () => new HttpError(409, 'Someone else changed this just now. Reload the page and try again.');
/** Saves values on a settings document with a history entry; someone else's save in between is refused, never lost. */
async function keep<T extends object>(document: { set: (values: object) => unknown; history: { push: (entry: never) => unknown; length: number; splice: (start: number, count: number) => unknown }; save: () => Promise<unknown> }, values: T, by: string, entry: object = values) {
  document.set({ ...values, updatedBy: by });
  document.history.push({ ...entry, by, at: new Date() } as never);
  if (document.history.length > HISTORY_KEPT) document.history.splice(0, document.history.length - HISTORY_KEPT);
  await document.save().catch((error: unknown) => {
    if (error instanceof mongoose.Error.VersionError || (error as { code?: number }).code === 11000) throw changedMeanwhile();
    throw error;
  });
}

async function shownSettings() {
  const [current, saved] = await Promise.all([financeSettings(), FinanceSettings.findById('finance').lean()]);
  return {
    ...current, version: saved?.__v ?? null, commissionOn: commissionOn(current), noticeDays: COMMISSION_NOTICE_DAYS, earliestStart: noticeDay().toISOString().slice(0, 10),
    paystack: { ready: paystackOn(), test: paystackTestKey() },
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
  via: payout.via ?? 'hand', needsCode: !!payout.needsCode, startedBy: payout.startedBy, createdAt: payout.createdAt, finishedBy: payout.finishedBy ?? null, finishedAt: payout.finishedAt ?? null,
  waitsForApproval: !!payout.waitsForApproval, approvedBy: payout.approvedBy ?? null, approvedAt: payout.approvedAt ?? null,
});
/** Only the Super Admin starts a payout or charges a seller alone; staff need a second person (security audit GF-05). */
const needsSecondPerson = (req: Request) => req.admin.platformRole !== 'super-admin';

/** A payment Paystack is sending, for staff who may handle it. */
async function paystackPayout(req: Request) {
  const payout = await SellerPayout.findOne({ _id: validate.id(req.params.id, 'Payment'), via: 'paystack' });
  if (!payout) throw new HttpError(404, 'Payment not found');
  await refuseOwnBusiness(req.admin.email, payout.vendorId);
  return payout;
}
/** What staff are told about a payment Paystack is sending. */
function paystackSays(payout: SellerPayoutDocument) {
  if (payout.status === 'paid') return `Paystack sent ${cedis(payout.amount)}. The seller was told.`;
  if (payout.status === 'cancelled') return `The money was not sent, so it can be paid again. ${payout.cancelReason}`;
  return payout.needsCode ? "Paystack sent a code to your business's phone. Type it in to send the money." : "Paystack is still sending the money. Don't send it yourself.";
}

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
const plannedOf = (row: Pick<RateRow, 'next'> | undefined) =>
  (row?.next && row.next.from > new Date() ? { rate: row.next.rate ?? null, bands: row.next.bands ?? [], sizes: row.next.sizes, from: row.next.from } : null);
/** Who changed a percentage and when, and the version a save must name (saveRate). */
const changesOf = (row: { __v?: number; updatedBy: string; updatedAt?: Date; history: unknown[] } | undefined) =>
  ({ version: row?.__v ?? null, updatedBy: row?.updatedBy ?? null, updatedAt: row?.updatedAt ?? null, history: [...(row?.history ?? [])].reverse() });

/**
 * Sellers' products whose own rule, or whose sizes' own rules, count now or are planned. A rule outlives its product and
 * its sizes, so only products the page lists, and sizes they still have, are counted.
 */
async function productRules() {
  const now = new Date();
  // Whether a place has ranges is enough here, not their prices.
  const rows = await CommissionRate.find({ scope: 'product' }).select('product rate bands.rate sizes.variant next.from next.rate next.bands.rate next.sizes.variant').lean();
  const listed = await Product.find({ _id: { $in: rows.map((row) => row.product!) }, ...sellersProducts }).select('variants._id').lean();
  // A product without saved sizes is its own size (models/productOptions.ts).
  const sizesOf = new Map(listed.map(({ _id, variants }) => [String(_id), new Set(variants?.length ? variants.map((size) => String(size._id)) : [String(_id)])]));
  const products: Types.ObjectId[] = [], sizes: Types.ObjectId[] = [];
  let sizeCount = 0;
  for (const row of rows) {
    const has = sizesOf.get(String(row.product));
    if (!has) continue;
    const rules = [ruleAt(row, now), ...(row.next ? [row.next] : [])];
    const own = new Set(rules.flatMap((rule) => rule.sizes.map((size) => String(size.variant))).filter((size) => has.has(size)));
    if (rules.some((rule) => rule.rate != null || rule.bands?.length)) products.push(row.product!);
    if (own.size) sizes.push(row.product!);
    sizeCount += own.size;
  }
  return { products, sizes, sizeCount };
}

async function shownRates() {
  const [categories, rows, settings, own] = await Promise.all([
    Category.find().select('name slug isActive').sort({ name: 1 }).lean(),
    CommissionRate.find({ scope: { $ne: 'product' } }).lean(),
    shownSettings(), productRules(),
  ]);
  const byKey = new Map(rows.map((row) => [row._id, row]));
  const shown = (key: string) => {
    const row = byKey.get(key), rule = row && ruleAt(row, new Date());
    return { rate: rule?.rate ?? null, bands: rule?.bands ?? [], next: plannedOf(row), ...changesOf(row) };
  };
  return {
    normal: shown(rateKey.normal), max: MAX_COMMISSION, own: { products: own.products.length, sizes: own.sizeCount },
    categories: categories.map(({ name, slug, isActive }) => ({ name, slug, isActive, ...shown(rateKey.category(slug)) })),
    startsAt: settings.commissionStartsAt, on: settings.commissionOn, raisesFrom: increaseDay(settings),
  };
}

/**
 * Tells the sellers a changed percentage matters to, once a start date has been announced. `starts` is the day of an
 * increase that waits; `stopped` says an increase they were told about won't happen.
 */
function announceRate(settings: FinanceValues, where: string, { rate, bands, sizes }: RateRule, starts: Date | null, stopped: boolean, vendorIds?: Types.ObjectId[]) {
  if (!settings.commissionStartsAt || vendorIds?.length === 0) return;
  const when = starts ? `From ${day(starts)} ` : '', changes = `${when}GreenFarm ${starts ? 'changes' : 'changed'} its percentage`;
  const what = sizes.length ? `${changes} for sizes of ${where}. Open the product to see what you will receive.`
    : bands?.length ? `${changes} on ${where}. ${rangesText(bands, rate)}`
    : rate === null ? `${when}${where} no longer has its own percentage, so the more general one counts.`
    : `${when}GreenFarm keeps ${rate}% of your price on ${where}.`;
  if (starts) return void tellSellers({ title: "GreenFarm's percentage will change", message: what,
    more: ['Orders placed before that day are not affected.', 'You decide whether to continue selling. If you have questions, contact GreenFarm before that day.'] }, vendorIds);
  const counts = commissionOn(settings) ? 'It counts for new orders from now on; orders already placed keep theirs.' : `It starts on ${day(settings.commissionStartsAt)}.`;
  void tellSellers({ title: "GreenFarm's percentage changed", message: `${what} ${stopped ? 'The change planned before is cancelled. ' : ''}${counts}` }, vendorIds);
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

  /**
   * GET ?days=7|30|90|365&by=day|week|month: every source of GreenFarm's money over the period, column by column for the
   * chart, the period before it, and what sellers are owed now.
   */
  income: async (req: Request, res: Response) => {
    const days = incomeDays(req), by = oneOf(req.query.by, INCOME_UNITS, 'Choose day, week or month');
    if (by === 'day' && days > MOST_DAY_COLUMNS) throw new HttpError(400, 'Choose week or month for a whole year');
    const [income, owed] = await Promise.all([incomeOver(days, by), owedToSellers()]);
    res.json({ ...income, owedToSellers: owed });
  },
  /** GET /income/payments?days=&source=&filter=&q=&page=&limit=: every payment behind the income, newest first. */
  incomePayments: async (req: Request, res: Response) => {
    const limit = req.query.limit === undefined ? 10 : Number(req.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > MOST_PAYMENTS) throw new HttpError(400, `Choose from 1 to ${MOST_PAYMENTS} rows`);
    res.json(await incomePayments({
      days: incomeDays(req), source: oneOf(req.query.source, INCOME_SOURCES, 'There is no such source of money'), filter: oneOf(req.query.filter, PAYMENT_FILTERS, 'Choose a status from the list'),
      q: String(req.query.q ?? '').trim().slice(0, 100), page: pageOf(req), limit,
    }));
  },

  settings: async (_req: Request, res: Response) => res.json({ settings: await shownSettings() }),
  /**
   * PUT (Super Admin): every finance rule at once. Body: { taxEnabled, taxRate, riderShare, commissionStartsAt:
   * "YYYY-MM-DD" | null, payoutsOpen, paystackPayouts (kept as it is when left out), holdDays, version }.
   * `version` is the one the page was given (null: never saved); another one means someone saved in between, and is refused. A new start date gives sellers COMMISSION_NOTICE_DAYS whole days, because
   * sellers were promised time to decide; they are told at once. New orders use the rest straight away.
   */
  saveSettings: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const { body } = req;
    const saved = await FinanceSettings.findById('finance');
    if (body.version !== (saved?.__v ?? null)) throw changedMeanwhile();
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
      paystackPayouts: yesNo(body.paystackPayouts ?? current.paystackPayouts, 'Choose whether Paystack may send money to sellers'),
    };
    if (values.paystackPayouts && !current.paystackPayouts && !paystackOn()) throw new HttpError(409, "Paystack isn't set up, so it can't send money yet");
    if ((Object.keys(values) as (keyof FinanceValues)[]).every((key) => key === 'commissionStartsAt' ? sameStart : current[key] === values[key]))
      return void res.json({ message: 'Nothing changed', settings: await shownSettings() });
    const by = req.admin.email;
    await keep(saved ?? new FinanceSettings({ _id: 'finance', ...values, updatedBy: by }), values, by);
    await recordOperation(req.admin, 'finance-settings-saved', { kind: 'finance', id: 'finance',
      label: `Tax ${values.taxEnabled ? `${values.taxRate}%` : 'off'}, rider ${values.riderShare}% of delivery, wait ${values.holdDays} days` },
      `percentages ${commissionStartsAt ? commissionStartsAt.toISOString().slice(0, 10) : 'off'}, pay ${values.payoutsOpen ? (values.paystackPayouts ? 'Paystack' : 'open') : 'off'}`);
    if (!sameStart) void tellSellers(commissionStartsAt ? {
      title: 'GreenFarm will keep a percentage of sales', message: `From ${day(commissionStartsAt)}, GreenFarm keeps a percentage of the price of goods you sell. See what you will receive on each product in Seller Center.`,
      more: ['Orders placed before that day are not affected, and the percentage is never taken from delivery or tax.', 'You decide whether to continue selling. If you have questions, contact GreenFarm before that day.'],
    } : { title: 'GreenFarm keeps no percentage', message: "GreenFarm's percentage is switched off. You receive the full price of goods in new orders." });
    if (values.payoutsOpen && !current.payoutsOpen) void tellSellers({
      title: 'GreenFarm now pays sellers here', message: 'You can now see what is ready for you and every payment on your Earnings page. Add where we should send your money, if you have not yet.',
    });
    res.json({ message: 'Finance settings saved', settings: await shownSettings() });
  },

  /** GET: who on GreenFarm has accepted the seller agreement as it reads now, and at most 50 of those who haven't. */
  agreements: async (_req: Request, res: Response) => {
    const progress = await agreementProgress();
    res.json({ ...progress, waiting: progress.waiting.slice(0, 50) });
  },
  /**
   * POST (Super Admin): asks sellers who haven't accepted to read it, in Seller Center and by email. Body: { seller } for
   * one business, or nothing for all of them. Each business is asked at most once a day.
   */
  remindAgreements: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const only = req.body.seller === undefined ? null : validate.id(req.body.seller, 'Seller');
    const waiting = (await agreementProgress()).waiting.filter((seller) => !only || String(seller._id) === only);
    if (!waiting.length) throw new HttpError(409, only ? 'This seller has accepted the agreement' : 'Every seller has accepted the agreement');
    const toAsk = waiting.filter((seller) => !seller.asked);
    if (!toAsk.length) throw new HttpError(409, `${only ? 'This seller was' : 'Sellers were'} already reminded today. Try again tomorrow.`);
    const asked = only ? toAsk[0]!.name : `${toAsk.length} ${toAsk.length === 1 ? 'seller' : 'sellers'}`;
    await recordOperation(req.admin, 'seller-agreement-reminder', { ...(only ? { kind: 'seller', id: only } : { kind: 'finance', id: 'agreements' }), label: asked });
    void tellSellers({
      title: 'Please read the new seller agreement', message: 'GreenFarm changed the seller agreement, including how its percentage of your prices is worked out. Read it and accept it in Seller Center.',
      more: ['Only the owner of the business can accept it.', 'You decide whether to continue selling. If you have questions, contact GreenFarm.'], page: 'agreements',
    }, toAsk.map((seller) => seller._id));
    res.json({ message: `${asked} ${only ? 'was ' : ''}asked to read the agreement` });
  },

  rates: async (_req: Request, res: Response) => res.json(await shownRates()),
  /**
   * GET ?search&own=products|sizes&page: sellers' products with the percentage each size has now and where it comes from.
   * `own` keeps only products with a rule for the whole product, or for one of its sizes.
   */
  products: async (req: Request, res: Response) => {
    const page = pageOf(req);
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : '';
    const { own: kind } = req.query, own = kind === 'products' || kind === 'sizes' ? (await productRules())[kind] : null;
    const filter = { ...sellersProducts, ...(search && { name: { $regex: escapeRegex(search), $options: 'i' } }), ...(own && { _id: { $in: own } }) };
    const [products, total] = await Promise.all([
      Product.find(filter).sort({ name: 1, _id: 1 }).skip((page - 1) * PAGE).limit(PAGE).select('name image category vendorId unit price stock variants').lean(),
      Product.countDocuments(filter),
    ]);
    const [rates, sellers, saved] = await Promise.all([
      rateRows(products), Vendor.find({ _id: { $in: products.map((product) => product.vendorId!) } }).select('name').lean(),
      CommissionRate.find({ _id: { $in: products.map((product) => rateKey.product(product._id)) } }).select('next updatedBy updatedAt history __v').lean(),
    ]);
    const sheet = sheetAt(rates, new Date());
    const names = new Map(sellers.map((seller) => [String(seller._id), seller.name])), rows = new Map(saved.map((row) => [row._id, row]));
    res.json({
      products: products.map((product) => {
        const row = rows.get(rateKey.product(product._id)), set = sheet.products.get(String(product._id));
        return {
          _id: product._id, name: product.name, image: product.image, category: product.category, seller: names.get(String(product.vendorId)) ?? '', rate: set?.rate ?? null, bands: set?.bands ?? [],
          sizes: optionsOf(product).map((option) => {
            const own = set?.sizes.get(String(option._id));
            return { _id: option._id, label: option.label, price: option.price, own: own?.rate ?? null, bands: own?.bands ?? [], now: rateFor(sheet, product, option._id, pesewas(option.price)) };
          }),
          next: plannedOf(row), ...changesOf(row),
        };
      }), pagination: pagination(page, total),
    });
  },
  /**
   * GET ?page: every kept change of every rule, newest first, with the rule before it. Reads only.
   * `before` is null for a rule's first change; `cut` says older changes aren't kept any more (HISTORY_KEPT).
   */
  rateHistory: async (req: Request, res: Response) => {
    const page = pageOf(req);
    const [found] = await CommissionRate.aggregate<{ total: { count: number }[]; entries: { key: string; scope: string; category?: string; product?: Types.ObjectId; index: number; kept: number; entry: object; before?: object }[] }>([
      { $project: { scope: 1, category: 1, product: 1, history: 1, all: '$history' } },
      { $unwind: { path: '$history', includeArrayIndex: 'index' } },
      { $facet: {
        total: [{ $count: 'count' }],
        entries: [
          { $sort: { 'history.at': -1, _id: 1, index: -1 } }, { $skip: (page - 1) * PAGE }, { $limit: PAGE },
          { $project: { _id: 0, key: '$_id', scope: 1, category: 1, product: 1, index: 1, kept: { $size: '$all' }, entry: '$history',
            before: { $cond: [{ $gt: ['$index', 0] }, { $arrayElemAt: ['$all', { $subtract: ['$index', 1] }] }, null] } } },
        ],
      } },
    ]);
    const entries = found?.entries ?? [];
    const [categories, products] = await Promise.all([
      Category.find({ slug: { $in: entries.flatMap((row) => row.category ?? []) } }).select('name slug').lean(),
      Product.find({ _id: { $in: entries.flatMap((row) => row.product ?? []) } }).select('name unit price stock variants').lean(),
    ]);
    const names = new Map(categories.map((category) => [category.slug, category.name])), goods = new Map(products.map((product) => [String(product._id), product]));
    res.json({
      changes: entries.map(({ key, scope, category, product, index, kept, entry, before }) => {
        const item = product && goods.get(String(product));
        return { key: `${key}:${index}`, scope, name: scope === 'category' ? names.get(category!) ?? category : item?.name ?? null, sizes: item ? optionsOf(item).map((option) => ({ _id: option._id, label: option.label })) : [],
          entry, before: before ?? null, cut: index === 0 && kept >= HISTORY_KEPT };
      }), pagination: pagination(page, found?.total[0]?.count ?? 0),
    });
  },
  /**
   * GET ?product&size&price&quantity: which percentage a seller's product gets, and why, with the same steps and sums
   * as checkout. `price` is for one unit in cedis, today's price when left out. Reads only.
   * `steps`: what each place says about the price; `later`: the days a change already planned gives another percentage.
   */
  testRate: async (req: Request, res: Response) => {
    const product = await Product.findOne({ _id: validate.id(req.query.product, 'Product ID'), vendorId: independent }).select('name category vendorId unit price stock variants').lean();
    if (!product) throw new HttpError(404, "Seller's product not found");
    const option = optionsOf(product).find((entry) => String(entry._id) === req.query.size);
    if (!option) throw new HttpError(404, 'Choose one of the sizes of this product');
    const price = req.query.price === undefined ? option.price : Number(req.query.price || NaN), quantity = Number(req.query.quantity ?? 1);
    if (!(price >= 0 && price <= 1_000_000) || Math.abs(price * 100 - pesewas(price)) > 1e-6) throw new HttpError(400, 'Enter a price from 0 to 1,000,000, with at most two decimals');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) throw new HttpError(400, 'Enter a quantity from 1 to 1000');
    const [rows, settings] = await Promise.all([rateRows([product]), financeSettings()]);
    const now = new Date(), total = pesewas(price) * quantity / 100;
    const answer = (sheet: RateSheet) => {
      const found = rateFor(sheet, product, option._id, pesewas(price)), commission = commissionOf(total, found.rate);
      return { ...found, commission, receive: (pesewas(total) - pesewas(commission)) / 100 };
    };
    const today = sheetAt(rows, now), first = answer(today);
    const later = plannedDays(rows, now).map((starts) => ({ starts, ...answer(sheetAt(rows, starts)) }));
    res.json({
      name: product.name, size: option.label, price, quantity, total, on: commissionOn(settings), startsAt: settings.commissionStartsAt ?? null, now: first,
      steps: placesFor(today, product, option._id).map(([from, place]) => ({ from, says: placeSays(place, pesewas(price)) })),
      later: later.filter((entry, index) => entry.rate !== (later[index - 1] ?? first).rate),
    });
  },
  /**
   * PUT (Super Admin) /rates/normal, /rates/category/:id or /rates/product/:id.
   * Body: { rate: number | null, bands?, sizes?, version, reason? } (services/commissionRules.ts readRule).
   * null takes the percentage away, so the more general one counts; 0 means GreenFarm takes nothing there.
   * `version` is the one the page was given with the percentage (null when there was none). Another one means someone
   * changed it since, and the save is refused instead of undoing their work.
   * While the percentages count, or start within days, a change that costs a seller more at any price waits for noticeDay
   * and the old one counts until then. Anything else counts at once and replaces an increase that was still waiting.
   */
  saveRate: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const { place, label, where, about, options, sellers } = await rateTarget(String(req.params.scope), req.params.id);
    const rule = readRule(req.body, options), reason = validate.text(req.body, 'reason', { max: 300 });
    const now = new Date();
    const [existing, rows, settings] = await Promise.all([CommissionRate.findById(place._id), rateRows([about]), financeSettings()]);
    if (req.body.version !== (existing?.__v ?? null)) throw changedMeanwhile();
    const saved = existing?.toObject();
    const current: RateRule = saved ? ruleAt(saved, now) : { rate: null, sizes: [] };
    const planned = saved?.next && saved.next.from > now ? ruleAt(saved.next, now) : null;
    if (sameRule(rule, planned ?? current)) return void res.json({ message: 'Nothing changed' });
    // A category or the normal percentage has no sizes of its own: any size stands for all.
    const starts = raises(rows, place, rule, about, options.length ? options.map((option) => option._id) : [''], now) ? increaseDay(settings, now) : null;
    const by = req.admin.email;
    // `bands` and `next` are named even when there are none, so earlier ones don't stay behind.
    const kept = (value: RateRule) => ({ rate: value.rate, bands: value.bands, sizes: value.sizes });
    await keep(existing ?? new CommissionRate({ ...place, updatedBy: by }), { ...kept(starts ? current : rule), next: starts ? { ...rule, from: starts } : undefined }, by,
      { ...rule, ...(starts && { from: starts }), ...(reason && { reason }) });
    await recordOperation(req.admin, 'commission-rate-saved', { kind: 'finance', id: place._id.slice(0, 60), label }, shortRule(rule, starts), undefined, reason);
    announceRate(settings, where, rule, starts, !!planned, sellers);
    res.json({ message: `${label}: percentage ${isEmpty(rule) ? 'removed' : 'saved'}${starts ? `. It starts on ${day(starts)}, because sellers get ${COMMISSION_NOTICE_DAYS} days' notice` : ''}` });
  },

  /** GET: every seller with something owed, being sent or set up, the most ready money first. */
  sellers: async (_req: Request, res: Response) => {
    const [balances, open, details, settings] = await Promise.all([
      sellerBalances(), SellerPayout.find({ open: true }).select('vendorId amount').lean(), SellerPayoutDetails.find().select('request.at').lean(), shownSettings(),
    ]);
    const sending = new Map(open.map((payout) => [String(payout.vendorId), payout.amount])), asked = new Map(details.map((entry) => [String(entry._id), entry.request?.at ?? null]));
    const vendors = await Vendor.find({ _id: { $in: [...new Set([...balances.keys(), ...sending.keys(), ...asked.keys()])], $ne: GREENFARM_VENDOR_ID } }).select('name slug status').lean();
    res.json({
      sellers: vendors.map(({ _id, name, slug, status }) => ({ _id, name, slug, status, balance: balances.get(String(_id)) ?? emptyBalance(), sending: sending.get(String(_id)) ?? 0, hasDetails: asked.has(String(_id)), askedAt: asked.get(String(_id)) ?? null }))
        // Late money comes first, then sellers who asked for theirs, then the money that has to go soonest.
        .sort((a, b) => Number(b.balance.late) - Number(a.balance.late) || Number(!!b.askedAt) - Number(!!a.askedAt) || (a.balance.payBy?.getTime() ?? Infinity) - (b.balance.payBy?.getTime() ?? Infinity) || b.balance.available - a.balance.available || a.name.localeCompare(b.name)),
      payoutsOpen: settings.payoutsOpen, holdDays: settings.holdDays, paymentDays: PAYMENT_DAYS,
    });
  },
  /** GET: one seller's money: the balance, what the next payment covers, orders still waiting, where it goes, and past payments. */
  seller: async (req: Request, res: Response) => {
    const seller = await sellerOf(req);
    const full = operatorCan(req.admin, 'finance:write');
    const [balance, next, unpaid, details, payouts, settings, whyNot] = await Promise.all([
      sellerBalance(seller._id), nextPayout(seller._id), unpaidOrders(seller._id, { limit: 200 }), SellerPayoutDetails.findById(seller._id).lean(),
      SellerPayout.find({ vendorId: seller._id }).sort({ createdAt: -1, _id: -1 }).limit(PAGE).lean(), financeSettings(), whyNotPaystack(seller._id),
    ]);
    res.json({
      seller, balance, payoutsOpen: settings.payoutsOpen, holdDays: settings.holdDays,
      next: { orders: next.orders, corrections: next.corrections.map((entry) => ({ _id: entry._id, kind: entry.kind, amount: entry.amount, note: entry.note, createdAt: madeAt(entry), by: entry.by })), amount: next.amount, more: next.more },
      later: unpaid.filter((order) => order.state !== 'ready'),
      details: details && { method: details.method, provider: details.provider, number: full ? details.number : maskedNumber(details.number), name: details.name, branch: details.branch,
        changedAt: details.changedAt, changedRecently: details.changedAt.getTime() > Date.now() - 7 * DAY },
      // Null while sending through Paystack is off. whyNot: why this seller can't be paid that way now.
      paystack: settings.paystackPayouts ? { whyNot, test: paystackTestKey() } : null,
      request: details?.request ? { amount: details.request.amount, at: details.request.at } : null,
      payouts: payouts.map((payout) => shownPayout(payout as never, full)),
    });
  },
  /**
   * POST: starts a payment for exactly what was on screen. Body: { expected, detailsAt, via }. "hand" (also when left out):
   * staff send the money next. "paystack": Paystack is asked to send it, only once the payment is safely saved.
   * Started by a staff member, it first waits for the Super Admin or another finance administrator to approve it.
   */
  pay: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const { expected, detailsAt, via = 'hand' } = req.body;
    if (typeof expected !== 'number' || typeof detailsAt !== 'string' || (via !== 'hand' && via !== 'paystack')) throw new HttpError(400, 'Reload the page and try again');
    const seller = await sellerOf(req);
    await refuseOwnBusiness(req.admin.email, seller._id);
    const payout = await transaction(async (session) => {
      const whyNot = via === 'paystack' ? await whyNotPaystack(seller._id, session) : null;
      if (whyNot) throw new HttpError(409, whyNot);
      const payout = await startPayout(seller._id, expected, detailsAt, req.admin.email, session, via, needsSecondPerson(req));
      await recordOperation(req.admin, 'seller-payout-started', { kind: 'seller', id: String(seller._id), label: seller.name }, `${cedis(payout.amount)} for ${payout.orders.length} orders${via === 'paystack' ? ', Paystack' : ''}`, session, payout.waitsForApproval ? 'Waits for approval by the Super Admin or another finance administrator' : undefined);
      if (payout.waitsForApproval) await notifyAdmin('systemAlerts', { title: 'A payment to a seller waits for approval', message: `${req.admin.email} started paying ${seller.name} ${cedis(payout.amount)}. The Super Admin or another finance administrator has to approve it before the money is sent.`, link: `/admin/finance/sellers/${seller._id}` }, session);
      return payout;
    }).catch(rethrowPayoutClash);
    if (payout.waitsForApproval) {
      return void res.status(201).json({ message: `${cedis(payout.amount)} for ${seller.name} now waits for approval by the Super Admin or another finance administrator. Don't send the money yet.`, payout: shownPayout(payout.toObject() as never, true) });
    }
    if (via === 'paystack') {
      const sent = await sendTransfer(payout);
      return void res.status(201).json({ message: paystackSays(sent), payout: shownPayout(sent.toObject() as never, true) });
    }
    res.status(201).json({ message: `Send ${cedis(payout.amount)} to ${seller.name} now, then record it`, payout: shownPayout(payout.toObject() as never, true) });
  },
  /**
   * POST /payouts/:id/approve: a second person approves a payment a staff member started. Never the one who started it,
   * and never staff who work for that business. Their email and the time are kept on the payment and in the log.
   * A Paystack payment is sent right after.
   */
  approve: async (req: Request, res: Response) => {
    const id = validate.id(req.params.id, 'Payment');
    const found = await SellerPayout.findById(id).select('vendorId').lean();
    if (!found) throw new HttpError(404, 'Payment not found');
    await refuseOwnBusiness(req.admin.email, found.vendorId);
    const { payout, changed } = await transaction(async (session) => {
      const result = await approvePayout(id, req.admin.email, session);
      if (result.changed) await recordOperation(req.admin, 'seller-payout-approved', { kind: 'seller', id: String(result.payout.vendorId), label: cedis(result.payout.amount) }, undefined, session, `Started by ${result.payout.startedBy}`);
      return result;
    });
    if (changed && payout.via === 'paystack') {
      const sent = await sendTransfer(payout);
      return void res.json({ message: `Approved. ${paystackSays(sent)}`, payout: shownPayout(sent.toObject() as never, true) });
    }
    res.json({ message: payout.via === 'paystack' ? paystackSays(payout) : `Approved. Send ${cedis(payout.amount)} now, then record it.`, payout: shownPayout(payout.toObject() as never, true) });
  },
  /** POST /payouts/:id/check: asks Paystack what happened to a payment it is sending. */
  checkPayout: async (req: Request, res: Response) => {
    const payout = await checkTransfer(await paystackPayout(req)).catch((error: unknown) => {
      throw error instanceof PaystackUnavailable ? new HttpError(502, "Paystack can't be reached right now. Try again in a minute.", {}, error.logReason) : error;
    });
    res.json({ message: paystackSays(payout), payout: shownPayout(payout.toObject() as never, true) });
  },
  /** POST /payouts/:id/code { code }: the code Paystack sent to the business's phone. */
  confirmPayout: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const { code } = req.body;
    if (typeof code !== 'string' || !/^\d{4,8}$/.test(code)) throw new HttpError(400, 'Enter the code from Paystack, digits only');
    const payout = await confirmTransfer(await paystackPayout(req), code);
    res.json({ message: paystackSays(payout), payout: shownPayout(payout.toObject() as never, true) });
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
    if (paid && changed) tellPaid(payout);
    res.json({ message: paid ? `${cedis(payout.amount)} recorded as paid` : 'Payment cancelled. The money is ready to be paid again.', payout: shownPayout(payout.toObject() as never, true) });
  },
  /** POST { reason }: says no to a seller's withdrawal request. The money stays theirs, and they are told why. */
  refuseWithdrawal: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const reason = validate.text(req.body, 'reason', { required: true, max: 300 });
    const seller = await sellerOf(req);
    await refuseOwnBusiness(req.admin.email, seller._id);
    const { amount } = await transaction(async (session) => {
      const request = await endRequest(seller._id, session, reason);
      await recordOperation(req.admin, 'seller-withdrawal-refused', { kind: 'seller', id: String(seller._id), label: seller.name }, cedis(request.amount), session, reason);
      return request;
    });
    void tellSellers({ title: 'Your withdrawal was not accepted', message: `GreenFarm did not send the ${cedis(amount)} you asked for: ${reason}`, more: ['The money is still yours. You can ask again when this is put right.'] }, [seller._id]);
    res.json({ message: `${seller.name} was told why` });
  },
  /** POST: puts a mistake right. Body: { amount, reason, corrections }; below zero takes money back from the next payment. corrections: what they came to on screen. */
  correct: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const { amount } = req.body;
    if (typeof amount !== 'number' || !Number.isFinite(amount) || !amount || Math.abs(amount) > MAX_CORRECTION || roundMoney(amount) !== amount) throw new HttpError(400, 'Enter an amount in cedis, with at most two decimals');
    const { corrections } = req.body;
    if (typeof corrections !== 'number') throw new HttpError(400, 'Reload the page and try again');
    const note = validate.text(req.body, 'reason', { required: true, max: 300 });
    const seller = await sellerOf(req);
    await refuseOwnBusiness(req.admin.email, seller._id);
    await transaction(async (session) => {
      await addCorrection(seller._id, amount, corrections, note, req.admin.email, session);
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

  /** GET ?page: refunds, newest first, and every seller charge still waiting for approval (oldest first). */
  refunds: async (req: Request, res: Response) => {
    const page = pageOf(req);
    const [refunds, total, waiting] = await Promise.all([
      Refund.find().sort({ createdAt: -1, _id: -1 }).skip((page - 1) * PAGE).limit(PAGE).lean(), Refund.estimatedDocumentCount(),
      Refund.find({ 'sellerCharge.state': 'waiting' }).sort({ createdAt: 1, _id: 1 }).limit(PAGE).lean(),
    ]);
    res.json({ refunds, waiting, pagination: pagination(page, total) });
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
   * POST: records money given back. Body: { order, items, deliveryFee, paidBy, method, reference, reason, expected, refunded }.
   * Staff pay the customer first; mobile money needs its transaction ID. The customer and the seller are told.
   */
  refund: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const { body } = req;
    const method = body.method as 'cash' | 'mobile-money';
    if (method !== 'cash' && method !== 'mobile-money') throw new HttpError(400, 'Choose how you paid the customer back');
    const reference = method === 'cash' ? '' : validate.text(body, 'reference', { max: 60 }).replace(/\s+/g, '').toUpperCase();
    if (method === 'mobile-money' && (!/^[A-Z0-9.-]{6,40}$/.test(reference) || !/\d/.test(reference))) throw new HttpError(400, 'Enter the transaction ID from the mobile money message');
    if (typeof body.expected !== 'number' || typeof body.refunded !== 'number') throw new HttpError(400, 'Reload the page and try again');
    const reason = validate.text(body, 'reason', { required: true, max: 300 });
    const input = { ...readPicks(body), method, reference, reason, expected: body.expected, refunded: body.refunded };
    const id = validate.id(body.order, 'Order ID');
    const { refund, order, fromSeller, waiting } = await transaction(async (session) => {
      const done = await refundOrder(id, input, req.admin.email, session, needsSecondPerson(req));
      const amount = cedis(done.refund.total), way = method === 'cash' ? 'in cash' : 'by mobile money';
      await auditPlatformOrder(done.order, req.admin, 'platform-order-refunded', session, amount, reason);
      await createNotification({ audience: 'individual', recipient: String(done.order.user), recipientAccount: 'customer', type: 'payment', title: 'You got a refund',
        message: `GreenFarm gave you ${amount} back ${way} for order #${done.order.number}. Reason: ${reason}`, link: `/my-orders/${done.order._id}` }, session);
      queueOrderEmail(done.order, 'Refunded', session, { refund: `${amount} ${way}`, note: reason });
      if (done.waiting) await notifyAdmin('systemAlerts', { title: 'A refund charge waits for approval', message: `${req.admin.email} refunded order #${done.order.number} and asked to take ${cedis(done.waiting)} from the seller. The Super Admin or another finance administrator has to approve it.`, link: '/admin/finance/refunds' }, session);
      return done;
    }).catch(rethrowRefundReference);
    if (fromSeller) void tellSellers({ title: 'A customer got a refund', message: `${cedis(fromSeller)} will be taken from your next payment, because goods in order #${order.number} were refunded: ${reason}` }, [order.vendorId!]);
    const more = waiting ? ` Taking ${cedis(waiting)} from the seller waits for approval by the Super Admin or another finance administrator.` : '';
    res.status(201).json({ message: `Refund of ${cedis(refund.total)} recorded for #${order.number}.${more}`, refund });
  },
  /**
   * POST /refunds/:id/charge/approve or /decline: a second person decides about charging the seller for a staff member's
   * refund. approve: taken from their next payment, and they are told. decline: GreenFarm pays it instead. Never the
   * one who recorded the refund, and never staff who work for that business; their email and the time are kept.
   */
  decideSellerCharge: async (req: Request, res: Response) => {
    const approve = req.params.decision === 'approve';
    if (!approve && req.params.decision !== 'decline') throw new HttpError(404, 'Choose approve or decline');
    const id = validate.id(req.params.id, 'Refund');
    const found = await Refund.findById(id).select('vendorId').lean();
    if (!found) throw new HttpError(404, 'Refund not found');
    await refuseOwnBusiness(req.admin.email, found.vendorId);
    const refund = await transaction(async (session) => {
      const decided = approve ? await approveSellerCharge(id, req.admin.email, session) : await declineSellerCharge(id, req.admin.email, session);
      await recordOperation(req.admin, approve ? 'seller-charge-approved' : 'seller-charge-declined', { kind: 'seller', id: String(decided.vendorId), label: `#${decided.number}, ${cedis(decided.sellerCharge!.amount)}` }, undefined, session, `Refund recorded by ${decided.by}`);
      return decided;
    });
    const amount = cedis(refund.sellerCharge!.amount);
    if (approve) void tellSellers({ title: 'A customer got a refund', message: `${amount} will be taken from your next payment, because goods in order #${refund.number} were refunded: ${refund.reason}` }, [refund.vendorId]);
    res.json({ message: approve ? `Approved. ${amount} will be taken from the seller's next payment.` : `GreenFarm pays this refund. Nothing is taken from the seller.`, refund });
  },
};
