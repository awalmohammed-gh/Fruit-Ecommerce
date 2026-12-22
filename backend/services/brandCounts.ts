/**
 * Views and clicks of paid brand adverts, as daily totals (2026-12-22). Module: marketing (BRAND_ADVERTISING.md, step 3).
 * Called by controllers/brandController.ts and services/brandAdverts.ts. Model: BrandCount.
 *
 * - The store says when an advert was seen (half of it on the screen for a second) or clicked, at most once for each
 *   time a page is opened (frontend/src/utils/brandCounts.ts).
 * - It counts only for an approved, paid advert, in one of its own places, while it runs. Pages keep an advert that has
 *   just ended for a while, so a few minutes after the end still count, on the advert's last day.
 * - Known robots and link previews are left out. Anyone can send these requests, so the totals are a good guide, not
 *   proof: no price may ever depend on them (adverts are paid by the day).
 */
import mongoose, { type Types } from 'mongoose';
import BrandCampaign, { BRAND_PLACES } from '../models/BrandCampaign.js';
import BrandCount from '../models/BrandCount.js';
import { HttpError } from '../middleware/errors.js';
import { bodyObject } from '../middleware/validate.js';

export type CountKind = 'views' | 'clicks';
const LATE_MS = 5 * 60_000;
const ROBOT = /bot\b|crawl|spider|slurp|facebookexternalhit|preview|headless|lighthouse/i;
const startOfDay = (date: Date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

/** Adds one, or quietly does nothing when it shouldn't count. */
export async function countPicture(id: string, kind: CountKind, body: unknown, userAgent = '', now = new Date()) {
  bodyObject(body);
  const place = BRAND_PLACES.find((entry) => entry === body.place);
  if (!place || !mongoose.isObjectIdOrHexString(id)) throw new HttpError(400, 'Nothing to count');
  if (!userAgent || ROBOT.test(userAgent)) return;
  const campaign = await BrandCampaign.findOne({
    _id: id, status: 'approved', payment: { $exists: true }, places: place, startsAt: { $lte: now }, endsAt: { $gt: new Date(now.getTime() - LATE_MS) },
  }).select('endsAt').lean();
  if (!campaign) return;
  const day = startOfDay(new Date(Math.min(now.getTime(), campaign.endsAt.getTime() - 1)));
  const add = () => BrandCount.updateOne({ campaign: campaign._id, day, place }, { $inc: { [kind]: 1 } }, { upsert: true });
  // Two first views at the same moment: the second finds the total the first one just made.
  await add().catch((error: { code?: number }) => { if (error.code !== 11000) throw error; return add(); });
}

export interface Totals { views: number; clicks: number }
/** Everything counted so far for each of these campaigns, by its id. */
export async function totalsFor(ids: Types.ObjectId[]) {
  const rows = ids.length ? await BrandCount.aggregate<Totals & { _id: Types.ObjectId }>([
    { $match: { campaign: { $in: ids } } }, { $group: { _id: '$campaign', views: { $sum: '$views' }, clicks: { $sum: '$clicks' } } },
  ]) : [];
  return new Map<string, Totals>(rows.map(({ _id, views, clicks }) => [String(_id), { views, clicks }]));
}

/** One campaign's results for staff: day by day (only days with a view or click) and place by place. */
export async function campaignResults(id: string) {
  if (!mongoose.isObjectIdOrHexString(id) || !(await BrandCampaign.exists({ _id: id }))) throw new HttpError(404, 'Campaign not found');
  const rows = await BrandCount.find({ campaign: id }).sort({ day: 1 }).lean();
  const sum = (list: Totals[]) => list.reduce<Totals>((all, row) => ({ views: all.views + row.views, clicks: all.clicks + row.clicks }), { views: 0, clicks: 0 });
  const days = [...new Set(rows.map((row) => row.day.toISOString().slice(0, 10)))];
  return {
    total: sum(rows),
    days: days.map((day) => ({ day, ...sum(rows.filter((row) => row.day.toISOString().startsWith(day))) })),
    places: BRAND_PLACES.flatMap((place) => { const own = rows.filter((row) => row.place === place); return own.length ? [{ place, ...sum(own) }] : []; }),
  };
}
