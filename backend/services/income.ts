/**
 * Every source of GreenFarm's money, kept apart, over a period (2026-12-22). Module: finance.
 * Used by controllers/financeController.ts: income (incomeOver: the totals, the chart and the period before) and
 * incomePayments (every payment behind it, searchable), and the money overview's boost figures (boostIncome).
 *
 * The sources, each counted on the day its money came in:
 * - own-goods: what customers paid for GreenFarm's own goods (orders delivered and paid, by paidAt);
 * - commission: GreenFarm's percentage of sellers' sales (the same orders);
 * - delivery: delivery fees, less the part that goes to riders (an order collected at the store used no rider);
 * - product-boosts: Product Boosts sellers paid for (models/ProductBoost.ts, by payment.paidAt);
 * - store-adverts: Official Store adverts sellers paid for (models/StoreBoost.ts, by payment.paidAt);
 * - brand-adverts: outside brands' picture adverts whose money Finance confirmed (models/BrandCampaign.ts, by
 *   payment.receivedOn). A cancelled one still counts, because its money came in; undoing the confirmation takes it out.
 * Money GreenFarm only holds (sellers' goods, riders' part, tax) is reported apart, so everything received is accounted
 * for. Refunds are counted on the day they were given, as the money overview does.
 *
 * Nothing is stored: every figure is added up from the records that already exist, so past months are included and
 * nothing can go out of step. Reads only; MongoDB does the adding up ($bucket on the paid day), and the order queries
 * use the existing paidAt index.
 */
import type { PipelineStage, Types } from 'mongoose';
import Brand from '../models/Brand.js';
import BrandCampaign from '../models/BrandCampaign.js';
import Order from '../models/Order.js';
import ProductBoost from '../models/ProductBoost.js';
import Refund from '../models/Refund.js';
import StoreBoost from '../models/StoreBoost.js';
import Vendor from '../models/Vendor.js';
import { roundMoney } from '../config/pricing.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';

export const INCOME_SOURCES = ['own-goods', 'commission', 'delivery', 'product-boosts', 'store-adverts', 'brand-adverts'] as const;
export type IncomeSource = typeof INCOME_SOURCES[number];
export const INCOME_DAYS = [7, 30, 90, 365] as const;
export const INCOME_UNITS = ['day', 'week', 'month'] as const;
export type IncomeUnit = typeof INCOME_UNITS[number];
/** A year of days is more columns than a chart can show. */
export const MOST_DAY_COLUMNS = 90;

const DAY = 86_400_000;
const dayStart = (date: Date) => Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
/** In an aggregation: whether the order is a seller's (not GreenFarm's own goods). */
const isSellers = { $not: [{ $in: [{ $ifNull: ['$vendorId', GREENFARM_VENDOR_ID] }, [GREENFARM_VENDOR_ID]] }] };
const sumIf = (condition: unknown, value: unknown) => ({ $sum: { $cond: [condition, value, 0] } });
const countIf = (condition: unknown) => sumIf(condition, 1);
/** The rider's part of an order's delivery fee; an order collected at the store had no rider. */
const riderPart = { $cond: [{ $ne: ['$fulfilment', 'pickup'] }, { $ifNull: ['$riderShare', 0] }, 0] };

/**
 * Where a chart's columns start between two UTC midnights: days for up to a month, weeks (from Monday) for up to three
 * months, then months, unless `asked` for one of them. The first column starts on the period's first day, so the columns add up to the totals.
 */
export function splitPeriod(since: number, until: number, asked?: IncomeUnit) {
  const days = Math.round((until - since) / DAY);
  const unit: IncomeUnit = asked ?? (days <= 31 ? 'day' : days <= 92 ? 'week' : 'month');
  const starts = [since];
  for (;;) {
    const last = new Date(starts[starts.length - 1]!);
    const next = unit === 'day' ? last.getTime() + DAY
      : unit === 'week' ? dayStart(last) + (7 - ((last.getUTCDay() + 6) % 7)) * DAY
      : Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, 1);
    if (next >= until) break;
    starts.push(next);
  }
  return { since: new Date(since), until: new Date(until), unit, boundaries: [...starts, until].map((time) => new Date(time)) } as const;
}

