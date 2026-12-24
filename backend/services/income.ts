/**
 * Every source of GreenFarm's money, kept apart, over a period (2026-12-22). Module: finance.
 * Used by controllers/financeController.ts: income (the totals and the chart) and incomeEntries (the payments behind one
 * source), and the money overview's boost figures (boostIncome).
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
import BrandCampaign from '../models/BrandCampaign.js';
import '../models/Brand.js';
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
export const ENTRIES_PAGE = 20;

const DAY = 86_400_000;
const dayStart = (date: Date) => Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
const ownStore = { $in: [GREENFARM_VENDOR_ID, null] };
const sellers = { $nin: [GREENFARM_VENDOR_ID, null] };
/** In an aggregation: whether the order is a seller's (not GreenFarm's own goods). */
const isSellers = { $not: [{ $in: [{ $ifNull: ['$vendorId', GREENFARM_VENDOR_ID] }, [GREENFARM_VENDOR_ID]] }] };
const sumIf = (condition: unknown, value: unknown) => ({ $sum: { $cond: [condition, value, 0] } });
const countIf = (condition: unknown) => sumIf(condition, 1);
/** The rider's part of an order's delivery fee; an order collected at the store had no rider. */
const riderPart = { $cond: [{ $ne: ['$fulfilment', 'pickup'] }, { $ifNull: ['$riderShare', 0] }, 0] };

/**
 * Where a chart's columns start between two UTC midnights: days for up to a month, weeks (from Monday) for up to three
 * months, then months. The first column starts on the period's first day, so the columns add up to the totals.
 */
