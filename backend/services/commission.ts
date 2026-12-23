/**
 * GreenFarm's percentage from a seller's price. Module: finance.
 * Used by checkout.ts (what a new order carries), financeController.ts and sellerEarningsController.ts (showing rates).
 *
 * Which percentage counts for a line, the first place that has one for its price: the size bought, its product, the
 * product's main category, the normal one, else 0. In each place a price range that holds the price of one unit comes
 * first, then the place's one percentage; with neither, the next place is asked. Exactly one percentage counts, they are
 * never added up. A percentage of 0 is set: GreenFarm takes nothing there.
 * It is taken out of the price the customer actually paid for the goods, never added to it, and never taken from
 * delivery or tax. GreenFarm's own products have none. Before the start date every order carries 0.
 *
 * An increase counts only from the day sellers were told about (ruleAt, raises, noticeDay). Anything else counts at once.
 * It is worked out once, here on the server, when the order is placed and saved on each line. Later changes to a
 * percentage never reach a placed order.
 */
import type { ClientSession, Types } from 'mongoose';
import CommissionRate, { rateKey, type CommissionRateFields } from '../models/CommissionRate.js';
import { bandFor, type CommissionBand } from '../models/commissionBands.js';
import Product from '../models/Product.js';
import { COMMISSION_NOTICE_DAYS } from '../config/sellerAgreements.js';
import { GREENFARM_VENDOR_ID, vendorData } from '../config/vendorOwnership.js';

export const pesewas = (value: number) => Math.round(value * 100);

/** GreenFarm's part of `amount` at `rate` percent, to the nearest pesewa (half rounds up). Whole numbers throughout. */
export const commissionOf = (amount: number, rate: number) => Math.round(pesewas(amount) * Math.round(rate * 100) / 10_000) / 100;

export type RateSource = 'size' | 'product' | 'category' | 'normal' | 'none';
/** What one place says: its price ranges, and its one percentage for every other price. Null: none of its own. */
export interface Place { rate: number | null; bands: readonly CommissionBand[] }
export interface RateSheet {
  normal: Place;
  categories: Map<string, Place>;
  products: Map<string, Place & { sizes: Map<string, Place> }>;
}
const NOTHING: Place = { rate: null, bands: [] };

interface SavedPlace { rate?: number | null; bands?: CommissionBand[] | null }
type SavedRule = SavedPlace & { sizes: (SavedPlace & { variant: unknown })[] };
export type RateRule = SavedRule & { rate: number | null };
const placeOf = ({ rate, bands }: SavedPlace): Place => ({ rate: rate ?? null, bands: bands ?? [] });
export type RateRow = Pick<CommissionRateFields, '_id' | 'scope' | 'category' | 'product'> & SavedRule & { next?: (SavedRule & { from: Date }) | null };

/** What a saved percentage says at a moment: the planned one once its day has come, else the one before it. */
export function ruleAt(row: SavedRule & { next?: (SavedRule & { from: Date }) | null }, at: Date): RateRule {
  const { rate, bands, sizes } = row.next && row.next.from <= at ? row.next : row;
  return { rate: rate ?? null, ...(bands?.length && { bands }), sizes };
}

/** Every percentage that can matter for these products, in one read by _id. */
export const rateRows = (products: { _id: unknown; category: string }[], session: ClientSession | null = null): Promise<RateRow[]> =>
  CommissionRate.find({ _id: { $in: [rateKey.normal, ...new Set(products.flatMap((product) => [rateKey.category(product.category), rateKey.product(product._id)]))] } })
    .select('scope category product rate bands sizes next').session(session).lean();

