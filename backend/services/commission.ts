/**
 * GreenFarm's percentage from a seller's price. Module: finance.
 * Used by checkout.ts (what a new order carries), financeController.ts and sellerEarningsController.ts (showing rates).
 *
 * Which percentage counts for a line, the first one that is set: the size bought, its product, the product's main
 * category, the normal one, else 0. A percentage of 0 is set: GreenFarm takes nothing there.
 * It is taken out of the price the customer actually paid for the goods, never added to it, and never taken from
 * delivery or tax. GreenFarm's own products have none. Before the start date every order carries 0.
 *
 * An increase counts only from the day sellers were told about (ruleAt, raises, noticeDay). Anything else counts at once.
 * It is worked out once, here on the server, when the order is placed and saved on each line. Later changes to a
 * percentage never reach a placed order.
 */
import type { ClientSession, Types } from 'mongoose';
import CommissionRate, { rateKey, type CommissionRateFields } from '../models/CommissionRate.js';
import Product from '../models/Product.js';
import { COMMISSION_NOTICE_DAYS } from '../config/sellerAgreements.js';
import { GREENFARM_VENDOR_ID, vendorData } from '../config/vendorOwnership.js';

const pesewas = (value: number) => Math.round(value * 100);

/** GreenFarm's part of `amount` at `rate` percent, to the nearest pesewa (half rounds up). Whole numbers throughout. */
export const commissionOf = (amount: number, rate: number) => Math.round(pesewas(amount) * Math.round(rate * 100) / 10_000) / 100;

export type RateSource = 'size' | 'product' | 'category' | 'normal' | 'none';
export interface RateSheet {
  /** The normal percentage; null when none is set. */
  normal: number | null;
  categories: Map<string, number>;
  products: Map<string, { rate: number | null; sizes: Map<string, number> }>;
}

export interface RateRule { rate: number | null; sizes: { variant: unknown; rate: number }[] }
type SavedRule = { rate?: number | null; sizes: { variant: unknown; rate: number }[] };
export type RateRow = Pick<CommissionRateFields, '_id' | 'scope' | 'category' | 'product'> & SavedRule & { next?: (SavedRule & { from: Date }) | null };

/** What a saved percentage says at a moment: the planned one once its day has come, else the one before it. */
export function ruleAt(row: SavedRule & { next?: (SavedRule & { from: Date }) | null }, at: Date): RateRule {
  const { rate, sizes } = row.next && row.next.from <= at ? row.next : row;
  return { rate: rate ?? null, sizes };
}

/** Every percentage that can matter for these products, in one read by _id. */
export const rateRows = (products: { _id: unknown; category: string }[], session: ClientSession | null = null): Promise<RateRow[]> =>
  CommissionRate.find({ _id: { $in: [rateKey.normal, ...new Set(products.flatMap((product) => [rateKey.category(product.category), rateKey.product(product._id)]))] } })
    .select('scope category product rate sizes next').session(session).lean();

export function sheetAt(rows: RateRow[], at: Date): RateSheet {
  const sheet: RateSheet = { normal: null, categories: new Map(), products: new Map() };
  for (const row of rows) {
    const { rate, sizes } = ruleAt(row, at);
    if (row.scope === 'normal') sheet.normal = rate;
    else if (row.scope === 'category') { if (rate !== null) sheet.categories.set(row.category!, rate); }
    else sheet.products.set(String(row.product), { rate, sizes: new Map(sizes.map((size) => [String(size.variant), size.rate])) });
  }
  return sheet;
}
export const rateSheet = async (products: { _id: unknown; category: string }[], session: ClientSession | null = null) => sheetAt(await rateRows(products, session), new Date());

const DAY = 86_400_000;
/** The first midnight (Ghana time is UTC) that gives sellers the whole notice they were promised. */
export const noticeDay = (now = new Date()) => new Date(Math.ceil((now.getTime() + COMMISSION_NOTICE_DAYS * DAY) / DAY) * DAY);
/** The days on which a planned increase among these starts, soonest first. */
export const plannedDays = (rows: RateRow[], now: Date) =>
  [...new Set(rows.flatMap((row) => (row.next && row.next.from > now ? [row.next.from.getTime()] : [])))].sort((a, b) => a - b).map((time) => new Date(time));

/**
 * Whether saving `change` for `target` would make any of its `sizes` cost the seller more than now, today or once an
 * increase planned elsewhere starts. Taking away a product's 5% is an increase when its category says 10%.
 * `rows` are the saved percentages that matter for the target, its own one included.
 */
export function raises(rows: RateRow[], target: Pick<RateRow, '_id' | 'scope' | 'category' | 'product'>, change: RateRule, product: { _id: unknown; category: string }, sizes: unknown[], now = new Date()) {
  const own = rows.find((row) => row._id === target._id), others = rows.filter((row) => row !== own);
  const before: RateRow = { ...target, ...(own ? ruleAt(own, now) : { rate: null, sizes: [] }) }, after: RateRow = { ...target, ...change };
  return [now, ...plannedDays(others, now)].some((at) => {
    const was = sheetAt([...others, before], at), will = sheetAt([...others, after], at);
    return sizes.some((size) => rateFor(will, product, size).rate > rateFor(was, product, size).rate);
  });
}

/** The percentage for one size of one product, and where it comes from. */
export function rateFor(sheet: RateSheet, product: { _id: unknown; category: string }, variant: unknown): { rate: number; from: RateSource } {
  const own = sheet.products.get(String(product._id));
  const size = own?.sizes.get(String(variant));
  if (size !== undefined) return { rate: size, from: 'size' };
  if (own?.rate != null) return { rate: own.rate, from: 'product' };
  const category = sheet.categories.get(product.category);
  if (category !== undefined) return { rate: category, from: 'category' };
  return sheet.normal == null ? { rate: 0, from: 'none' } : { rate: sheet.normal, from: 'normal' };
}

/**
 * What each line of a new order carries: its percentage and GreenFarm's part of it. `on` is false before the start date.
 * Reads: Product (the category) and CommissionRate, for an independent seller only.
 */
export async function chargeCommission<T extends { product: Types.ObjectId; variant: Types.ObjectId; price: number; quantity: number }>(
  vendorId: Types.ObjectId, items: T[], on: boolean, session: ClientSession) {
  if (!on || vendorId.equals(GREENFARM_VENDOR_ID)) return { items: items.map((item) => ({ ...item, commissionRate: 0, commission: 0 })), commission: 0 };
  const products = await Product.find(vendorData(vendorId).where({ _id: { $in: items.map((item) => item.product) } }, true)).select('category').session(session).lean();
  const byId = new Map(products.map((product) => [String(product._id), product]));
  const sheet = await rateSheet(products, session);
  let total = 0;
  const charged = items.map((item) => {
    const product = byId.get(String(item.product));
    // checkout just priced this product in the same transaction, so a missing one means the read was wrong: never guess a percentage.
    if (!product) throw new Error('A product in this order could not be read to work out the commission');
    const { rate } = rateFor(sheet, product, item.variant);
    const commission = commissionOf(pesewas(item.price) * item.quantity / 100, rate);
    total += pesewas(commission);
    return { ...item, commissionRate: rate, commission };
  });
  return { items: charged, commission: total / 100 };
}
