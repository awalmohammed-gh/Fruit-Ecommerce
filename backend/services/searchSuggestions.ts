/**
 * What the store's search box suggests while someone types: up to 8 products and 3 stores, and above them
 * up to 2 paid products or stores that match (services/searchSponsored.ts), always apart and marked Sponsored. Before
 * typing it gives only paid ones, up to 4.
 * Module: storefront discovery. Used by controllers/searchController.ts. Pressing Enter still runs the full search
 * (GET /api/products?q=), which this doesn't change.
 *
 * Typing asks often, so names aren't searched in the database each time. Each server keeps a short list of public names
 * (products, open stores) and reads it again after a minute. Only names and IDs are kept: price, stock and whether a
 * product is still public are read fresh for the few that match, and an answer is reused for 20 seconds at most.
 *
 * Order: the exact name, names starting with the words, names with a word starting with each of them, then names with
 * the text anywhere (as the full search finds them). In stock comes first among equals. When no name matches, the full
 * search's own rule (name or description) is used. When that finds nothing either, names that sound like the text are
 * (searchText.ts), paid and unpaid alike: "tomatto" finds Tomato. So "nothing found" means the full search has nothing.
 * What is shown as Sponsored isn't repeated below; the next match takes its place. Paid never changes the order below.
 * Nothing a shopper types is saved or logged.
 */
import type { Types } from 'mongoose';
import Vendor, { availableVendorStatus } from '../models/Vendor.js';
import { paidSpots, forgetSpots, type PaidSpot } from './searchSponsored.js';
import { best, fit, plain, soundsLike } from './searchText.js';
import { publicListings, publicListingSummary, searchFilter, type PublicProduct } from './publicCatalogue.js';

export const MIN_LETTERS = 2, MAX_LETTERS = 60;
const PRODUCTS = 8, STORES = 3;
/** Products read fresh for the 8 places: a few more, for those no longer public or sold out. */
const CANDIDATES = 16;
/** The names list stays small however big the catalogue gets: the newest this many. The full search covers all. */
const MAX_NAMES = 5000;
const NAMES_TTL = 60_000, ANSWER_TTL = 20_000, MAX_ANSWERS = 300;

const suggestionFields = {
  _id: 1, name: 1, slug: 1, image: 1, price: 1, unit: 1, priceVaries: 1, stock: 1, unitStock: 1, preorder: 1, 'seller.name': 1, 'seller.slug': 1,
} as const;
type Suggestion = Pick<PublicProduct, 'name' | 'slug' | 'image' | 'price' | 'unit' | 'priceVaries' | 'stock' | 'unitStock' | 'preorder'> & { _id: Types.ObjectId; seller: { name: string; slug: string } };
/** A paid spot as the search box shows it. */
export type Sponsored = { kind: 'product'; product: Suggestion } | { kind: 'store'; store: { slug: string; name: string; logo: string } };
export interface Suggestions {
  sponsored: Sponsored[];
  products: Suggestion[];
  stores: { slug: string; name: string; logo: string }[];
}

interface Names {
  products: { id: Types.ObjectId; key: string }[];
  stores: { key: string; slug: string; name: string; logo: string }[];
}
let names: { at: number; list: Promise<Names> } | null = null;
const answers = new Map<string, { at: number; answer: Promise<Suggestions> }>();

/** Forgets the names and answers (tests). */
export const forgetSuggestions = () => { names = null; answers.clear(); forgetSpots(); };

async function readNames(): Promise<Names> {
  const [products, stores] = await Promise.all([
    publicListingSummary<{ _id: Types.ObjectId; name: string }>({}, [{ $sort: { _id: -1 } }, { $limit: MAX_NAMES }, { $project: { name: 1 } }]),
    Vendor.find(availableVendorStatus).select('name slug logo').lean(),
  ]);
  return {
    products: products.map(({ _id, name }) => ({ id: _id, key: plain(name) })),
    stores: stores.map(({ slug, name, logo }) => ({ key: plain(name), slug, name, logo: logo ?? '' })),
  };
}

