/**
 * Prices, times and room for brand adverts (2026-12-22). Module: brand advertising (BRAND_ADVERTISING.md).
 * Called by services/brandAdverts.ts and controllers/brandController.ts.
 * - brandSettings / saveBrandSettings: a day's price and the room in each place (Super Admin saves, routes/adminRoutes.ts);
 * - priceFor: what a number of days costs;
 * - times: a start (date and time in Accra, UTC all year) and a number of days give the exact end, so they always agree;
 * - fullTimes / checkRoom: when a place already has as many adverts as it has room for;
 * - requestOptions: what the public request page may know (prices and full times, never whose adverts they are).
 */
import type { ClientSession, Types } from 'mongoose';
import BrandCampaign, { BRAND_CAMPAIGN_LIMITS as LIMITS, BRAND_PLACES } from '../models/BrandCampaign.js';
import BrandSettings, { BRAND_ROOM, MAX_DAY_PRICE } from '../models/BrandSettings.js';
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
    prices: perPlace((place) => Number(saved?.prices?.[place] ?? 0)), room: perPlace((place) => Number(saved?.room?.[place] ?? BRAND_ROOM.usual)),
    updatedBy: saved?.updatedBy ?? '', updatedAt: saved?.updatedAt ?? null,
  };
}

export async function saveBrandSettings(body: unknown, admin: { _id: string; email: string }) {
  bodyObject(body);
  const { prices, room } = body as { prices?: unknown; room?: unknown };
  bodyObject(prices); bodyObject(room);
  const fields = {
    prices: perPlace((place) => {
      const value = prices[place];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_DAY_PRICE || Math.round(value * 100) / 100 !== value)
        throw new HttpError(400, `A day's price must be from GH₵0 to GH₵${MAX_DAY_PRICE.toLocaleString('en-GH')}, with at most two decimal places`);
      return value;
    }),
    room: perPlace((place) => {
      const value = room[place];
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > BRAND_ROOM.max) throw new HttpError(400, `The number of adverts at the same time must be from 1 to ${BRAND_ROOM.max}`);
      return value;
    }),
  };
  await BrandSettings.findByIdAndUpdate('brands', { $set: { ...fields, updatedBy: admin.email } }, { upsert: true, runValidators: true });
  await recordOperation(admin, 'brand-prices-saved', { kind: 'brand', id: 'prices', label: 'Brand advert prices' });
  return brandSettings();
}

/** What the days cost, or null while the place has no price. */
export const priceFor = (dayPrice: number, days: number) => dayPrice > 0 ? Math.round(dayPrice * days * 100) / 100 : null;

/** A start ("2027-01-05T08:00", Accra time) and a number of days, as the exact first and last moment. */
export function times(body: Record<string, unknown>) {
  const { start, days } = body;
  const startsAt = typeof start === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(start) ? new Date(`${start}:00.000Z`) : null;
  if (!startsAt || Number.isNaN(startsAt.getTime()) || startsAt.toISOString().slice(0, 16) !== start) throw new HttpError(400, 'Choose the day and time it starts');
  if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > LIMITS.days) throw new HttpError(400, `Choose from 1 to ${LIMITS.days} days`);
  return { startsAt, days, endsAt: new Date(startsAt.getTime() + days * DAY) };
}

type Booked = { startsAt: Date; endsAt: Date; category: string };
/** Adverts that hold a turn in a place: waiting for approval, approved or paused, and not over. */
async function booked(place: BrandPlace, from: Date, except?: Types.ObjectId, session?: ClientSession) {
  return BrandCampaign.find({ places: place, status: { $in: ['submitted', 'approved', 'paused'] }, endsAt: { $gt: from }, ...(except && { _id: { $ne: except } }) })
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
  const { prices, room } = await brandSettings();
  const places = await Promise.all(BRAND_PLACES.map(async (place) => ({
    place, dayPrice: prices[place] || null,
    full: fullTimes((await booked(place, now)).filter((row) => place !== 'category' || !row.category), room[place]),
  })));
  return { places, leadDays: LEAD_DAYS, aheadDays: AHEAD_DAYS, maxDays: LIMITS.days };
}
