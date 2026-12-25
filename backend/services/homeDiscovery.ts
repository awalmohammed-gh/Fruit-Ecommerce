/**
 * The home page's discovery rows that the plain product list can't answer (2026-12-22 homepage redesign):
 * Affordable Finds, Popular Products and current details for a list of products (Recently Viewed).
 * Category rows and More Products to Explore use GET /api/products as before.
 *
 * Every row returns public product cards only (services/publicCatalogue.ts publicListings): published, approved
 * listings of sellers open for orders, with public fields. Each is one or two database reads, never one per product.
 *
 * - affordable: listings whose card price is in the admin's range (Admin → Settings → Homepage sections), in stock,
 *   spread fairly across sellers: one from each seller in turn, starting with a different seller each day, so no
 *   seller fills the row and every seller gets the front in turn. No payment is involved (that is Sponsored).
 * - popular: what customers actually bought: units on delivered orders over the last 30 days, at most 3 cards per
 *   seller while others have sellers, then by rating for any places left (said nowhere as sales). No counts are sent.
 *   The ranking is kept for 10 minutes per server, since it changes slowly and reads orders.
 * - byIds: the current card of each product asked for, in the order asked; products that aren't public any more
 *   (deleted, unpublished, a closed seller) are simply left out.
 */
import mongoose, { type PipelineStage } from 'mongoose';
import Order from '../models/Order.js';
import VendorMembership from '../models/VendorMembership.js';
import { publicCardFields, publicListings, type PublicProduct } from './publicCatalogue.js';
import { siteContent } from './content.js';
import { HOME_DEFAULTS, HOME_LIMITS } from '../config/homeSections.js';

type Card = Pick<PublicProduct, keyof typeof publicCardFields & keyof PublicProduct> & { _id: mongoose.Types.ObjectId };
const cardOnly: PipelineStage[] = [{ $project: publicCardFields }];
const DAY = 24 * 60 * 60 * 1000;
/** How many candidates a row looks at before choosing: enough to spread across sellers, never the whole catalogue. */
const CANDIDATES = 200;

/** A row size within the admin's limits. */
export const rowSize = (value: unknown, fallback: number = HOME_DEFAULTS.perSection) => {
  const number = Number(value);
  const [min, max] = HOME_LIMITS.perSection;
  return Number.isInteger(number) ? Math.min(max, Math.max(min, number)) : fallback;
};

/**
 * Takes one card from each seller in turn until `limit`, sellers in an order that starts `start` places along (the
 * day's turn). Within a seller, cards keep the order they came in. Pure, so it is tested on its own.
 */
export function takeInTurns<T extends { seller: { slug: string } }>(cards: T[], limit: number, start = 0) {
  const bySeller = new Map<string, T[]>();
  for (const card of cards) bySeller.set(card.seller.slug, [...(bySeller.get(card.seller.slug) ?? []), card]);
  const sellers = [...bySeller.values()];
  const shift = sellers.length ? start % sellers.length : 0;
  const order = [...sellers.slice(shift), ...sellers.slice(0, shift)];
  const picked: T[] = [];
  for (let round = 0; picked.length < limit && order.some((group) => group[round]); round++)
    for (const group of order) {
      if (group[round] && picked.length < limit) picked.push(group[round]!);
    }
  return picked;
}

/** Today's turn (changes at midnight UTC), so the row rotates daily and is the same for everyone in a day. */
const todaysTurn = (now = Date.now()) => Math.floor(now / DAY);

/** Affordable Finds: in stock, priced within the admin's range, fairly shared between sellers. */
export async function affordable(limit: number) {
  const { home } = await siteContent();
  const min = home?.affordableMin ?? HOME_DEFAULTS.affordableMin;
  const max = home?.affordableMax ?? HOME_DEFAULTS.affordableMax;
  // The card price is the lowest price of an option in stock (models/productOptions.ts summaryOf).
  const cards = await publicListings<Card>({ price: { $gte: min, $lte: max }, stock: { $gt: 0 } }, cardOnly, undefined, [
    { $sort: { updatedAt: -1, _id: -1 } }, { $limit: CANDIDATES },
  ]);
  return { products: takeInTurns(cards, limit, todaysTurn()), range: { min, max } };
}