/** The last `days` days, today included. */
export function incomePeriod(days: number, now = new Date(), unit?: IncomeUnit) {
  const until = dayStart(now) + DAY;
  return splitPeriod(until - days * DAY, until, unit);
}

type Period = ReturnType<typeof incomePeriod>;
type Sums = Record<'orders' | 'customers' | 'unsettled' | 'own' | 'ownCount' | 'sellers' | 'commission' | 'commissionCount' | 'delivery' | 'riders' | 'deliveryCount' | 'tax', number>;
/** earnings: the part of the amount that sellers paid from money GreenFarm already held for them. */
type BoostSums = { amount: number; count: number; earnings?: number };

/** Paid Product Boosts and Official Store adverts since a day (and before another), for the money overview too. */
export async function boostIncome(since: Date, until?: Date) {
  const paid = { 'payment.paidAt': { $gte: since, ...(until && { $lt: until }) } };
  const sum = [{ $match: paid }, { $group: { _id: null, amount: { $sum: '$package.price' }, count: { $sum: 1 } } }];
  const [[products], [stores]] = await Promise.all([ProductBoost.aggregate<BoostSums>(sum), StoreBoost.aggregate<BoostSums>(sum)]);
  return { products: { amount: roundMoney(products?.amount ?? 0), count: products?.count ?? 0 }, stores: { amount: roundMoney(stores?.amount ?? 0), count: stores?.count ?? 0 } };
}

/** Brand adverts whose money arrived since a day, for the money overview. */
export async function brandIncome(since: Date) {
  const [sum] = await BrandCampaign.aggregate<BoostSums>([{ $match: { 'payment.receivedOn': { $gte: since } } }, { $group: { _id: null, amount: { $sum: '$payment.amount' }, count: { $sum: 1 } } }]);
  return { amount: roundMoney(sum?.amount ?? 0), count: sum?.count ?? 0 };
}

/** How an order's money stands: in hand, still with the rider, or mobile money the office hasn't found on its statement. */
const settlementOf = { $switch: { branches: [
  { case: { $and: [{ $eq: ['$payment.method', 'cash'] }, { $eq: [{ $ifNull: ['$payment.handIn', null] }, null] }] }, then: 'with-rider' },
  { case: { $and: [{ $eq: ['$payment.method', 'mobile-money'] }, { $eq: ['$payment.check.state', 'problem'] }] }, then: 'not-found' },
  { case: { $and: [{ $eq: ['$payment.method', 'mobile-money'] }, { $ne: ['$payment.check.state', 'confirmed'] }] }, then: 'to-check' },
], default: 'settled' } };
export type Settlement = 'settled' | 'with-rider' | 'to-check' | 'not-found';