/** The names, read at most once a minute however many ask at the same moment. A failed read isn't kept. */
function currentNames(now: number) {
  if (names && now - names.at < NAMES_TTL) return names.list;
  const fresh = { at: now, list: readNames() };
  names = fresh;
  fresh.list.catch(() => { if (names === fresh) names = null; });
  return fresh.list;
}

const paidProducts = (spots: PaidSpot[]) => spots.flatMap((spot) => (spot.kind === 'product' ? [spot.product] : []));
/** The spots with their products as just read; one that sold out or was hidden a moment ago is left out. */
const shownSpots = (spots: PaidSpot[], cards: Suggestion[]) => spots.flatMap((spot): Sponsored[] => {
  if (spot.kind === 'store') return [{ kind: 'store', store: spot.store }];
  const product = cards.find((card) => card._id.equals(spot.product));
  return product && product.stock > 0 ? [{ kind: 'product', product }] : [];
});

/** Before anything is typed: up to 4 paid products and stores. */
export async function sponsoredStart(now = Date.now()): Promise<Sponsored[]> {
  const spots = await paidSpots('', now), ids = paidProducts(spots);
  return shownSpots(spots, ids.length ? await publicListings<Suggestion>({ _id: { $in: ids } }, [{ $project: suggestionFields }]) : []);
}

/** The paid spots and the products whose names match, read fresh; a product that is paid for isn't repeated. */
async function matching(products: Names['products'], query: string, now: number, match: typeof fit | typeof soundsLike) {
  const spots = await paidSpots(query, now, match), matches = best(products, query, CANDIDATES, undefined, match);
  const rank = new Map(matches.map((entry, index) => [String(entry.id), { rank: entry.rank, index }]));
  // One read for both, so a paid product costs the search nothing extra.
  const ids = [...matches.map((entry) => entry.id), ...paidProducts(spots)];
  const read = ids.length ? await publicListings<Suggestion>({ _id: { $in: ids } }, [{ $project: suggestionFields }]) : [];
  const sponsored = shownSpots(spots, read), paid = new Set(sponsored.map((spot) => (spot.kind === 'product' ? String(spot.product._id) : spot.store.slug)));
  const cards = read.filter((card) => rank.has(String(card._id)) && !paid.has(String(card._id)));
  cards.sort((a, b) => {
    const first = rank.get(String(a._id))!, second = rank.get(String(b._id))!;
    return first.rank - second.rank || Number(b.stock > 0) - Number(a.stock > 0) || first.index - second.index;
  });
  return { sponsored, products: cards.slice(0, PRODUCTS), paid };
}

async function find(text: string, now: number): Promise<Suggestions> {
  const query = plain(text), list = await currentNames(now);
  const { paid, ...named } = await matching(list.products, query, now, fit);
  const stores = best(list.stores.filter((store) => !paid.has(store.slug)), query, STORES).map(({ slug, name, logo }) => ({ slug, name, logo }));
  if (named.sponsored.length || named.products.length) return { ...named, stores };
  const products = await publicListings<Suggestion>(searchFilter(text)!, [{ $project: suggestionFields }], undefined, [{ $sort: { stock: -1, _id: -1 } }, { $limit: PRODUCTS }]);
  if (products.length || stores.length) return { sponsored: [], products, stores };
  const { sponsored, products: alike } = await matching(list.products, query, now, soundsLike);
  return { sponsored, products: alike, stores };
}

/** Suggestions for what was typed; empty for less than two letters. */
export async function suggestions(raw: string, now = Date.now()): Promise<Suggestions> {
  const text = raw.trim().slice(0, MAX_LETTERS).trim();
  if (plain(text).length < MIN_LETTERS) return { sponsored: [], products: [], stores: [] };
  const key = text.toLowerCase(), kept = answers.get(key);
  if (kept && now - kept.at < ANSWER_TTL) return kept.answer;
  const fresh = { at: now, answer: find(text, now) };
  answers.delete(key);
  answers.set(key, fresh);
  // The oldest leave first, so odd searches can't fill the memory.
  if (answers.size > MAX_ANSWERS) answers.delete(answers.keys().next().value!);
  fresh.answer.catch(() => { if (answers.get(key) === fresh) answers.delete(key); });
  return fresh.answer;
}
