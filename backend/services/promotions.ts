/**
 * Marketplace promotions (Phase 10 step 5). Module: marketplace curation.
 * A campaign (models/PromotionCampaign.ts) gathers listings that are already on sale under one name, banner and
 * storefront page (/promotions/:slug). The contents are products the admin picked, or a category plus a minimum
 * discount. Called by controllers/promotionController.ts:
 * - public: GET /api/content/promotions (running campaigns) and /api/content/promotions/:slug (one campaign and its
 *   products);
 * - admin (marketplace:manage): list, read, create, edit, publish, end, and delete drafts under
 *   /api/admin/marketplace/promotions.
 * Depends on services/publicCatalogue.ts (publicListings: which listings shoppers may see), services/notifications.ts
 * (notifyVendor) and models/VendorActivity.ts.
 *
 * Prices: a campaign never stores or changes a price. A listing qualifies only while it has a discount of its own
 * (the seller set originalPrice above price, or GreenFarm did for its own products) and is in stock; the campaign
 * page shows the listing exactly as the store does. Platform-funded discounts would need fees and payouts first.
 *
 * Security and vendor isolation:
 * - Shoppers get only running campaigns, and only listings that publicListings already shows (published, approved,
 *   seller open), with public card fields. A listing that is taken down, loses its discount or sells out drops out
 *   on its own.
 * - IDs and slugs from the request are lookup keys only: every product and category is checked in the database,
 *   and a newly picked product must be public and on sale right now. The author recorded is always the signed-in
 *   admin, never a value from the request.
 * - Saves are conditional on the version the admin loaded (updatedAt), so two admins can't overwrite each other.
 * - Sellers hear about their own listings only: one notice per business (catalog:read members) and one activity
 *   event per listing, naming the campaign. GreenFarm's own listings get neither (they are the platform's).
 *
 * 2026-12-25: the admin list is searched, filtered, sorted and paged here; a campaign has a note for staff, placements
 * and totals (services/promotionCounts.ts), and says how many sellers take part.
 * Phase 16: a campaign's cards are sorted and cut to size before the seller join, and its count skips the join.
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import PromotionCampaign, {
  CAMPAIGN_LIMITS, campaignModes, campaignPlacements, campaignState, inState, placementsOf, runningCampaign,
  type CampaignDocument, type CampaignPlacement, type CampaignState,
} from '../models/PromotionCampaign.js';
import { categorySlug, slugify } from '../models/Product.js';
import { GREENFARM_VENDOR_ID, vendorData } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import { notifyVendor } from './notifications.js';
import { publicCardFields, publicListings, publicListingSummary, type PublicProduct } from './publicCatalogue.js';

type Admin = { email: string; _id: unknown };
type Mode = typeof campaignModes[number];
/** The parts of a campaign that decide which listings it holds. */
interface Rule { mode: Mode; products: Types.ObjectId[]; category?: string | null | undefined; minDiscount?: number | null | undefined }

const unreadable = () => new HttpError(400, "We couldn't read that request. Please refresh the page and try again.");
const DAY_MS = 86_400_000;

/** "18 Dec 2026". Accra keeps UTC all year. */
const day = (value: Date) => value.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const period = (campaign: { startsAt: Date; endsAt: Date }) => `${day(campaign.startsAt)} to ${day(campaign.endsAt)}`;

/** The product filter for a rule: its listings that are on sale and in stock (publicListings adds the rest). */
function qualifying(rule: Rule) {
  const onSale = { stock: { $gt: 0 } };
  return rule.mode === 'products'
    ? { ...onSale, _id: { $in: rule.products }, discount: { $gt: 0 } }
    : { ...onSale, category: rule.category!, discount: { $gte: rule.minDiscount! } };
}

const inOrder = <T>(ids: Types.ObjectId[], rows: T[], key: (row: T) => unknown) => {
  const position = new Map(ids.map((itemId, index) => [String(itemId), index]));
  return rows.filter((row) => position.has(String(key(row))))
    .sort((a, b) => position.get(String(key(a)))! - position.get(String(key(b)))!);
};