/** Every source's money between the boundaries, column by column, and who the money received belongs to. */
async function sumPeriod({ since, until, boundaries }: Pick<Period, 'since' | 'until' | 'boundaries'>) {
  const boostBuckets = (field: string, amount = '$package.price') => [
    { $match: { [field]: { $gte: since, $lt: until } } },
    { $bucket: { groupBy: `$${field}`, boundaries, output: { amount: { $sum: amount }, count: { $sum: 1 }, earnings: sumIf({ $eq: ['$payment.method', 'earnings'] }, amount) } } },
  ];
  const [orderRows, productRows, storeRows, brandRows, refundRows] = await Promise.all([
    Order.aggregate<Sums & { _id: Date }>([
      { $match: { status: 'Delivered', isPaid: true, paidAt: { $gte: since, $lt: until } } },
      { $bucket: { groupBy: '$paidAt', boundaries, output: {
        orders: { $sum: 1 }, customers: { $sum: { $ifNull: ['$total', 0] } }, unsettled: sumIf({ $ne: [settlementOf, 'settled'] }, { $ifNull: ['$total', 0] }),
        own: sumIf({ $not: [isSellers] }, { $ifNull: ['$subtotal', 0] }), ownCount: countIf({ $not: [isSellers] }),
        sellers: sumIf(isSellers, { $ifNull: ['$subtotal', 0] }),
        commission: { $sum: { $ifNull: ['$commission', 0] } }, commissionCount: countIf({ $gt: [{ $ifNull: ['$commission', 0] }, 0] }),
        delivery: { $sum: { $ifNull: ['$deliveryFee', 0] } }, riders: { $sum: riderPart }, deliveryCount: countIf({ $gt: [{ $ifNull: ['$deliveryFee', 0] }, 0] }),
        tax: { $sum: { $ifNull: ['$tax', 0] } },
      } } },
    ]),
    ProductBoost.aggregate<BoostSums & { _id: Date }>(boostBuckets('payment.paidAt')),
    StoreBoost.aggregate<BoostSums & { _id: Date }>(boostBuckets('payment.paidAt')),
    BrandCampaign.aggregate<BoostSums & { _id: Date }>(boostBuckets('payment.receivedOn', '$payment.amount')),
    Refund.aggregate<{ _id: Date; count: number; total: number; greenfarm: number; tax: number }>([
      { $match: { createdAt: { $gte: since, $lt: until } } },
      // GreenFarm's part, as the money overview counts it: goods it paid for, its percentage given back, delivery fees.
      { $bucket: { groupBy: '$createdAt', boundaries, output: { count: { $sum: 1 }, total: { $sum: '$total' }, tax: { $sum: '$tax' },
        greenfarm: { $sum: { $add: [{ $cond: [{ $eq: ['$paidBy', 'greenfarm'] }, '$goods', 0] }, '$commission', '$deliveryFee'] } } } } },
    ]),
  ]);

  const byStart = <T extends { _id: Date }>(rows: T[]) => new Map(rows.map((row) => [row._id.getTime(), row]));
  const orders = byStart(orderRows), products = byStart(productRows), stores = byStart(storeRows), brands = byStart(brandRows), givenBacks = byStart(refundRows);
  const buckets = boundaries.slice(0, -1).map((start, index) => {
    const at = start.getTime(), row = orders.get(at), product = products.get(at), store = stores.get(at), brand = brands.get(at);
    const values: Record<IncomeSource, number> = {
      'own-goods': roundMoney(row?.own ?? 0), commission: roundMoney(row?.commission ?? 0), delivery: roundMoney((row?.delivery ?? 0) - (row?.riders ?? 0)),
      'product-boosts': roundMoney(product?.amount ?? 0), 'store-adverts': roundMoney(store?.amount ?? 0), 'brand-adverts': roundMoney(brand?.amount ?? 0),
    };
    const fromEarnings = (product?.earnings ?? 0) + (store?.earnings ?? 0);
    return {
      start, end: boundaries[index + 1]!, values, refunds: roundMoney(givenBacks.get(at)?.greenfarm ?? 0),
      received: roundMoney((row?.customers ?? 0) + (product?.amount ?? 0) + (store?.amount ?? 0) - fromEarnings + (brand?.amount ?? 0)),
      sellers: roundMoney((row?.sellers ?? 0) - (row?.commission ?? 0) - fromEarnings), tax: roundMoney(row?.tax ?? 0),
    };
  });

  const total = (key: keyof Sums) => roundMoney(orderRows.reduce((sum, row) => sum + (row[key] ?? 0), 0));
  const refunded = (key: 'count' | 'total' | 'greenfarm' | 'tax') => roundMoney(refundRows.reduce((sum, row) => sum + row[key], 0));
  const boostTotal = (rows: (BoostSums & { _id: Date })[]) => ({ amount: roundMoney(rows.reduce((sum, row) => sum + row.amount, 0)), count: rows.reduce((sum, row) => sum + row.count, 0) });
  const productBoosts = boostTotal(productRows), storeAdverts = boostTotal(storeRows), brandAdverts = boostTotal(brandRows);
  const sources = [
    { key: 'own-goods', amount: total('own'), count: total('ownCount') },
    { key: 'commission', amount: total('commission'), count: total('commissionCount') },
    { key: 'delivery', amount: roundMoney(total('delivery') - total('riders')), count: total('deliveryCount') },
    { key: 'product-boosts', ...productBoosts },
    { key: 'store-adverts', ...storeAdverts },
    { key: 'brand-adverts', ...brandAdverts },
  ] satisfies { key: IncomeSource; amount: number; count: number }[];
  const gross = roundMoney(sources.reduce((sum, source) => sum + source.amount, 0));
  // A boost paid from earnings is no new money: customers paid it before, and it moves from the seller's part to GreenFarm's.
  const fromEarnings = roundMoney([...productRows, ...storeRows].reduce((sum, row) => sum + (row.earnings ?? 0), 0));
  const boosts = roundMoney(productBoosts.amount + storeAdverts.amount - fromEarnings);
  const received = roundMoney(total('customers') + boosts + brandAdverts.amount);

  return {
    sources, buckets,
    income: { gross, refunds: refunded('greenfarm'), net: roundMoney(gross - refunded('greenfarm')) },
    // Everything received, and who it belongs to. The four parts always add up to the total. settled: what is in
    // GreenFarm's hands; the rest is cash riders still hold and mobile money not confirmed yet.
    received: {
      customers: total('customers'), orders: total('orders'), boosts, fromEarnings, brands: brandAdverts.amount, total: received, settled: roundMoney(received - total('unsettled')),
      greenfarm: gross, sellers: roundMoney(total('sellers') - total('commission') - fromEarnings), riders: total('riders'), tax: total('tax'),
    },
    refunds: { count: refunded('count'), total: refunded('total'), greenfarm: refunded('greenfarm'), tax: refunded('tax') },
  };
}