let popularCache: { at: number; ids: mongoose.Types.ObjectId[] } | null = null;
const POPULAR_TTL = 10 * 60 * 1000;
const POPULAR_DAYS = 30;
const PER_SELLER = 3;

/** Products by units on delivered orders in the last 30 days, most first. Uses the { status, createdAt } order index. */
async function bestSellers() {
  if (popularCache && Date.now() - popularCache.at < POPULAR_TTL) return popularCache.ids;
  const rows = await Order.aggregate<{ _id: mongoose.Types.ObjectId }>([
    { $match: { status: 'Delivered', createdAt: { $gte: new Date(Date.now() - POPULAR_DAYS * DAY) } } },
    // What a seller's own team bought from their own shop doesn't make it popular (security audit GF-08).
    { $lookup: {
      from: VendorMembership.collection.name, localField: 'vendorId', foreignField: 'vendorId', let: { buyer: '$user' },
      pipeline: [{ $match: { active: true, $expr: { $eq: ['$userId', '$$buyer'] } } }, { $limit: 1 }, { $project: { _id: 1 } }],
      as: 'team',
    } },
    { $match: { team: { $size: 0 } } },
    { $unwind: '$items' },
    { $group: { _id: '$items.product', units: { $sum: '$items.quantity' }, orders: { $sum: 1 } } },
    { $sort: { units: -1, orders: -1, _id: 1 } },
    { $limit: CANDIDATES },
  ]);
  popularCache = { at: Date.now(), ids: rows.map((row) => row._id) };
  return popularCache.ids;
}

/** Forgets the ranking (tests). */
export const forgetPopular = () => { popularCache = null; };

/** Popular Products: best sellers that are public and in stock, a few per seller, then the best rated. */
export async function popular(limit: number) {
  const ids = await bestSellers();
  const sold = ids.length ? await publicListings<Card>({ _id: { $in: ids }, stock: { $gt: 0 } }, cardOnly) : [];
  const rank = new Map(ids.map((id, index) => [String(id), index]));
  sold.sort((a, b) => rank.get(String(a._id))! - rank.get(String(b._id))!);
  // At most PER_SELLER from one seller first; the rest only if places are left.
  const count = new Map<string, number>();
  const first: Card[] = [];
  const later: Card[] = [];
  for (const card of sold) {
    const taken = count.get(card.seller.slug) ?? 0;
    (taken < PER_SELLER ? first : later).push(card);
    count.set(card.seller.slug, taken + 1);
  }
  const picked = [...first, ...later].slice(0, limit);
  if (picked.length < limit) {
    const rated = await publicListings<Card>({ _id: { $nin: picked.map((card) => card._id) }, stock: { $gt: 0 } }, cardOnly, undefined, [
      { $sort: { rating: -1, reviewCount: -1, _id: 1 } }, { $limit: limit - picked.length },
    ]);
    picked.push(...rated);
  }
  return { products: picked };
}

/** At most this many IDs in one request (Recently Viewed keeps 20). */
export const MAX_IDS = 20;

/** The current public card of each product, in the order asked; IDs that aren't public any more are left out. */
export async function byIds(raw: string[]) {
  const ids = [...new Set(raw)].filter((id) => mongoose.isObjectIdOrHexString(id)).slice(0, MAX_IDS);
  if (!ids.length) return { products: [] };
  const cards = await publicListings<Card>({ _id: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) } }, cardOnly);
  const byId = new Map(cards.map((card) => [String(card._id), card]));
  return { products: ids.flatMap((id) => byId.get(id) ?? []) };
}