/**
 * The campaign's product cards as shoppers see them: picked products in the admin's order, or a category's
 * qualifying listings with the biggest discount first. At most `limit` cards.
 */
export async function campaignProducts(rule: Rule, limit: number = CAMPAIGN_LIMITS.shown) {
  if (rule.mode === 'products') {
    if (!rule.products.length) return [];
    const rows = await publicListings<PublicProduct>(qualifying(rule), [{ $project: publicCardFields }]);
    return inOrder(rule.products, rows, (row) => row._id).slice(0, limit);
  }
  return publicListings<PublicProduct>(qualifying(rule), [{ $project: publicCardFields }], undefined, [{ $sort: { discount: -1, _id: 1 } }, { $limit: limit }]);
}

/**
 * Who takes part right now: each seller with a listing on the campaign's page, and how many. The same listings as
 * campaignProducts, cut to the same size, counted without loading their cards.
 */
async function participants(rule: Rule) {
  if (rule.mode === 'products' && !rule.products.length) return [];
  return publicListingSummary<{ _id: Types.ObjectId; products: number }>(qualifying(rule), [
    { $sort: { discount: -1, _id: 1 } }, { $limit: CAMPAIGN_LIMITS.shown },
    { $group: { _id: { $ifNull: ['$vendorId', GREENFARM_VENDOR_ID] }, products: { $sum: 1 } } },
    { $sort: { products: -1, _id: 1 } },
  ]);
}
const totalOf = (sellers: { products: number }[]) => sellers.reduce((sum, seller) => sum + seller.products, 0);

/** The public face of a campaign: no rules, history or authors. */
function publicFields({ name, slug, headline, banner, startsAt, endsAt }: {
  name: string; slug: string; headline?: string | null; banner?: string | null; startsAt: Date; endsAt: Date;
}) {
  return { name, slug, headline: headline ?? '', banner: banner ?? '', startsAt, endsAt };
}

/**
 * Running campaigns, ending soonest first, for the home and deals pages.
 * @param place only the ones whose banner shows there; anything else gives all of them.
 */
export async function runningCampaigns(place?: unknown) {
  const known = campaignPlacements.find((entry) => entry === place);
  // null also matches a campaign saved before placements existed: it shows everywhere.
  const rows = await PromotionCampaign.find({ ...runningCampaign(), ...(known && { placements: { $in: [known, null] } }) }).sort({ endsAt: 1, _id: 1 }).limit(6)
    .select('name slug headline banner startsAt endsAt').lean();
  return rows.map((row) => publicFields(row));
}

/** A running campaign's public fields only (for page metadata), or null. */
export async function runningCampaignFields(slug: string) {
  if (slug.length > CAMPAIGN_LIMITS.slug || !categorySlug.test(slug)) return null;
  const campaign = await PromotionCampaign.findOne({ slug, ...runningCampaign() }).select('name slug headline banner startsAt endsAt').lean();
  return campaign ? publicFields(campaign) : null;
}

/** One running campaign and its products, or null when there is no such campaign running now. */
export async function publicCampaign(slug: string) {
  if (slug.length > CAMPAIGN_LIMITS.slug || !categorySlug.test(slug)) return null;
  const campaign = await PromotionCampaign.findOne({ slug, ...runningCampaign() }).lean();
  if (!campaign) return null;
  return { campaign: publicFields(campaign), products: await campaignProducts(campaign as unknown as Rule) };
}

/* ---------------------------------------------------------------- admin reads */

function adminSummary(campaign: CampaignDocument) {
  return {
    _id: String(campaign._id), ...publicFields(campaign), state: campaignState(campaign),
    mode: campaign.mode, category: campaign.category ?? '', minDiscount: campaign.minDiscount ?? null,
    note: campaign.note ?? '', placements: placementsOf(campaign),
    counts: { views: campaign.counts?.views ?? 0, clicks: campaign.counts?.clicks ?? 0, products: campaign.counts?.products ?? 0 },
    productCount: campaign.products.length, published: campaign.published, publishedAt: campaign.publishedAt,
    createdBy: campaign.createdBy, updatedBy: campaign.updatedBy, updatedAt: campaign.updatedAt,
  };
}