/**
 * GreenFarm's money over the last `days` days, with the same figures for as many days before, to compare with.
 * unit: how wide the chart's columns are; left out, it follows from the length of the period.
 */
export async function incomeOver(days: number, unit?: IncomeUnit, now = new Date()) {
  const period = incomePeriod(days, now, unit);
  const before = new Date(period.since.getTime() - days * DAY);
  const [current, earlier] = await Promise.all([sumPeriod(period), sumPeriod({ since: before, until: period.since, boundaries: [before, period.since] })]);
  return {
    days, since: period.since, until: period.until, unit: period.unit, ...current,
    previous: { income: earlier.income.net, received: earlier.received.total, sellers: earlier.received.sellers, tax: earlier.received.tax },
  };
}

/** What the list of payments can be narrowed to. refunded: some or all was given back; waiting: not in GreenFarm's hands yet. */
export const PAYMENT_FILTERS = ['paid', 'refunded', 'settled', 'waiting'] as const;
export type PaymentFilter = typeof PAYMENT_FILTERS[number];
const FILTERS: Record<PaymentFilter, object> = {
  paid: { status: 'paid' }, refunded: { status: { $ne: 'paid' } }, settled: { settlement: 'settled' }, waiting: { settlement: { $ne: 'settled' } },
};
export interface PaymentQuery { days: number; source: IncomeSource | undefined; filter: PaymentFilter | undefined; q: string; page: number; limit: number }

