/**
 * The figures at the top of the admin Brand Advertising page. Module: pages/admin/lib. A pure function, no requests.
 * The server has no totals for this page, so they are added up from the lists it already sends.
 * Used by pages/admin/brands/BrandStats.tsx. Tests: frontend/tests/brand-stats.test.ts.
 */
import type { Campaign, Enquiry } from "../../../frontApisRoute/brands";

const DAY = 24 * 60 * 60 * 1000;
/** The most rows the server sends in one list (LISTED in backend/services/brandAdverts.ts). */
const LIST_LIMIT = 300;
export const REVENUE_DAYS = 30;
export const EXPIRING_DAYS = 3;

export interface BrandStats {
  /** Money received in the last 30 days and in the 30 before those. null: a list is missing or full, so it could be wrong. */
  revenue: { now: number; before: number; /** The total so far, on each of the last 30 days. */ line: number[] } | null;
  running: number;
  scheduled: number;
  /** Waiting for GreenFarm: requests nobody has finished, and campaigns sent for approval. */
  pending: { requests: number; campaigns: number };
  expiring: number;
}

/** @param deleted null when that list wasn't loaded. A deleted advert that was paid still brought in its money. */
export function brandStats(campaigns: Campaign[], deleted: Campaign[] | null, enquiries: Enquiry[], now: number): BrandStats {
  const daysAgo = (days: number) => now - days * DAY;
  /** What came in after `from`, up to `to`, by the day it was received, like the Revenue page. */
  const received = (from: number, to: number) => {
    const paid = [...campaigns, ...(deleted ?? [])].filter(({ payment }) => {
      const at = payment ? Date.parse(payment.receivedOn) : 0;
      return at > from && at <= to;
    });
    return Math.round(paid.reduce((sum, { payment }) => sum + payment!.amount, 0) * 100) / 100;
  };
  const count = (state: Campaign["state"]) => campaigns.filter((campaign) => campaign.state === state).length;
  const complete = !!deleted && campaigns.length < LIST_LIMIT && deleted.length < LIST_LIMIT;
  const start = daysAgo(REVENUE_DAYS);

  return {
    revenue: complete ? {
      now: received(start, now), before: received(daysAgo(2 * REVENUE_DAYS), start),
      line: Array.from({ length: REVENUE_DAYS }, (_, index) => received(start, daysAgo(REVENUE_DAYS - 1 - index))),
    } : null,
    running: count("running"),
    scheduled: count("scheduled"),
    pending: { requests: enquiries.filter(({ status }) => status === "new" || status === "contacted").length, campaigns: count("submitted") },
    expiring: campaigns.filter(({ state, endsAt }) => state === "running" && Date.parse(endsAt) <= now + EXPIRING_DAYS * DAY).length,
  };
}