const STATES: readonly CampaignState[] = ['running', 'scheduled', 'draft', 'ended'];
const PAGE_SIZE = 10;
const SORTS = {
  newest: { createdAt: -1, _id: -1 }, oldest: { createdAt: 1, _id: 1 },
  views: { 'counts.views': -1, createdAt: -1, _id: -1 }, name: { name: 1, _id: 1 },
} as const;
/** A date range as days before and after now. A campaign belongs to it when it runs, or ran, on any of those days. */
const RANGES = { past30: [30, 0], past90: [90, 0], next30: [0, 30] } as const;
const chosen = <T extends object>(options: T, value: unknown) =>
  (typeof value === 'string' && Object.hasOwn(options, value) ? options[value as keyof T] : undefined);

/**
 * One page of campaigns (GET /api/admin/marketplace/promotions), with how many there are in each state, whatever is
 * searched for. A filter nobody offers is ignored.
 * @param query q (name, headline, address or note), status, placement, range (past30, past90, next30), sort (newest,
 *   oldest, views, name) and page.
 */
export async function campaignList(query: Record<string, unknown> = {}, now = new Date()) {
  const search = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '';
  const words = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const status = STATES.find((state) => state === query.status);
  const placement = campaignPlacements.find((place) => place === query.placement);
  const range = chosen(RANGES, query.range);
  const filter = { $and: [
    status ? inState(status, now) : {},
    search ? { $or: [{ name: words }, { headline: words }, { slug: words }, { note: words }] } : {},
    placement ? { placements: { $in: [placement, null] } } : {},
    range ? { startsAt: { $lte: new Date(now.getTime() + range[1] * DAY_MS) }, endsAt: { $gte: new Date(now.getTime() - range[0] * DAY_MS) } } : {},
  ] };
  const [total, ...inStates] = await Promise.all([
    PromotionCampaign.countDocuments(filter), ...STATES.map((state) => PromotionCampaign.countDocuments(inState(state, now))),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.trunc(Number(query.page)) || 1), totalPages);
  const campaigns = await PromotionCampaign.find(filter).sort(chosen(SORTS, query.sort) ?? SORTS.newest).collation({ locale: 'en', strength: 2 })
    .skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).select('-history -notifiedProducts');
  return {
    campaigns: await Promise.all(campaigns.map(async (campaign) => {
      const sellers = campaignState(campaign, now) === 'ended' ? [] : await participants(campaign as unknown as Rule);
      return { ...adminSummary(campaign), shown: totalOf(sellers), sellers: sellers.length };
    })),
    counts: Object.fromEntries(STATES.map((state, index) => [state, inStates[index]!])) as Record<CampaignState, number>,
    pagination: { page, limit: PAGE_SIZE, total, totalPages },
  };
}

/**
 * One campaign for the admin page: its fields, history and, for picked products, every pick with why it might not
 * be showing (live: in the store; onSale: has its own discount; inStock). Prices are shown read-only. `sellers` are the
 * ones whose listings shoppers see in it now.
 */
export async function campaignForAdmin(id: string) {
  const campaign = await findCampaign(id);
  const rule = campaign as unknown as Rule;
  const [preview, sellers, picks] = await Promise.all([
    campaignProducts(rule, 12),
    participants(rule),
    campaign.mode === 'products' ? pickedEntries(campaign.products) : Promise.resolve([]),
  ]);
  const names = new Map((await Vendor.find({ _id: { $in: sellers.map(({ _id }) => _id) } }).select('name').lean()).map((vendor) => [String(vendor._id), vendor.name]));
  return {
    campaign: {
      ...adminSummary(campaign),
      products: picks,
      history: [...campaign.history].reverse(),
      notifiedCount: campaign.notifiedProducts.length,
    },
    preview,
    shown: totalOf(sellers),
    sellers: sellers.map(({ _id, products }) => ({ name: names.get(String(_id)) ?? 'A seller', products })),
    limits: { products: CAMPAIGN_LIMITS.products, shown: CAMPAIGN_LIMITS.shown, days: CAMPAIGN_LIMITS.days, minDiscount: CAMPAIGN_LIMITS.minDiscount },
  };
}