/** One line of the list as MongoDB puts it together; `describe` turns it into words. */
interface PaymentRow {
  _id: Types.ObjectId; source: IncomeSource; at: Date; reference: string; from: string; name?: string; amount: number;
  status: 'paid' | 'part-refunded' | 'refunded'; settlement: Settlement; refunded: number; method?: string;
  number?: string; items?: number; goods?: number; fee?: number; rider?: number; package?: { name: string; days: number }; paymentNumber?: string; days?: number; ended?: string;
}
/** The short code people see: an order's number, or the last eight characters of a boost's or advert's ID. */
const shortCode = { $toUpper: { $substrCP: [{ $toString: '$_id' }, 16, 8] } };
const settledRow = { status: { $literal: 'paid' }, settlement: { $literal: 'settled' }, refunded: { $literal: 0 } };

/** An order brings up to two payments: the goods (GreenFarm's own, or its percentage of a seller's) and the delivery fee. */
function orderPayments(since: Date, until: Date): PipelineStage[] {
  const goodsBack = { $subtract: [{ $ifNull: ['$refunded', 0] }, { $cond: ['$refundedDelivery', '$deliveryFee', 0] }] };
  const goods = {
    source: { $cond: [isSellers, 'commission', 'own-goods'] }, amount: { $cond: [isSellers, { $ifNull: ['$commission', 0] }, '$subtotal'] }, counts: { $cond: [isSellers, { $ifNull: ['$commission', 0] }, '$subtotal'] },
    refunded: goodsBack, status: { $switch: { branches: [
      { case: { $lt: [goodsBack, 0.005] }, then: 'paid' }, { case: { $gte: [goodsBack, { $subtract: ['$total', { $add: ['$deliveryFee', 0.005] }] }] }, then: 'refunded' },
    ], default: 'part-refunded' } },
  };
  const delivery = {
    source: 'delivery', amount: { $subtract: ['$deliveryFee', riderPart] }, counts: '$deliveryFee',
    refunded: { $cond: ['$refundedDelivery', '$deliveryFee', 0] }, status: { $cond: ['$refundedDelivery', 'refunded', 'paid'] },
  };
  return [
    { $match: { status: 'Delivered', isPaid: true, paidAt: { $gte: since, $lt: until } } },
    { $project: {
      part: [goods, delivery], at: '$paidAt', number: 1, reference: { $ifNull: ['$number', shortCode] }, settlement: settlementOf, method: '$payment.method',
      from: { $cond: [isSellers, { $ifNull: ['$vendorSnapshot.name', 'A seller'] }, 'GreenFarm'] }, items: { $sum: '$items.quantity' }, goods: '$subtotal', fee: '$deliveryFee', rider: riderPart,
    } },
    { $unwind: '$part' },
    { $match: { 'part.counts': { $gt: 0 } } },
    { $set: { source: '$part.source', amount: { $round: ['$part.amount', 2] }, refunded: { $round: ['$part.refunded', 2] }, status: '$part.status' } },
    { $unset: 'part' },
  ];
}
const boostPayments = (source: 'product-boosts' | 'store-adverts', since: Date, until: Date): PipelineStage.UnionWith['$unionWith'] => ({
  coll: (source === 'product-boosts' ? ProductBoost : StoreBoost).collection.name,
  pipeline: [
    { $match: { 'payment.paidAt': { $gte: since, $lt: until } } },
    { $lookup: { from: Vendor.collection.name, localField: 'vendorId', foreignField: '_id', as: 'seller', pipeline: [{ $project: { name: 1 } }] } },
    { $project: {
      ...settledRow, source: { $literal: source }, at: '$payment.paidAt', reference: shortCode, from: { $ifNull: [{ $first: '$seller.name' }, 'A seller'] }, name: '$productName',
      amount: '$package.price', method: '$payment.method', package: { name: 1, days: 1 }, ended: '$status',
    } },
  ],
});
const brandPayments = (since: Date, until: Date): PipelineStage.UnionWith['$unionWith'] => ({
  coll: BrandCampaign.collection.name,
  pipeline: [
    { $match: { 'payment.receivedOn': { $gte: since, $lt: until } } },
    { $lookup: { from: Brand.collection.name, localField: 'brand', foreignField: '_id', as: 'owner', pipeline: [{ $project: { name: 1 } }] } },
    { $project: {
      ...settledRow, source: { $literal: 'brand-adverts' }, at: '$payment.receivedOn', reference: shortCode, from: { $ifNull: [{ $first: '$owner.name' }, 'A brand'] }, name: 1,
      amount: '$payment.amount', method: '$payment.method', paymentNumber: '$payment.reference', days: { $round: [{ $divide: [{ $subtract: ['$endsAt', '$startsAt'] }, DAY] }, 0] }, ended: '$status',
    } },
  ],
});

