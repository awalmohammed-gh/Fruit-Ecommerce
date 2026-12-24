/**
 * The admin Pre-orders page's reading side: every selling option on pre-order with its status, the filters, and the
 * figures above the list. Module: pre-orders (platform side). Reads only; used by controllers/preorderController.ts.
 *
 * A listing has exactly one status, so the tabs always add up to "All":
 * - late: the last expected day is over and customers are still waiting;
 * - open: customers can pre-order now, or from its opening day;
 * - waiting: nobody can pre-order any more, but the goods customers reserved still have to come;
 * - closed: no new pre-orders and nobody waiting.
 * Statuses follow from dates and counts each time they are asked, so no timer or stored status can go out of date.
 * Security: names sellers, never customers. The caller checks the permission.
 */
import type { Types } from 'mongoose';
import { GREENFARM_VENDOR_ID, ownedByVendor } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import Category from '../models/Category.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Vendor, { availableVendorStatus } from '../models/Vendor.js';
import { optionsOf, type ProductOption } from '../models/productOptions.js';
import { dayEnd, dayStart, isOverdue, placesLeft, preorderOf, preorderState, priceNow, stillWaiting } from '../models/preorderOptions.js';
import { roundMoney } from '../config/pricing.js';

const DAY = 86_400_000;
/** Products on pre-order the page reads in one go. */
const PRODUCTS_READ = 1000;
/** Days each card's small line covers. For new pre-orders, the last seven are compared with the seven before. */
export const LINE_DAYS = 14;

export const PRODUCT_FIELDS = 'name slug image unit price stock variants vendorId';
export type ListedProduct = { _id: Types.ObjectId; name: string; slug?: string | null; image: string; unit: string; price: number; stock: number; variants?: ArrayLike<unknown> | null };

/** One row per option on pre-order, with its counts. `value` is what the goods still waited for are worth. */
export function rowsOf(product: ListedProduct) {
  return optionsOf(product).flatMap((option: ProductOption) => {
    const preorder = preorderOf(option);
    if (!preorder) return [];
    const { expectedFrom, expectedTo, opensAt, closesAt, limit, perCustomer, note, paused, reserved, allocated, held } = preorder;
    return [{
      productId: product._id, variantId: option._id, name: product.name, label: option.label, slug: product.slug, image: product.image, price: priceNow(option),
      state: preorderState(preorder), overdue: isOverdue(preorder), expectedFrom, expectedTo, opensAt, closesAt, limit, perCustomer, note, paused: !!paused,
      reserved, allocated, held, waiting: stillWaiting(preorder), placesLeft: placesLeft(preorder), value: roundMoney(stillWaiting(preorder) * priceNow(option)),
      switchedOn: option.isActive !== false,
    }];
  });
}
type Row = ReturnType<typeof rowsOf>[number];

export const LISTING_STATUSES = ['open', 'waiting', 'late', 'closed'] as const;
export type ListingStatus = typeof LISTING_STATUSES[number];
/** Why customers can't pre-order, beyond the option's own state: GreenFarm stopped the seller, or shoppers can't see it. */
type ListingState = Row['state'] | 'stopped' | 'hidden';

function statusOf({ overdue, waiting }: Row, state: ListingState): ListingStatus {
  if (overdue) return 'late';
  if (state === 'open' || state === 'upcoming') return 'open';
  return waiting > 0 ? 'waiting' : 'closed';
}

/** Every listing on pre-order, with its seller and status: late ones first, closed ones last, each by expected date. */
async function allListings() {
  const products = await Product.find({ 'variants.availability': 'pre-order' }).select(`${PRODUCT_FIELDS} category publicationStatus moderationStatus`).limit(PRODUCTS_READ).lean();
  const ownerOf = (product: { vendorId?: Types.ObjectId | null }) => product.vendorId ?? GREENFARM_VENDOR_ID;
  const owners = { _id: { $in: [...new Set(products.map((product) => String(ownerOf(product))))] } };
  const [sellers, selling] = await Promise.all([
    Vendor.find(owners).select('name slug preordersSuspended.at').lean(),
    Vendor.distinct('_id', { ...owners, ...availableVendorStatus }),
  ]);
  const sellingIds = new Set(selling.map(String));
  const sellerOf = new Map(sellers.map((seller) => [String(seller._id), {
    _id: seller._id, name: seller.name, slug: seller.slug, suspended: !!seller.preordersSuspended, own: seller._id.equals(GREENFARM_VENDOR_ID),
  }]));
  const rank = { late: 0, open: 1, waiting: 1, closed: 2 };
  return products.flatMap((product) => {
    const owner = String(ownerOf(product)), seller = sellerOf.get(owner) ?? null, own = owner === String(GREENFARM_VENDOR_ID);
    // As models/Product.ts listingAvailability: GreenFarm's oldest products have no review status, and count as approved.
    const live = (own || sellingIds.has(owner)) && (product.publicationStatus ?? (own ? 'published' : '')) === 'published' && (product.moderationStatus ?? (own ? 'approved' : '')) === 'approved';
    return rowsOf(product).map((row) => {
      const state: ListingState = !live || !row.switchedOn ? 'hidden' : seller?.suspended ? 'stopped' : row.state;
      return { ...row, state, status: statusOf(row, state), category: product.category, seller };
    });
  }).sort((a, b) => rank[a.status] - rank[b.status] || a.expectedFrom.getTime() - b.expectedFrom.getTime());
}
type Listing = Awaited<ReturnType<typeof allListings>>[number];