async function pickedEntries(ids: Types.ObjectId[]) {
  if (!ids.length) return [];
  const [products, live] = await Promise.all([
    Product.find({ _id: { $in: ids } }).select('name slug image price originalPrice discount stock vendorId').lean(),
    publicIds(ids),
  ]);
  const owners = await Vendor.find({ _id: { $in: products.map((product) => product.vendorId ?? GREENFARM_VENDOR_ID) } }).select('name slug').lean();
  const ownerOf = new Map(owners.map((owner) => [String(owner._id), owner]));
  return inOrder(ids, products, (row) => row._id).map((product) => {
    const owner = ownerOf.get(String(product.vendorId ?? GREENFARM_VENDOR_ID));
    return {
      _id: String(product._id), name: product.name, slug: product.slug ?? '', image: product.image,
      price: product.price, originalPrice: product.originalPrice ?? product.price, discount: product.discount ?? 0,
      seller: owner ? { name: owner.name, slug: owner.slug } : null,
      live: live.has(String(product._id)), onSale: (product.discount ?? 0) > 0, inStock: (product.stock ?? 0) > 0,
    };
  });
}

/** IDs among `ids` that the storefront shows right now (whatever their discount or stock). */
async function publicIds(ids: Types.ObjectId[]) {
  if (!ids.length) return new Set<string>();
  const rows = await publicListings<{ _id: Types.ObjectId }>({ _id: { $in: ids } }, [{ $project: { _id: 1 } }]);
  return new Set(rows.map((row) => String(row._id)));
}

async function findCampaign(id: string, session?: ClientSession) {
  if (!mongoose.isObjectIdOrHexString(id)) throw new HttpError(404, 'Campaign not found');
  const campaign = await PromotionCampaign.findById(id).session(session ?? null);
  if (!campaign) throw new HttpError(404, 'Campaign not found');
  return campaign;
}

/* ---------------------------------------------------------------- input */

function text(input: Record<string, unknown>, key: string, label: string, max: number, required = false) {
  const value = input[key];
  if (value === undefined || value === null) {
    if (required) throw new HttpError(400, `${label} is required`);
    return '';
  }
  if (typeof value !== 'string') throw new HttpError(400, `${label} isn't valid`);
  const trimmed = value.trim();
  if (required && !trimmed) throw new HttpError(400, `${label} is required`);
  if (trimmed.length > max) throw new HttpError(400, `${label} can be at most ${max} characters`);
  return trimmed;
}

function when(value: unknown, label: string) {
  if (typeof value !== 'string' || !value || Number.isNaN(Date.parse(value))) throw new HttpError(400, `Choose when the campaign ${label}`);
  return new Date(value);
}