export function splitPeriod(since: number, until: number) {
  const days = Math.round((until - since) / DAY);
  const unit = days <= 31 ? 'day' : days <= 92 ? 'week' : 'month';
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
export function incomePeriod(days: number, now = new Date()) {
  const until = dayStart(now) + DAY;
  return splitPeriod(until - days * DAY, until);
}

type Period = ReturnType<typeof incomePeriod>;
type Sums = Record<'orders' | 'customers' | 'own' | 'ownCount' | 'sellers' | 'commission' | 'commissionCount' | 'delivery' | 'riders' | 'deliveryCount' | 'tax', number>;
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

/** Every source's money over the period, column by column, and who the money received belongs to. */
export async function incomeOver(days: number, now = new Date()) {
  const period = incomePeriod(days, now);
  const { since, until, boundaries } = period;
  const boostBuckets = (field: string, amount = '$package.price') => [
    { $match: { [field]: { $gte: since, $lt: until } } },
    { $bucket: { groupBy: `$${field}`, boundaries, output: { amount: { $sum: amount }, count: { $sum: 1 }, earnings: sumIf({ $eq: ['$payment.method', 'earnings'] }, amount) } } },
  ];
  const [orderRows, productRows, storeRows, brandRows, [refunds]] = await Promise.all([
    Order.aggregate<Sums & { _id: Date }>([
      { $match: { status: 'Delivered', isPaid: true, paidAt: { $gte: since, $lt: until } } },
      { $bucket: { groupBy: '$paidAt', boundaries, output: {
        orders: { $sum: 1 }, customers: { $sum: { $ifNull: ['$total', 0] } },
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
    Refund.aggregate<{ count: number; total: number; greenfarm: number; tax: number }>([
      { $match: { createdAt: { $gte: since, $lt: until } } },
      // GreenFarm's part, as the money overview counts it: goods it paid for, its percentage given back, delivery fees.
      { $group: { _id: null, count: { $sum: 1 }, total: { $sum: '$total' }, tax: { $sum: '$tax' },
        greenfarm: { $sum: { $add: [{ $cond: [{ $eq: ['$paidBy', 'greenfarm'] }, '$goods', 0] }, '$commission', '$deliveryFee'] } } } },
    ]),
  ]);

  const byStart = <T extends { _id: Date }>(rows: T[]) => new Map(rows.map((row) => [row._id.getTime(), row]));
  const orders = byStart(orderRows), products = byStart(productRows), stores = byStart(storeRows), brands = byStart(brandRows);
  const buckets = boundaries.slice(0, -1).map((start, index) => {
    const row = orders.get(start.getTime());
    const values: Record<IncomeSource, number> = {
      'own-goods': roundMoney(row?.own ?? 0), commission: roundMoney(row?.commission ?? 0), delivery: roundMoney((row?.delivery ?? 0) - (row?.riders ?? 0)),
      'product-boosts': roundMoney(products.get(start.getTime())?.amount ?? 0), 'store-adverts': roundMoney(stores.get(start.getTime())?.amount ?? 0),
      'brand-adverts': roundMoney(brands.get(start.getTime())?.amount ?? 0),
    };
    return { start, end: boundaries[index + 1]!, values };
  });

  const total = (key: keyof Sums) => roundMoney(orderRows.reduce((sum, row) => sum + (row[key] ?? 0), 0));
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
  const givenBack = roundMoney(refunds?.greenfarm ?? 0);
  // A boost paid from earnings is no new money: customers paid it before, and it moves from the seller's part to GreenFarm's.
  const fromEarnings = roundMoney([...productRows, ...storeRows].reduce((sum, row) => sum + (row.earnings ?? 0), 0));
  const boosts = roundMoney(productBoosts.amount + storeAdverts.amount - fromEarnings);

  return {
    days, since, until, unit: period.unit, sources, buckets,
    income: { gross, refunds: givenBack, net: roundMoney(gross - givenBack) },
    // Everything received, and who it belongs to. The four parts always add up to the total.
    received: {
      customers: total('customers'), orders: total('orders'), boosts, fromEarnings, brands: brandAdverts.amount, total: roundMoney(total('customers') + boosts + brandAdverts.amount),
      greenfarm: gross, sellers: roundMoney(total('sellers') - total('commission') - fromEarnings), riders: total('riders'), tax: total('tax'),
    },
    refunds: { count: refunds?.count ?? 0, total: roundMoney(refunds?.total ?? 0), greenfarm: givenBack, tax: roundMoney(refunds?.tax ?? 0) },
  };
}

const BRAND_WAY = { bank: 'bank transfer', 'mobile-money': 'mobile money', cheque: 'cheque', cash: 'cash', paystack: 'Paystack' } as const;
const paidWay = (method?: string | null) => (method === 'mobile-money' || method === 'momo' ? 'mobile money' : method === 'earnings' ? "the seller's earnings" : method === 'cash' ? 'cash' : null);

/**
 * The payments behind one source, newest first, one page at a time. Each says where the money came from: the order and
 * seller, or the boost, its product and its seller.
 */
export async function incomeEntries(source: IncomeSource, days: number, page: number, now = new Date()) {
  const { since, until } = incomePeriod(days, now);
  const skip = (page - 1) * ENTRIES_PAGE;
  if (source === 'product-boosts' || source === 'store-adverts') {
    const filter = { 'payment.paidAt': { $gte: since, $lt: until } };
    const model = source === 'product-boosts' ? ProductBoost : StoreBoost;
    const [rows, total] = await Promise.all([
      (model as typeof ProductBoost).find(filter).sort({ 'payment.paidAt': -1, _id: -1 }).skip(skip).limit(ENTRIES_PAGE)
        .select('vendorId productName package payment.method payment.paidAt status').lean(),
      (model as typeof ProductBoost).countDocuments(filter),
    ]);
    const vendors = await Vendor.find({ _id: { $in: [...new Set(rows.map((row) => String(row.vendorId)))] } }).select('name').lean();
    const names = new Map(vendors.map((vendor) => [String(vendor._id), vendor.name]));
    const entries = rows.map((row) => {
      const seller = names.get(String(row.vendorId)) ?? 'A seller';
      const way = paidWay(row.payment?.method);
      return {
        _id: String(row._id), at: row.payment!.paidAt!, amount: roundMoney(row.package.price),
        title: source === 'product-boosts' ? row.productName : `${seller}'s store`,
        from: seller,
        detail: `${row.package.name}, ${row.package.days} ${row.package.days === 1 ? 'day' : 'days'}${way ? (way === 'mobile money' ? ', paid by mobile money' : `, paid from ${way}`) : ''}${row.status === 'stopped' ? '. Taken down by GreenFarm later' : ''}`,
        order: null,
      };
    });
    return { entries, total, page, pages: Math.max(1, Math.ceil(total / ENTRIES_PAGE)) };
  }

  if (source === 'brand-adverts') {
    const paid = { 'payment.receivedOn': { $gte: since, $lt: until } };
    const [rows, total] = await Promise.all([
      BrandCampaign.find(paid).sort({ 'payment.receivedOn': -1, _id: -1 }).skip(skip).limit(ENTRIES_PAGE)
        .select('brand name payment startsAt endsAt status').populate<{ brand: { name: string } | null }>('brand', 'name').lean(),
      BrandCampaign.countDocuments(paid),
    ]);
    const entries = rows.map((row) => {
      const days = Math.round((row.endsAt.getTime() - row.startsAt.getTime()) / DAY), payment = row.payment!;
      return {
        _id: String(row._id), at: payment.receivedOn, amount: roundMoney(payment.amount), title: row.name, from: row.brand?.name ?? 'A brand',
        detail: `${days} ${days === 1 ? 'day' : 'days'}, paid by ${BRAND_WAY[payment.method]}, number ${payment.reference}${row.status === 'cancelled' ? '. Cancelled later' : ''}`, order: null,
      };
    });
    return { entries, total, page, pages: Math.max(1, Math.ceil(total / ENTRIES_PAGE)) };
  }

  const filter = {
    status: 'Delivered' as const, isPaid: true, paidAt: { $gte: since, $lt: until },
    ...(source === 'own-goods' ? { vendorId: ownStore, subtotal: { $gt: 0 } } : source === 'commission' ? { vendorId: sellers, commission: { $gt: 0 } } : { deliveryFee: { $gt: 0 } }),
  };
  const [rows, total] = await Promise.all([
    Order.find(filter).sort({ paidAt: -1, _id: -1 }).skip(skip).limit(ENTRIES_PAGE)
      .select('number paidAt subtotal commission deliveryFee riderShare fulfilment vendorId vendorSnapshot.name payment.method items.quantity').lean(),
    Order.countDocuments(filter),
  ]);
  const entries = rows.map((order) => {
    const seller = order.vendorId && String(order.vendorId) !== String(GREENFARM_VENDOR_ID) ? order.vendorSnapshot?.name ?? 'A seller' : 'GreenFarm';
    const way = paidWay(order.payment?.method);
    const rider = order.fulfilment === 'pickup' ? 0 : roundMoney(order.riderShare ?? 0);
    const items = order.items.reduce((sum, item) => sum + item.quantity, 0);
    const amount = source === 'own-goods' ? order.subtotal : source === 'commission' ? order.commission ?? 0 : roundMoney(order.deliveryFee - rider);
    const detail = source === 'own-goods' ? `${items} ${items === 1 ? 'item' : 'items'} from GreenFarm's own store`
      : source === 'commission' ? `GreenFarm's percentage of ${seller}'s sale of GH₵${order.subtotal.toFixed(2)}`
      : rider ? `Delivery fee GH₵${order.deliveryFee.toFixed(2)}, less GH₵${rider.toFixed(2)} for the rider` : `Delivery fee GH₵${order.deliveryFee.toFixed(2)}`;
    return {
      _id: String(order._id), at: order.paidAt!, amount: roundMoney(amount), title: `Order #${order.number ?? String(order._id).slice(-8).toUpperCase()}`,
      from: seller, detail: way ? `${detail}. Customer paid by ${way}` : detail, order: order.number ?? null,
    };
  });
  return { entries, total, page, pages: Math.max(1, Math.ceil(total / ENTRIES_PAGE)) };
}
