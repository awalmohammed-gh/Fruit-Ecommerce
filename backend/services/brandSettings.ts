/**
 * Packages, times and room for brand adverts (2026-12-22). Module: brand advertising (BRAND_ADVERTISING.md).
 * Called by services/brandAdverts.ts, brandPay.ts and controllers/brandController.ts.
 * - brandSettings / saveBrandSettings: the packages, the design fee and the room in each place (Super Admin saves);
 * - priceFor: what a package costs, with GreenFarm's design if it is asked for;
 * - times: a start (date and time in Accra, UTC all year) and a number of days give the exact end, so they always agree;
 * - fullTimes / checkRoom: when a place already has as many adverts as it has room for;
 * - requestOptions: what the public request page may know (packages and full times, never whose adverts they are).
 */
import type { ClientSession, Types } from 'mongoose';
import BrandCampaign, { BRAND_CAMPAIGN_LIMITS as LIMITS, BRAND_PLACES } from '../models/BrandCampaign.js';
import BrandSettings, { BRAND_ROOM, MAX_PACKAGE_PRICE, USUAL_PACKAGES, type BrandPackage } from '../models/BrandSettings.js';
import { recordOperation } from '../models/PlatformOperation.js';
import { HttpError } from '../middleware/errors.js';
import { bodyObject } from '../middleware/validate.js';

export type BrandPlace = typeof BRAND_PLACES[number];
type PerPlace = Record<BrandPlace, number>;
export const DAY = 86_400_000;
/** A request may ask to start from two days ahead (time to check the picture and receive the money) to a year ahead. */
export const LEAD_DAYS = 2, AHEAD_DAYS = 365;
const NAMES: Record<BrandPlace, string> = { 'home-banner': 'The home page banner', 'home-row': 'The place between home page rows', category: 'The category pages place' };

const perPlace = (value: (place: BrandPlace) => number) => Object.fromEntries(BRAND_PLACES.map((place) => [place, value(place)])) as PerPlace;

export async function brandSettings(session?: ClientSession) {
  const saved = await BrandSettings.findById('brands').session(session ?? null).lean();
  return {
    packages: USUAL_PACKAGES.map((usual): BrandPackage => {
      const own = saved?.packages?.find((entry) => entry.key === usual.key);
      return own ? { key: usual.key, name: own.name, places: [...own.places], days: own.days, price: own.price, active: own.active, ...(own.recommended && { recommended: true }) } : usual;
    }),
    designFee: Number(saved?.designFee ?? 0), room: perPlace((place) => Number(saved?.room?.[place] ?? BRAND_ROOM.usual)),
    updatedBy: saved?.updatedBy ?? '', updatedAt: saved?.updatedAt ?? null,
  };
}

export async function saveBrandSettings(body: unknown, admin: { _id: string; email: string }) {
  bodyObject(body);
  const { packages, designFee, room } = body as { packages?: unknown; designFee?: unknown; room?: unknown };
  if (!Array.isArray(packages)) throw new HttpError(400, 'Send the packages');
  bodyObject(room);
  const price = (value: unknown, label: string) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_PACKAGE_PRICE || Math.round(value * 100) / 100 !== value)
      throw new HttpError(400, `${label} must be from GH₵0 to GH₵${MAX_PACKAGE_PRICE.toLocaleString('en-GH')}, with at most two decimal places`);
    return value;
  };
  const fields = {
    packages: USUAL_PACKAGES.map(({ key, name: usual }): BrandPackage => {
      const raw: unknown = packages.find((entry: unknown) => (entry as { key?: unknown } | null)?.key === key);
      if (!raw || typeof raw !== 'object') throw new HttpError(400, `The ${usual} package is missing`);
      const entry = raw as Record<string, unknown>, name = typeof entry.name === 'string' ? entry.name.trim() : '';
      if (!name || name.length > 40) throw new HttpError(400, `${usual}: give it a name of at most 40 characters`);
      const places = Array.isArray(entry.places) ? BRAND_PLACES.filter((place) => (entry.places as unknown[]).includes(place)) : [];
      if (!places.length) throw new HttpError(400, `${name}: choose at least one place`);
      const { days } = entry;
      if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > LIMITS.days) throw new HttpError(400, `${name}: choose from 1 to ${LIMITS.days} days`);
      return { key, name, places, days, price: price(entry.price, `${name}: the price`), active: entry.active !== false, ...(entry.recommended === true && { recommended: true }) };
    }),
    designFee: price(designFee, 'The design fee'),
    room: perPlace((place) => {
      const value = room[place];
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > BRAND_ROOM.max) throw new HttpError(400, `The number of adverts at the same time must be from 1 to ${BRAND_ROOM.max}`);
      return value;
    }),
  };
  if (fields.packages.filter((entry) => entry.recommended).length > 1) throw new HttpError(400, 'Only one package can be recommended');
  await BrandSettings.findByIdAndUpdate('brands', { $set: { ...fields, updatedBy: admin.email } }, { upsert: true, runValidators: true });
  await recordOperation(admin, 'brand-prices-saved', { kind: 'brand', id: 'prices', label: 'Brand advert packages' });
  return brandSettings();
}