function bannerUrl(value: string) {
  if (!value) return '';
  let url: URL;
  try { url = new URL(value); } catch { throw new HttpError(400, 'The banner must be an uploaded image or an HTTPS image address'); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new HttpError(400, 'The banner must be an uploaded image or an HTTPS image address');
  return value;
}

/** Where the banner shows. A form that doesn't say keeps what the campaign had, or everywhere for a new one. */
function placementsInput(value: unknown, current?: CampaignDocument): CampaignPlacement[] {
  if (value === undefined) return placementsOf(current ?? {});
  if (!Array.isArray(value) || value.some((entry) => !campaignPlacements.includes(entry))) throw new HttpError(400, "Where the banner shows isn't valid");
  if (!value.length) throw new HttpError(400, 'Choose at least one place for the banner');
  return campaignPlacements.filter((place) => value.includes(place));
}

/**
 * Reads a campaign from the admin's form. Every field is required on each save (the page always sends the whole
 * form); `slug` is optional and derived from the name when empty, and `note` and `placements` may be left out.
 * @param current the campaign being edited, if any: its picks may stay even when no longer on sale, and a
 *   published campaign's address can't change.
 * @throws 400 with a message naming the field.
 */
async function campaignInput(body: unknown, current?: CampaignDocument) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw unreadable();
  const input = body as Record<string, unknown>;
  const name = text(input, 'name', 'Campaign name', CAMPAIGN_LIMITS.name, true);
  const headline = text(input, 'headline', 'Headline', CAMPAIGN_LIMITS.headline);
  const banner = bannerUrl(text(input, 'banner', 'Banner', 2048));
  const note = input.note === undefined ? current?.note ?? '' : text(input, 'note', 'Internal note', CAMPAIGN_LIMITS.note);
  const placements = placementsInput(input.placements, current);
  let slug = text(input, 'slug', 'Campaign address', CAMPAIGN_LIMITS.slug).toLowerCase() || slugify(name).slice(0, CAMPAIGN_LIMITS.slug).replace(/-+$/, '');
  if (!slug || !categorySlug.test(slug)) throw new HttpError(400, 'Use lowercase letters, numbers and dashes for the campaign address');
  if (current?.published && slug !== current.slug) throw new HttpError(400, "A published campaign's address can't change, because shoppers may already have the link");

  const startsAt = when(input.startsAt, 'starts');
  const endsAt = when(input.endsAt, 'ends');
  if (endsAt <= startsAt) throw new HttpError(400, 'The campaign must end after it starts');
  if (endsAt.getTime() <= Date.now()) throw new HttpError(400, 'Choose an end date in the future');
  if (endsAt.getTime() - startsAt.getTime() > CAMPAIGN_LIMITS.days * DAY_MS) throw new HttpError(400, `A campaign can run for at most ${CAMPAIGN_LIMITS.days} days`);

  const mode = campaignModes.find((item) => item === input.mode);
  if (!mode) throw new HttpError(400, 'Choose what the campaign contains');
  if (mode === 'category') {
    const category = text(input, 'category', 'Category', 60, true).toLowerCase();
    const minDiscount = input.minDiscount;
    const { min, max } = CAMPAIGN_LIMITS.minDiscount;
    if (typeof minDiscount !== 'number' || !Number.isInteger(minDiscount) || minDiscount < min || minDiscount > max) {
      throw new HttpError(400, `The smallest discount must be a whole number from ${min} to ${max} percent`);
    }
    const kept = current?.mode === 'category' && current.category === category;
    if (!categorySlug.test(category) || !(await Category.exists({ slug: category, ...(!kept && { isActive: { $ne: false } }) }))) {
      throw new HttpError(400, "That category isn't in the store. Choose another.");
    }
    return { name, slug, headline, banner, note, placements, startsAt, endsAt, mode, category, minDiscount, products: [] as Types.ObjectId[] };
  }

  const ids = input.products;
  if (!Array.isArray(ids)) throw new HttpError(400, 'Choose the products in the campaign');
  if (ids.length > CAMPAIGN_LIMITS.products) throw new HttpError(400, `A campaign can have at most ${CAMPAIGN_LIMITS.products} products`);
  if (!ids.every((item): item is string => typeof item === 'string' && mongoose.isObjectIdOrHexString(item))) {
    throw new HttpError(400, "One of the products isn't valid. Please reload the page and try again.");
  }
  if (new Set(ids).size !== ids.length) throw new HttpError(400, 'Each product can be in the campaign only once');
  const products = ids.map((item) => new mongoose.Types.ObjectId(item));
  // Each must exist; one that wasn't picked before must be in the store and on sale right now.
  const before = new Set(current?.mode === 'products' ? current.products.map(String) : []);
  const [found, live] = await Promise.all([
    Product.find({ _id: { $in: products } }).select('name discount stock').lean(),
    publicIds(products),
  ]);
  const byId = new Map(found.map((product) => [String(product._id), product]));
  for (const productId of ids) {
    const product = byId.get(productId);
    if (!product) throw new HttpError(400, 'One of the products no longer exists. Please reload the page.');
    if (before.has(productId)) continue;
    if (!live.has(productId)) throw new HttpError(400, `${product.name} isn't live in the store, so it can't join the campaign`);
    if (!((product.discount ?? 0) > 0)) {
      throw new HttpError(400, `${product.name} has no discount. Only listings the seller has already reduced can join a campaign.`);
    }
  }
  return { name, slug, headline, banner, note, placements, startsAt, endsAt, mode, products, category: undefined, minDiscount: undefined };
}

