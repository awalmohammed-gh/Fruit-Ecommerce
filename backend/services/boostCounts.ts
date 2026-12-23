/**
 * How often paid boosts were seen and opened, as daily totals (2026-12-23). Module: promotions (BOOSTS_V2.md, step 5
 * part B). Called by controllers/boostController.ts. Model: BoostCount.
 *
 * - The store says which sponsored products and stores were seen (half of the card on the screen for a second) or
 *   opened, at most once for each time a page is opened, several in one request (frontend/src/utils/boostCounts.ts).
 *   It names the product or the store; which boost that is, is found here.
 * - It counts only while that boost runs. Pages stay open and are kept for a while, so a few minutes after the end
 *   still count, on the boost's last day.
 * - Only in the places the boost was bought for (config/boostPlaces.ts).
 * - Boosts that started before counting existed have no `counted` mark: they are left out, so a seller never reads
 *   half a boost's numbers as all of them.
 * - Known robots and link previews are left out. Anyone can send these requests, so the totals are a good guide, not
 *   proof: no price may ever depend on them (boosts are paid by the day).
 */
import mongoose, { type Types } from 'mongoose';
import { BOOST_PLACES, KIND_PLACES, placesOf, type BoostPlace } from '../config/boostPlaces.js';
import BoostCount from '../models/BoostCount.js';
import ProductBoost from '../models/ProductBoost.js';
import StoreBoost from '../models/StoreBoost.js';
import Vendor from '../models/Vendor.js';
import { HttpError } from '../middleware/errors.js';
import { bodyObject } from '../middleware/validate.js';

/** At most this many in one request; a page shows far fewer. */
export const MAX_ITEMS = 40;
const LATE_MS = 5 * 60_000;
const ROBOT = /bot\b|crawl|spider|slurp|facebookexternalhit|preview|headless|lighthouse/i;
const startOfDay = (date: Date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

interface Item { kind: 'product' | 'store'; subject: string; place: BoostPlace; what: 'views' | 'clicks' }
function readItem(raw: unknown): Item {
  const entry = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const what = entry.what === 'seen' ? 'views' : entry.what === 'opened' ? 'clicks' : null;
  const place = BOOST_PLACES.find((name) => name === entry.place);
  if (what && place) {
    if (typeof entry.product === 'string' && mongoose.isObjectIdOrHexString(entry.product) && KIND_PLACES.product.includes(place)) return { kind: 'product', subject: entry.product.toLowerCase(), place, what };
    if (typeof entry.store === 'string' && /^[a-z0-9-]{1,120}$/.test(entry.store) && KIND_PLACES.store.includes(place)) return { kind: 'store', subject: entry.store, place, what };
  }
  throw new HttpError(400, 'Nothing to count');
}

/**
 * Adds one for each different thing in the request; what shouldn't count is quietly left out.
 * @param body { items: [{ place, what: "seen" | "opened", product: ID } or { ..., store: slug }] }
 * @throws 400 when any item makes no sense.
 */
export async function countBoosts(body: unknown, userAgent = '', now = new Date()) {
  bodyObject(body);
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > MAX_ITEMS) throw new HttpError(400, 'Nothing to count');
  // The same thing twice in one request is one.
  const items = [...new Map(body.items.map(readItem).map((item) => [JSON.stringify(item), item])).values()];
  if (!userAgent || ROBOT.test(userAgent)) return;

  const running = { status: { $in: ['active' as const, 'ended' as const] }, counted: true, startsAt: { $lte: now }, endsAt: { $gt: new Date(now.getTime() - LATE_MS) } };
  const subjects = (kind: Item['kind']) => [...new Set(items.filter((item) => item.kind === kind).map((item) => item.subject))];
  const products = subjects('product'), slugs = subjects('store');
  const vendors = slugs.length ? await Vendor.find({ slug: { $in: slugs } }).select('slug').lean() : [];
  // Oldest first, so when one has just ended and another started, the newer one gets it.
  const [productBoosts, storeBoosts] = await Promise.all([
    products.length ? ProductBoost.find({ ...running, product: { $in: products } }).select('product endsAt package.places').sort({ startsAt: 1 }).lean() : [],
    vendors.length ? StoreBoost.find({ ...running, vendorId: { $in: vendors.map(({ _id }) => _id) } }).select('vendorId endsAt package.places').sort({ startsAt: 1 }).lean() : [],
  ]);
  const slugOf = new Map(vendors.map(({ _id, slug }) => [String(_id), slug]));
  const boosts = new Map<string, { _id: Types.ObjectId; endsAt?: Date | null; package: { places?: string[] | null } }>([
    ...productBoosts.map((boost) => [`product:${String(boost.product)}`, boost] as const),
    ...storeBoosts.map((boost) => [`store:${slugOf.get(String(boost.vendorId))}`, boost] as const),
  ]);

  const adds = items.flatMap(({ kind, subject, place, what }) => {
    const boost = boosts.get(`${kind}:${subject}`);
    if (!boost?.endsAt || !placesOf(kind, boost.package.places).includes(place)) return [];
    const day = startOfDay(new Date(Math.min(now.getTime(), boost.endsAt.getTime() - 1)));
    return [{ updateOne: { filter: { boost: boost._id, day, place }, update: { $inc: { [what]: 1 }, $setOnInsert: { kind } }, upsert: true } }];
  });
  if (!adds.length) return;
  // Two first views at the same moment: the second finds the total the first one just made. Only the refused ones run again.
  await BoostCount.bulkWrite(adds, { ordered: false }).catch((error: { code?: number; writeErrors?: { index: number; code?: number }[] }) => {
    const refused = [error.writeErrors ?? []].flat();
    if (error.code !== 11000 || !refused.length || refused.some(({ code }) => code !== 11000)) throw error;
    return BoostCount.bulkWrite(refused.map(({ index }) => adds[index]!), { ordered: false });
  });
}

export interface Totals { views: number; clicks: number }
/** One boost so far: everything, and each place where it was seen, in the order of BOOST_PLACES. */
export interface BoostResults extends Totals { places: (Totals & { place: BoostPlace })[] }
/** The results of each of these boosts, by its ID. A boost nobody has seen isn't in it. */
export async function resultsFor(ids: Types.ObjectId[]) {
  const rows = ids.length ? await BoostCount.aggregate<Totals & { _id: { boost: Types.ObjectId; place: BoostPlace } }>([
    { $match: { boost: { $in: ids } } },
    { $group: { _id: { boost: '$boost', place: '$place' }, views: { $sum: '$views' }, clicks: { $sum: '$clicks' } } },
  ]) : [];
  const results = new Map<string, BoostResults>();
  for (const place of BOOST_PLACES) for (const { _id, views, clicks } of rows.filter((row) => row._id.place === place)) {
    const all = results.get(String(_id.boost)) ?? { views: 0, clicks: 0, places: [] };
    results.set(String(_id.boost), { views: all.views + views, clicks: all.clicks + clicks, places: [...all.places, { place, views, clicks }] });
  }
  return results;
}