/** What a package costs, with GreenFarm's design if asked for; null while one of the two has no price. */
export const priceFor = (packagePrice: number, design: boolean, designFee: number) =>
  packagePrice > 0 && (!design || designFee > 0) ? Math.round((packagePrice + (design ? designFee : 0)) * 100) / 100 : null;

/** A start ("2027-01-05T08:00", Accra time) and a number of days, as the exact first and last moment. */
export function times(body: Record<string, unknown>) {
  const { start, days } = body;
  const startsAt = typeof start === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(start) ? new Date(`${start}:00.000Z`) : null;
  if (!startsAt || Number.isNaN(startsAt.getTime()) || startsAt.toISOString().slice(0, 16) !== start) throw new HttpError(400, 'Choose the day and time it starts');
  if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > LIMITS.days) throw new HttpError(400, `Choose from 1 to ${LIMITS.days} days`);
  return { startsAt, days, endsAt: new Date(startsAt.getTime() + days * DAY) };
}

type Booked = { startsAt: Date; endsAt: Date; category: string };
/** Adverts that hold a turn in a place: waiting for approval, approved or paused, not over, and not left unpaid too long. */
async function booked(place: BrandPlace, from: Date, except?: Types.ObjectId, session?: ClientSession) {
  return BrandCampaign.find({
    places: place, status: { $in: ['submitted', 'approved', 'paused'] }, endsAt: { $gt: from }, ...(except && { _id: { $ne: except } }),
    $or: [{ payment: { $exists: true } }, { payBy: { $exists: false } }, { payBy: { $gt: new Date() } }],
  })
    .select('startsAt endsAt category').session(session ?? null).lean<Booked[]>();
}
/** The stretches of time in which at least `room` of these adverts overlap. */
export function fullTimes(rows: Pick<Booked, 'startsAt' | 'endsAt'>[], room: number) {
  const moments = rows.flatMap((row) => [{ at: row.startsAt.getTime(), by: 1 }, { at: row.endsAt.getTime(), by: -1 }]).sort((one, two) => one.at - two.at || one.by - two.by);
  const full: { from: Date; to: Date }[] = [];
  let count = 0, since = 0;
  for (const { at, by } of moments) {
    const before = count;
    count += by;
    if (before < room && count >= room) since = at;
    if (before >= room && count < room && at > since) {
      const last = full.at(-1);
      if (last && last.to.getTime() === since) last.to = new Date(at); else full.push({ from: new Date(since), to: new Date(at) });
    }
  }
  return full;
}
const overlaps = (times: { from: Date; to: Date }[], startsAt: Date, endsAt: Date) => times.some(({ from, to }) => from < endsAt && to > startsAt);

/**
 * Refuses times in which one of the places has no room left (409). On category pages, adverts for different categories
 * don't meet; one for every category meets them all.
 */
export async function checkRoom(advert: { _id: Types.ObjectId; places: BrandPlace[]; category: string; startsAt: Date; endsAt: Date }, session?: ClientSession, message?: string) {
  const { room } = await brandSettings(session);
  for (const place of advert.places) {
    const rows = await booked(place, advert.startsAt, advert._id, session);
    const groups = place !== 'category' ? [rows]
      : (advert.category ? [advert.category] : ['', ...new Set(rows.map((row) => row.category).filter(Boolean))]).map((slug) => rows.filter((row) => !row.category || row.category === slug));
    if (groups.some((group) => overlaps(fullTimes(group, room[place]), advert.startsAt, advert.endsAt)))
      throw new HttpError(409, message ?? `${NAMES[place]} is full in these days (${room[place]} advert${room[place] === 1 ? '' : 's'} at the same time). Choose other days.`);
  }
}

/** For the public request page. Categories aren't asked for there, so only adverts on every category count as full. */
export async function requestOptions(now = new Date()) {
  const { packages, designFee, room } = await brandSettings();
  const full = Object.fromEntries(await Promise.all(BRAND_PLACES.map(async (place) =>
    [place, fullTimes((await booked(place, now)).filter((row) => place !== 'category' || !row.category), room[place])] as const))) as Record<BrandPlace, ReturnType<typeof fullTimes>>;
  return {
    // A package is full when any of its places is.
    packages: packages.filter((entry) => entry.active).map(({ key, name, places, days, price, recommended }) => ({
      key, name, places, days, price: price || null, ...(recommended && { recommended }), full: places.flatMap((place) => full[place]).sort((one, two) => one.from.getTime() - two.from.getTime()),
    })),
    designFee: designFee || null, leadDays: LEAD_DAYS, aheadDays: AHEAD_DAYS,
  };
}