const PLACE_NAMES: Record<CampaignPlacement, string> = { home: 'the home page', deals: 'the deals page' };

/** The version check every change carries: the updatedAt the admin loaded. */
function checkVersion(campaign: CampaignDocument, body: unknown) {
  const version = body && typeof body === 'object' ? (body as Record<string, unknown>).updatedAt : undefined;
  if (typeof version !== 'string' || Number.isNaN(Date.parse(version))) throw unreadable();
  if (campaign.updatedAt?.getTime() !== new Date(version).getTime()) {
    throw new HttpError(409, 'Another admin changed this campaign while you were editing. Reload to see their changes.');
  }
}

const taken = (error: unknown) => (error as { code?: number }).code === 11000;
const slugTaken = () => new HttpError(409, 'Another campaign already uses that address. Choose another.');

function record(campaign: CampaignDocument, action: 'created' | 'edited' | 'published' | 'ended', admin: Admin, note?: string) {
  campaign.history.push({ action, actor: admin.email, actorId: String(admin._id), at: new Date(), ...(note && { note }) });
  if (campaign.history.length > CAMPAIGN_LIMITS.history) campaign.history.splice(0, campaign.history.length - CAMPAIGN_LIMITS.history);
  campaign.updatedBy = admin.email;
}

/** A short note of what an edit changed, for the history ("Dates, products: 2 added, 1 removed"). */
function changes(campaign: CampaignDocument, next: Awaited<ReturnType<typeof campaignInput>>) {
  const notes: string[] = [];
  if (campaign.name !== next.name) notes.push('name');
  if (campaign.slug !== next.slug) notes.push('address');
  if ((campaign.headline ?? '') !== next.headline) notes.push('headline');
  if ((campaign.banner ?? '') !== next.banner) notes.push('banner');
  if ((campaign.note ?? '') !== next.note) notes.push('internal note');
  if (placementsOf(campaign).join() !== next.placements.join()) notes.push(`shown on ${next.placements.map((place) => PLACE_NAMES[place]).join(' and ')}`);
  if (campaign.startsAt.getTime() !== next.startsAt.getTime() || campaign.endsAt.getTime() !== next.endsAt.getTime()) notes.push('dates');
  if (campaign.mode !== next.mode) notes.push(next.mode === 'category' ? 'now a category campaign' : 'now picked products');
  else if (next.mode === 'category' && (campaign.category !== next.category || campaign.minDiscount !== next.minDiscount)) {
    notes.push(`category ${next.category}, at least ${next.minDiscount}% off`);
  } else if (next.mode === 'products') {
    const before = new Set(campaign.products.map(String));
    const after = new Set(next.products.map(String));
    const added = [...after].filter((item) => !before.has(item)).length;
    const removed = [...before].filter((item) => !after.has(item)).length;
    if (added || removed) notes.push(`products: ${[added && `${added} added`, removed && `${removed} removed`].filter(Boolean).join(', ')}`);
    else if (next.products.map(String).join() !== campaign.products.map(String).join()) notes.push('product order');
  }
  const text = notes.join(', ');
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

/* ---------------------------------------------------------------- sellers */

/** Product IDs among `ids` that a rule holds by its own terms (ignoring whether they are live or in stock). */
async function heldBy(rule: Rule, ids: Types.ObjectId[], session: ClientSession) {
  if (!ids.length) return new Set<string>();
  if (rule.mode === 'products') {
    const picks = new Set(rule.products.map(String));
    return new Set(ids.map(String).filter((item) => picks.has(item)));
  }
  const rows = await Product.find({ _id: { $in: ids }, category: rule.category!, discount: { $gte: rule.minDiscount! } })
    .select('_id').session(session).lean();
  return new Set(rows.map((row) => String(row._id)));
}

/**
 * Tells sellers about their listings that a published campaign now holds, and records the ones an admin's change
 * took out. Runs in the campaign's transaction, so a rollback sends nothing.
 * - Included: listings shoppers will see in the campaign that weren't notified before. One VendorActivity event
 *   per listing ("promotion-included", with the campaign as the reason) and one notice per business.
 * - Removed: notified listings that the admin's edit no longer holds (`previous` rule held them, the new one
 *   doesn't). A "promotion-removed" event each; no notice. A listing that only lost its discount or sold out is not
 *   "removed" by anyone, and simply stops showing.
 * GreenFarm's own listings are skipped: they are the platform's.
 */
async function tellSellers(campaign: CampaignDocument, admin: Admin, session: ClientSession, previous?: Rule) {
  const rule = campaign as unknown as Rule;
  const reason = `GreenFarm campaign “${campaign.name}”, ${period(campaign)}`;
  const notified = campaign.notifiedProducts as Types.ObjectId[];

  if (previous && notified.length) {
    const [heldBefore, heldNow] = await Promise.all([heldBy(previous, notified, session), heldBy(rule, notified, session)]);
    const removed = notified.filter((item) => heldBefore.has(String(item)) && !heldNow.has(String(item)));
    if (removed.length) {
      const owners = await Product.find({ _id: { $in: removed } }).select('vendorId').session(session).lean();
      await VendorActivity.create(owners.filter((row) => row.vendorId).map((row) => vendorData(row.vendorId!).insert({
        actor: admin.email, platformActorId: String(admin._id), action: 'promotion-removed', targetProductId: row._id, reason,
      })), { session, ordered: true });
      const gone = new Set(removed.map(String));
      campaign.notifiedProducts = notified.filter((item) => !gone.has(String(item))) as never;
    }
  }

  const shown = await publicListings<{ _id: Types.ObjectId }>(qualifying(rule), [{ $project: { _id: 1 } }], undefined, [{ $limit: CAMPAIGN_LIMITS.shown }]);
  const already = new Set((campaign.notifiedProducts as Types.ObjectId[]).map(String));
  const fresh = shown.map((row) => row._id).filter((item) => !already.has(String(item)));
  if (!fresh.length) return;
  const listings = await Product.find({ _id: { $in: fresh }, vendorId: { $exists: true, $nin: [null, GREENFARM_VENDOR_ID] } })
    .select('name vendorId').session(session).lean();
  if (!listings.length) return;
  await VendorActivity.create(listings.map((listing) => vendorData(listing.vendorId!).insert({
    actor: admin.email, platformActorId: String(admin._id), action: 'promotion-included', targetProductId: listing._id, reason,
  })), { session, ordered: true });
  const byVendor = new Map<string, typeof listings>();
  for (const listing of listings) byVendor.set(String(listing.vendorId), [...(byVendor.get(String(listing.vendorId)) ?? []), listing]);
  const starts = campaign.startsAt > new Date() ? ` from ${day(campaign.startsAt)}` : '';
  for (const own of byVendor.values()) {
    const [first] = own;
    const what = own.length === 1 ? first!.name : `${own.length} of your listings`;
    await notifyVendor(first!.vendorId!, {
      type: 'vendor-promotion', permission: 'catalog:read', page: own.length === 1 ? `products/${first!._id}` : 'products',
      title: own.length === 1 ? 'Your listing is in a GreenFarm promotion' : 'Your listings are in a GreenFarm promotion',
      message: `${what} ${own.length === 1 ? 'is' : 'are'} in GreenFarm's “${campaign.name}” promotion${starts}, until ${day(campaign.endsAt)}. `
        + 'Shoppers see the price and discount you set: GreenFarm hasn\'t changed anything. A listing leaves the promotion if its discount ends or it sells out.',
    }, session);
  }
  campaign.notifiedProducts = [...(campaign.notifiedProducts as Types.ObjectId[]), ...listings.map((listing) => listing._id)] as never;
}

/* ---------------------------------------------------------------- admin changes */

/** Creates a draft (POST /api/admin/marketplace/promotions). Nothing is public and no seller is told yet. */
export async function createCampaign(body: unknown, admin: Admin) {
  const input = await campaignInput(body);
  const campaign = new PromotionCampaign({ ...input, createdBy: admin.email, updatedBy: admin.email });
  record(campaign, 'created', admin);
  try {
    await campaign.save();
  } catch (error) {
    if (taken(error)) throw slugTaken();
    throw error;
  }
  return campaignForAdmin(String(campaign._id));
}

/**
 * Saves the whole form over a draft, scheduled or running campaign (PATCH .../promotions/:id). When the campaign is
 * published, sellers of newly included listings are told, in the same transaction.
 * @throws 404 unknown campaign, 409 stale version or ended campaign or address taken, 400 bad input.
 */
export async function updateCampaign(id: string, body: unknown, admin: Admin) {
  try {
    await mongoose.connection.transaction(async (session) => {
      const campaign = await findCampaign(id, session);
      checkVersion(campaign, body);
      if (campaignState(campaign) === 'ended') throw new HttpError(409, 'This campaign has ended, so it can no longer change');
      const input = await campaignInput(body, campaign);
      const note = changes(campaign, input);
      if (!note) return;
      const previous: Rule = { mode: campaign.mode, products: [...campaign.products], category: campaign.category, minDiscount: campaign.minDiscount };
      campaign.set(input);
      record(campaign, 'edited', admin, note);
      if (campaign.published) await tellSellers(campaign, admin, session, previous);
      await campaign.save({ session });
    });
  } catch (error) {
    if (taken(error)) throw slugTaken();
    throw error;
  }
  return campaignForAdmin(id);
}

/**
 * Publishes a draft (POST .../promotions/:id/publish): public from startsAt, and the sellers of the listings it
 * holds are told now.
 * @throws 409 stale version, already published, or the end date has passed.
 */
export async function publishCampaign(id: string, body: unknown, admin: Admin) {
  await mongoose.connection.transaction(async (session) => {
    const campaign = await findCampaign(id, session);
    checkVersion(campaign, body);
    if (campaign.published) throw new HttpError(409, 'This campaign is already published');
    if (campaign.endsAt.getTime() <= Date.now()) throw new HttpError(409, 'The end date has passed. Choose new dates before publishing.');
    if (campaign.mode === 'products' && !campaign.products.length) throw new HttpError(400, 'Add at least one product before publishing');
    campaign.published = true;
    campaign.publishedAt = new Date();
    record(campaign, 'published', admin, period(campaign));
    await tellSellers(campaign, admin, session);
    await campaign.save({ session });
  });
  return campaignForAdmin(id);
}

/**
 * Ends a published campaign now (POST .../promotions/:id/end); a scheduled one is cancelled before it starts. The
 * record and its history stay. Prices were never touched, so there is nothing to put back.
 */
export async function endCampaign(id: string, body: unknown, admin: Admin) {
  const campaign = await findCampaign(id);
  checkVersion(campaign, body);
  if (!campaign.published) throw new HttpError(409, "A draft isn't public. Delete it instead.");
  if (campaignState(campaign) === 'ended') throw new HttpError(409, 'This campaign has already ended');
  const now = new Date();
  const scheduled = campaign.startsAt > now;
  if (scheduled) campaign.startsAt = now;
  campaign.endsAt = now;
  record(campaign, 'ended', admin, scheduled ? 'Cancelled before it started' : 'Ended early');
  const saved = await PromotionCampaign.updateOne(
    { _id: campaign._id, updatedAt: campaign.updatedAt },
    { $set: { startsAt: campaign.startsAt, endsAt: now, history: campaign.history, updatedBy: admin.email } },
  );
  if (!saved.matchedCount) throw new HttpError(409, 'Another admin changed this campaign while you were editing. Reload to see their changes.');
  return campaignForAdmin(id);
}

/** Deletes a draft that was never published (DELETE .../promotions/:id). Published campaigns stay on record. */
export async function deleteCampaign(id: string, body: unknown) {
  const campaign = await findCampaign(id);
  checkVersion(campaign, body);
  if (campaign.published) throw new HttpError(409, 'A published campaign stays on record. End it instead.');
  const deleted = await PromotionCampaign.deleteOne({ _id: campaign._id, published: false, updatedAt: campaign.updatedAt });
  if (!deleted.deletedCount) throw new HttpError(409, 'Another admin changed this campaign while you were editing. Reload to see their changes.');
}