/** "Arrives in the next … days", and "ordering closes in the next 7 days". */
const DATES: Record<string, (row: Listing, now: Date) => boolean> = {
  ...Object.fromEntries([7, 30, 90].map((days) => [`arrive-${days}`, (row: Listing, now: Date) =>
    dayStart(row.expectedFrom).getTime() <= now.getTime() + days * DAY && dayEnd(row.expectedTo ?? row.expectedFrom) >= now])),
  'close-7': (row, now) => row.status === 'open' && row.closesAt >= now && row.closesAt.getTime() <= now.getTime() + 7 * DAY,
};

/** The search box: part of the product's, size's or seller's name, or of a listing's ID (from six characters). */
function matches(row: Listing, search: string) {
  const text = search.replace(/^#/, '').trim().toLowerCase();
  if (!text) return true;
  return [row.name, row.label, row.seller?.name ?? ''].some((name) => name.toLowerCase().includes(text))
    || (/^[0-9a-f]{6,24}$/.test(text) && [row.productId, row.variantId].some((id) => String(id).includes(text)));
}

/** Pre-orders waiting for goods, and the ones placed per day lately. Cancelled ones are left out. */
async function orderFigures(owner: object, now: Date) {
  const from = new Date(now.getTime() - LINE_DAYS * DAY);
  const [[totals], placed] = await Promise.all([
    Order.aggregate<{ orders: number; value: number; delayed: number }>([
      { $match: { status: 'Pre-ordered', ...owner } },
      { $group: { _id: null, orders: { $sum: 1 }, value: { $sum: '$total' }, delayed: { $sum: { $cond: [{ $gt: ['$preorder.expectedFrom', '$preorder.agreedFrom'] }, 1, 0] } } } },
    ]),
    Order.aggregate<{ _id: number; orders: number; value: number }>([
      { $match: { createdAt: { $gte: from, $lte: now }, 'preorder.acceptedAt': { $exists: true }, status: { $ne: 'Cancelled' }, ...owner } },
      { $group: { _id: { $min: [LINE_DAYS - 1, { $floor: { $divide: [{ $subtract: ['$createdAt', from] }, DAY] } }] }, orders: { $sum: 1 }, value: { $sum: '$total' } } },
    ]),
  ]);
  const line = (key: 'orders' | 'value') => Array.from({ length: LINE_DAYS }, (_, day) => roundMoney(placed.find((row) => row._id === day)?.[key] ?? 0));
  return { orders: totals?.orders ?? 0, value: roundMoney(totals?.value ?? 0), delayed: totals?.delayed ?? 0, lines: { orders: line('orders'), value: line('value') } };
}

export interface ListingQuery { own: boolean; vendorId: Types.ObjectId | null; status: string; q: string; dates: string; category: string; page: number; limit: number }

/**
 * One page of listings with everything around it. The figures are about whose listings are shown (every seller's,
 * GreenFarm's own, or one seller's); the tab counts also follow the other filters.
 * @throws 400 for a status or date choice nobody offers.
 */
export async function listPreorders({ own, vendorId, status, q, dates, category, page, limit }: ListingQuery, now = new Date()) {
  if (status && !LISTING_STATUSES.some((known) => known === status)) throw new HttpError(400, 'Choose a valid pre-order filter');
  if (dates && !Object.hasOwn(DATES, dates)) throw new HttpError(400, 'Choose a date range from the list');
  const seller = own ? GREENFARM_VENDOR_ID : vendorId;
  const [everyone, orders] = await Promise.all([allListings(), orderFigures(seller ? ownedByVendor(seller) : {}, now)]);
  const ofSeller = (id: Types.ObjectId) => (row: Listing) => !!row.seller?._id.equals(id);
  const side = own ? everyone.filter(ofSeller(GREENFARM_VENDOR_ID)) : everyone;
  const theirs = seller ? everyone.filter(ofSeller(seller)) : everyone;
  const found = theirs.filter((row) => matches(row, q) && (!category || row.category === category) && (!dates || DATES[dates]!(row, now)));
  const shown = status ? found.filter((row) => row.status === status) : found;
  const count = (rows: Listing[], wanted: ListingStatus) => rows.filter((row) => row.status === wanted).length;

  const today = dayStart(now).getTime(), late = theirs.filter((row) => row.status === 'late');
  const days = Array.from({ length: LINE_DAYS }, (_, day) => day);
  const slugs = [...new Set(side.map((row) => row.category).filter(Boolean))];
  const names = new Map((await Category.find({ slug: { $in: slugs } }).select('name slug').lean()).map((entry) => [entry.slug, entry.name]));
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  return {
    options: shown.slice((page - 1) * limit, page * limit),
    counts: { all: found.length, ...Object.fromEntries(LISTING_STATUSES.map((known) => [known, count(found, known)])) } as Record<'all' | ListingStatus, number>,
    owners: { all: everyone.length, own: everyone.filter(ofSeller(GREENFARM_VENDOR_ID)).length },
    figures: {
      ...orders, waiting: count(theirs, 'waiting'), overdue: late.length,
      lines: {
        ...orders.lines,
        // Goods customers wait for, by the day they are expected, from today on.
        arriving: days.map((day) => theirs.reduce((sum, row) => sum + (dayStart(row.expectedFrom).getTime() === today + day * DAY ? row.waiting : 0), 0)),
        // How many of the listings late now were already late on each of the last days.
        late: days.map((day) => late.filter((row) => dayEnd(row.expectedTo ?? row.expectedFrom).getTime() < now.getTime() - (LINE_DAYS - 1 - day) * DAY).length),
      },
    },
    choices: {
      sellers: [...new Map(side.flatMap((row) => (row.seller ? [[String(row.seller._id), { _id: row.seller._id, name: row.seller.name }] as const] : []))).values()].sort(byName),
      categories: slugs.map((slug) => ({ slug, name: names.get(slug) ?? slug })).sort(byName),
    },
    pagination: { page, limit, total: shown.length, totalPages: Math.max(1, Math.ceil(shown.length / limit)) },
  };
}
