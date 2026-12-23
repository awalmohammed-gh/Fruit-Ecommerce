/**
 * Reading, comparing and describing a percentage the Super Admin saves. Module: finance.
 * Used by controllers/financeController.ts saveRate, which decides when it starts and saves it. Which percentage counts
 * for an order is decided in services/commission.ts, not here.
 *
 * A rule is always saved whole: ranges or sizes left out of the request are taken away, never kept without saying so.
 */
import { Types } from 'mongoose';
import Category from '../models/Category.js';
import { rateKey } from '../models/CommissionRate.js';
import { bandProblem, bandText, type CommissionBand } from '../models/commissionBands.js';
import { MAX_COMMISSION, isPercent } from '../models/FinanceSettings.js';
import Product from '../models/Product.js';
import { optionsOf, type ProductOption } from '../models/productOptions.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import * as validate from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import type { RateRow, RateRule } from './commission.js';

const independent = { $nin: [GREENFARM_VENDOR_ID, null] };

/** The place a percentage is set for. */
export interface RateTarget {
  /** What is saved with it and never changes. */
  place: Pick<RateRow, '_id' | 'scope' | 'category' | 'product'> & { vendorId?: Types.ObjectId };
  /** Its name for staff, and inside a sentence to sellers ("on Rice"). */
  label: string; where: string;
  /** What the notice check asks about: a product with its options, or anything in a category or on the whole site. */
  about: { _id: unknown; category: string }; options: ProductOption[];
  /** The sellers it matters to; undefined means all of them. */
  sellers?: Types.ObjectId[];
}

/** Finds the place in /rates/normal, /rates/category/:id or /rates/product/:id. Reads one category or one product. */
export async function rateTarget(scope: string, id: unknown): Promise<RateTarget> {
  if (scope === 'normal') return {
    place: { _id: rateKey.normal, scope, category: null, product: null }, label: 'All other products', where: 'products without another percentage', about: { _id: '', category: '' }, options: [],
  };
  if (scope === 'category') {
    const category = await Category.findOne({ slug: String(id) }).select('name slug').lean();
    if (!category) throw new HttpError(404, 'Category not found');
    const { name, slug } = category;
    const sellers = await Product.distinct('vendorId', { category: slug, vendorId: independent, publicationStatus: { $ne: 'archived' } }) as Types.ObjectId[];
    return { place: { _id: rateKey.category(slug), scope, category: slug, product: null }, label: name, where: name, about: { _id: '', category: slug }, options: [], sellers };
  }
  if (scope === 'product') {
    const product = await Product.findOne({ _id: validate.id(id, 'Product ID'), vendorId: independent }).select('name category vendorId unit price stock variants').lean();
    if (!product) throw new HttpError(404, "Seller's product not found");
    const vendorId = product.vendorId!;
    return { place: { _id: rateKey.product(product._id), scope, category: null, product: product._id, vendorId }, label: product.name, where: product.name, about: product, options: optionsOf(product), sellers: [vendorId] };
  }
  throw new HttpError(404, 'Choose what the percentage is for');
}

/** A place's or a size's percentage and price ranges from the request. `what` names a size in the messages. */
function readPlace(given: Record<string, unknown>, what = ''): { rate: number | null; bands?: CommissionBand[] } {
  const about = what && ` for ${what}`;
  const rate = given.rate;
  if (rate !== null && !isPercent(rate, MAX_COMMISSION)) throw new HttpError(400, `Enter a percentage${about} from 0 to ${MAX_COMMISSION}%, with at most two decimals`);
  const list = given.bands ?? [];
  if (!Array.isArray(list)) throw new HttpError(400, 'Enter the price ranges again');
  const bands = list.map((band: unknown) => {
    validate.bodyObject(band);
    // Checked by bandProblem below, which also refuses anything that isn't a number.
    return { from: band.from, below: band.below ?? null, rate: band.rate } as CommissionBand;
  });
  const problem = bandProblem(bands);
  if (problem) throw new HttpError(400, what ? `${what}: ${problem}` : problem);
  return { rate, ...(bands.length && { bands }) };
}

/**
 * The rule in a request body: { rate, bands?, sizes? }. Prices in ranges are whole pesewas. `sizes` is for a product
 * only: [{ variant, rate, bands? }] for the sizes with their own.
 * @throws 400 in plain words for anything unclear; 409 when a size is no longer the product's.
 */
export function readRule(body: Record<string, unknown>, options: ProductOption[]): RateRule {
  const given = body.sizes ?? [];
  if (!Array.isArray(given) || given.length > options.length) throw new HttpError(400, 'Choose the sizes again');
  const sizes = given.map((size: unknown) => {
    validate.bodyObject(size);
    const option = options.find((entry) => String(entry._id) === size.variant);
    if (!option) throw new HttpError(409, 'The sizes of this product changed. Close this and open it again.');
    const own = readPlace(size, option.label);
    if (own.rate === null && !own.bands) throw new HttpError(400, `Enter a percentage or price ranges for ${option.label}, or leave that size out`);
    return { variant: new Types.ObjectId(String(option._id)), ...own };
  });
  if (new Set(sizes.map((size) => String(size.variant))).size !== sizes.length) throw new HttpError(400, 'Choose each size once');
  return { ...readPlace(body), sizes };
}

/** One text for equal rules, whatever order their sizes are in. */
const fingerprint = ({ rate, bands, sizes }: RateRule) => {
  const place = (own: { rate?: number | null; bands?: CommissionBand[] | null }) => [own.rate ?? null, (own.bands ?? []).map((band) => [band.from, band.below ?? null, band.rate])];
  return JSON.stringify([place({ rate, bands: bands ?? null }), sizes.map((size) => [String(size.variant), place(size)]).sort(([a], [b]) => String(a).localeCompare(String(b)))]);
};
export const sameRule = (a: RateRule, b: RateRule) => fingerprint(a) === fingerprint(b);

/** Whether the rule takes the place's percentage away altogether. */
export const isEmpty = ({ rate, bands, sizes }: RateRule) => rate === null && !bands?.length && !sizes.length;

const count = (number: number, noun: string) => `${number} ${noun}${number === 1 ? '' : 's'}`;
/** For the audit log, at most 40 characters: "5%, 3 ranges, 2 sizes, from 2027-01-08". */
export const shortRule = ({ rate, bands, sizes }: RateRule, starts: Date | null) =>
  [rate === null ? 'not set' : `${rate}%`, ...(bands?.length ? [count(bands.length, 'range')] : []), ...(sizes.length ? [count(sizes.length, 'size')] : []), ...(starts ? [`from ${starts.toISOString().slice(0, 10)}`] : [])].join(', ');

/** What sellers read about a place with price ranges: every range, then what counts for other prices. */
export const rangesText = (bands: readonly CommissionBand[], rate: number | null) =>
  `The percentage depends on the price of one unit: ${bands.map((band) => `${bandText(band)}: ${band.rate}%`).join('; ')}. ${rate === null ? 'For other prices the more general percentage counts.' : `Other prices: ${rate}%.`}`;
