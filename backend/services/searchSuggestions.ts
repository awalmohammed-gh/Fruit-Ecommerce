/**
 * What the store's search box suggests while someone types: up to 5 products, 3 categories and 3 stores.
 * Module: storefront discovery. Used by controllers/searchController.ts. Pressing Enter still runs the full search
 * (GET /api/products?q=), which this doesn't change.
 *
 * Typing asks often, so names aren't searched in the database each time. Each server keeps a short list of public names
 * (products, active categories with products, open stores) and reads it again after a minute. Only names, IDs and
 * categories are kept: price, stock and whether a product is still public are read fresh for the few that match, and
 * an answer is reused for 20 seconds at most.
 *
 * Order: the exact name, names starting with the words, names with a word starting with each of them, then names with
 * the text anywhere (as the full search finds them). In stock comes first among equals. When no name matches, the full
 * search's own rule (name or description) is used, so "nothing found" here means the full search finds nothing either.
 * Nothing a shopper types is saved or logged.
 */
import type { Types } from 'mongoose';
import Category from '../models/Category.js';
import Vendor, { availableVendorStatus } from '../models/Vendor.js';
import { publicListings, publicListingSummary, searchFilter, type PublicProduct } from './publicCatalogue.js';

export const MIN_LETTERS = 2, MAX_LETTERS = 60;
const PRODUCTS = 5, CATEGORIES = 3, STORES = 3;
/** Products read fresh for the 5 places: a few more, for those no longer public or sold out. */
const CANDIDATES = 12;
/** The names list stays small however big the catalogue gets: the newest this many. The full search covers all. */
const MAX_NAMES = 5000;
const NAMES_TTL = 60_000, ANSWER_TTL = 20_000, MAX_ANSWERS = 300;

const suggestionFields = {
  _id: 1, name: 1, slug: 1, image: 1, price: 1, unit: 1, priceVaries: 1, stock: 1, unitStock: 1, preorder: 1, 'seller.name': 1, 'seller.slug': 1,
} as const;
type Suggestion = Pick<PublicProduct, 'name' | 'slug' | 'image' | 'price' | 'unit' | 'priceVaries' | 'stock' | 'unitStock' | 'preorder'> & { _id: Types.ObjectId; seller: { name: string; slug: string } };
export interface Suggestions {
  products: Suggestion[];
  categories: { slug: string; name: string }[];
  stores: { slug: string; name: string; logo: string }[];
}

/** Lower case, without accents, punctuation as spaces: "Crème-Fraîche " becomes "creme fraiche". */
export const plain = (text: string) =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** How well a name fits (both already plain): 0 the same, 1 starts with it, 2 has words starting with each word, 3 has it anywhere, null no. */
export function fit(name: string, query: string): 0 | 1 | 2 | 3 | null {
  if (!query) return null;
  if (name === query) return 0;
  if (name.startsWith(query)) return 1;
  const words = name.split(' ');
  if (query.split(' ').every((part) => words.some((word) => word.startsWith(part)))) return 2;
  return name.includes(query) ? 3 : null;
}

/** The entries that fit, best first; equals by name. */
export function best<T extends { key: string }>(entries: readonly T[], query: string, limit: number): (T & { rank: number })[] {
  return entries.flatMap((entry) => { const rank = fit(entry.key, query); return rank === null ? [] : [{ ...entry, rank }]; })
    .sort((a, b) => a.rank - b.rank || a.key.localeCompare(b.key)).slice(0, limit);
}

interface Names {
  products: { id: Types.ObjectId; key: string }[];
  categories: { key: string; slug: string; name: string }[];
  stores: { key: string; slug: string; name: string; logo: string }[];
}
let names: { at: number; list: Promise<Names> } | null = null;
const answers = new Map<string, { at: number; answer: Promise<Suggestions> }>();

/** Forgets the names and answers (tests). */
export const forgetSuggestions = () => { names = null; answers.clear(); };

async function readNames(): Promise<Names> {
  const [products, categories, stores] = await Promise.all([
    publicListingSummary<{ _id: Types.ObjectId; name: string; category: string }>({}, [{ $sort: { _id: -1 } }, { $limit: MAX_NAMES }, { $project: { name: 1, category: 1 } }]),
    Category.find({ isActive: { $ne: false } }).select('name slug').lean(),
    Vendor.find(availableVendorStatus).select('name slug logo').lean(),
  ]);
  const stocked = new Set(products.map((product) => product.category));
  return {
    products: products.map(({ _id, name }) => ({ id: _id, key: plain(name) })),
    categories: categories.filter(({ slug }) => stocked.has(slug)).map(({ slug, name }) => ({ key: plain(name), slug, name })),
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

async function find(text: string, now: number): Promise<Suggestions> {
  const query = plain(text), list = await currentNames(now);
  const matches = best(list.products, query, CANDIDATES), rank = new Map(matches.map((match, index) => [String(match.id), { rank: match.rank, index }]));
  const cards = matches.length ? await publicListings<Suggestion>({ _id: { $in: matches.map((match) => match.id) } }, [{ $project: suggestionFields }]) : [];
  cards.sort((a, b) => {
    const first = rank.get(String(a._id))!, second = rank.get(String(b._id))!;
    return first.rank - second.rank || Number(b.stock > 0) - Number(a.stock > 0) || first.index - second.index;
  });
  return {
    products: cards.length ? cards.slice(0, PRODUCTS)
      : await publicListings<Suggestion>(searchFilter(text)!, [{ $project: suggestionFields }], undefined, [{ $sort: { stock: -1, _id: -1 } }, { $limit: PRODUCTS }]),
    categories: best(list.categories, query, CATEGORIES).map(({ slug, name }) => ({ slug, name })),
    stores: best(list.stores, query, STORES).map(({ slug, name, logo }) => ({ slug, name, logo })),
  };
}

/** Suggestions for what was typed; empty for less than two letters. */
export async function suggestions(raw: string, now = Date.now()): Promise<Suggestions> {
  const text = raw.trim().slice(0, MAX_LETTERS).trim();
  if (plain(text).length < MIN_LETTERS) return { products: [], categories: [], stores: [] };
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
