/**
 * How often shoppers see and open a promotion campaign, as totals on the campaign itself (2026-12-25). Module:
 * marketplace curation. Called by controllers/promotionController.ts. Model: PromotionCampaign (`counts`).
 *
 * - The store says when a banner was seen (half of it on the screen for a second), when it was opened, and when a product
 *   was opened from the campaign's page; each at most once for every time a page is opened
 *   (frontend/src/utils/campaignCounts.ts).
 * - It counts only while the campaign runs. Pages stay open and are kept for a while, so a few minutes after the end
 *   still count.
 * - Known robots and link previews are left out. Anyone can send these requests, so the totals are a good guide, not
 *   proof: no price may ever depend on them.
 * - Counting must not look like an edit: updatedAt is the version admins save against, so it stays as it is.
 */
import PromotionCampaign, { CAMPAIGN_LIMITS } from '../models/PromotionCampaign.js';
import { categorySlug } from '../models/Product.js';
import { HttpError } from '../middleware/errors.js';
import { bodyObject } from '../middleware/validate.js';

const LATE_MS = 5 * 60_000;
const ROBOT = /bot\b|crawl|spider|slurp|facebookexternalhit|preview|headless|lighthouse/i;
/** What the store may report, and the total it adds to. */
const TOTALS = { seen: 'counts.views', opened: 'counts.clicks', product: 'counts.products' } as const;
const isEvent = (value: unknown): value is keyof typeof TOTALS => typeof value === 'string' && Object.hasOwn(TOTALS, value);

/**
 * Adds one for each different event, or quietly does nothing when it shouldn't count.
 * @param body { events: ["seen", "opened", "product"] }, at least one of them.
 * @throws 400 when the request makes no sense.
 */
export async function countCampaign(slug: string, body: unknown, userAgent = '', now = new Date()) {
  bodyObject(body);
  const { events } = body;
  if (!Array.isArray(events) || !events.length || events.length > Object.keys(TOTALS).length || !events.every(isEvent)) throw new HttpError(400, 'Nothing to count');
  if (slug.length > CAMPAIGN_LIMITS.slug || !categorySlug.test(slug)) throw new HttpError(400, 'Nothing to count');
  if (!userAgent || ROBOT.test(userAgent)) return;
  await PromotionCampaign.updateOne(
    { slug, published: true, startsAt: { $lte: now }, endsAt: { $gt: new Date(now.getTime() - LATE_MS) } },
    { $inc: Object.fromEntries(events.map((event) => [TOTALS[event], 1])) },
    { timestamps: false },
  );
}