/** What was typed in the search box: part of an order number, a seller, brand, product or advert, or an exact amount. */
function searching(q: string) {
  const text = q.replace(/^#/, '').trim(), pattern = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const amount = /^(?:GH[₵S¢C]\s*)?(\d[\d,]*(?:\.\d{1,2})?)$/i.exec(text)?.[1];
  return { $or: [{ reference: pattern }, { from: pattern }, { name: pattern }, ...(amount ? [{ amount: Number(amount.replace(/,/g, '')) }] : [])] };
}

const PAID_BY: Record<string, string> = { cash: 'Cash', 'mobile-money': 'Mobile money', momo: 'Mobile money', earnings: "The seller's earnings", bank: 'Bank transfer', cheque: 'Cheque', paystack: 'Paystack' };
const cedis = (value: number) => `GH₵${value.toFixed(2)}`;
const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;
/** One sentence that says what the money is for. */
function describe(row: PaymentRow) {
  switch (row.source) {
    case 'own-goods': return `${counted(row.items!, 'item')} from GreenFarm's own store`;
    case 'commission': return `GreenFarm's percentage of ${row.from}'s sale of ${cedis(row.goods!)}`;
    case 'delivery': return row.rider ? `Delivery fee ${cedis(row.fee!)}, less ${cedis(row.rider)} for the rider` : 'Delivery fee';
    case 'product-boosts': return `${row.name}: ${row.package!.name}, ${counted(row.package!.days, 'day')}${row.ended === 'stopped' ? '. Taken down by GreenFarm later' : ''}`;
    case 'store-adverts': return `${row.from}'s store: ${row.package!.name}, ${counted(row.package!.days, 'day')}${row.ended === 'stopped' ? '. Taken down by GreenFarm later' : ''}`;
    case 'brand-adverts': return `${row.name}: ${counted(row.days!, 'day')}, payment number ${row.paymentNumber}${row.ended === 'cancelled' ? '. Cancelled later' : ''}`;
  }
}

/**
 * Every payment behind GreenFarm's income, newest first, one page at a time, all sources in one list. MongoDB joins,
 * narrows and sorts them, so the pages and the total are right whatever is searched for.
 */
export async function incomePayments({ days, source, filter, q, page, limit }: PaymentQuery, now = new Date()) {
  const { since, until } = incomePeriod(days, now);
  const [found] = await Order.aggregate<{ rows: PaymentRow[]; count: { total: number }[] }>([
    ...orderPayments(since, until),
    { $unionWith: boostPayments('product-boosts', since, until) },
    { $unionWith: boostPayments('store-adverts', since, until) },
    { $unionWith: brandPayments(since, until) },
    { $match: { ...(source && { source }), ...(filter && FILTERS[filter]), ...(q && searching(q)) } },
    { $sort: { at: -1, _id: -1, source: 1 } },
    { $facet: { rows: [{ $skip: (page - 1) * limit }, { $limit: limit }], count: [{ $count: 'total' }] } },
  ]);
  const total = found!.count[0]?.total ?? 0;
  return {
    payments: found!.rows.map((row) => ({
      _id: `${row.source}:${row._id}`, source: row.source, at: row.at, reference: row.reference, order: row.number ?? null, from: row.from, detail: describe(row),
      amount: roundMoney(row.amount), paidBy: PAID_BY[row.method ?? ''] ?? null, status: row.status, refunded: row.refunded, settlement: row.settlement,
    })),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}