export function sheetAt(rows: RateRow[], at: Date): RateSheet {
  const sheet: RateSheet = { normal: NOTHING, categories: new Map(), products: new Map() };
  for (const row of rows) {
    const rule = ruleAt(row, at);
    if (row.scope === 'normal') sheet.normal = placeOf(rule);
    else if (row.scope === 'category') sheet.categories.set(row.category!, placeOf(rule));
    else sheet.products.set(String(row.product), { ...placeOf(rule), sizes: new Map(rule.sizes.map((size) => [String(size.variant), placeOf(size)])) });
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

/** The prices where a percentage in these sheets can change: every range's edges, and 0. Between two of them it is the same. */
function edgesOf(sheets: RateSheet[]) {
  const places = sheets.flatMap((sheet) => [sheet.normal, ...sheet.categories.values(), ...[...sheet.products.values()].flatMap((product) => [product, ...product.sizes.values()])]);
  return new Set([0, ...places.flatMap((place) => place.bands.flatMap((band) => (band.below == null ? [band.from] : [band.from, band.below])))]);
}

/**
 * Whether saving `change` for `target` would make any of its `sizes` cost the seller more than now, today or once an
 * increase planned elsewhere starts. Taking away a product's 5% is an increase when its category says 10%.
 * More at any price counts, not only at today's: the seller was promised notice for the price they may choose tomorrow.
 * `rows` are the saved percentages that matter for the target, its own one included.
 */
export function raises(rows: RateRow[], target: Pick<RateRow, '_id' | 'scope' | 'category' | 'product'>, change: RateRule, product: { _id: unknown; category: string }, sizes: unknown[], now = new Date()) {
  const own = rows.find((row) => row._id === target._id), others = rows.filter((row) => row !== own);
  // Only the target's place, never its old values: a range the change leaves out is really gone.
  const place = { _id: target._id, scope: target.scope, category: target.category ?? null, product: target.product ?? null };
  const before: RateRow = { ...place, ...(own ? ruleAt(own, now) : { rate: null, sizes: [] }) }, after: RateRow = { ...place, ...change };
  return [now, ...plannedDays(others, now)].some((at) => {
    const was = sheetAt([...others, before], at), will = sheetAt([...others, after], at);
    const prices = [...edgesOf([was, will])];
    return sizes.some((size) => prices.some((price) => rateFor(will, product, size, price).rate > rateFor(was, product, size, price).rate));
  });
}

/** The places asked about one size of one product, the most exact first. A place without a saved percentage is missing. */
export function placesFor(sheet: RateSheet, product: { _id: unknown; category: string }, variant: unknown) {
  const own = sheet.products.get(String(product._id));
  const places: [Exclude<RateSource, 'none'>, Place | undefined][] = [
    ['size', own?.sizes.get(String(variant))], ['product', own], ['category', sheet.categories.get(product.category)], ['normal', sheet.normal],
  ];
  return places;
}
/** What one place says about a price in pesewas: its range that holds it, else its one percentage, else null. */
export function placeSays(place: Place | undefined, price: number): { rate: number; band?: CommissionBand } | null {
  if (!place) return null;
  const band = bandFor(place.bands, price);
  if (band) return { rate: band.rate, band };
  return place.rate === null ? null : { rate: place.rate };
}

export interface FoundRate { rate: number; from: RateSource; /** The price range that decided it; missing when the place's one percentage did. */ band?: CommissionBand }
/**
 * The one percentage for one size of one product at a price, and where it comes from. The only place that decides this:
 * checkout, the notice check and the admin's pages all ask here.
 * @param price what one unit costs the customer, in pesewas.
 */
export function rateFor(sheet: RateSheet, product: { _id: unknown; category: string }, variant: unknown, price: number): FoundRate {
  for (const [from, place] of placesFor(sheet, product, variant)) {
    const said = placeSays(place, price);
    if (said) return { from, ...said };
  }
  return { rate: 0, from: 'none' };
}

/**
 * What each line of a new order carries: its percentage, GreenFarm's part of it, and which rule decided it
 * (`commissionRule`, kept so the sum can be explained later). `on` is false before the start date: no rule is looked up.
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
    const { rate, from, band } = rateFor(sheet, product, item.variant, pesewas(item.price));
    const commission = commissionOf(pesewas(item.price) * item.quantity / 100, rate);
    total += pesewas(commission);
    const commissionRule = { from, category: product.category, ...(band && { band: { from: band.from, below: band.below ?? null } }) };
    return { ...item, commissionRate: rate, commission, commissionRule };
  });
  return { items: charged, commission: total / 100 };
}
