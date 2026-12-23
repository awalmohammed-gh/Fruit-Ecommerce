/**
 * The four figures at the top of the admin Boosts page. Module: pages/admin/lib. A pure function, no requests.
 * The server has no totals for this page, so they are added up from the lists it sends: the latest 100 adverts, and the
 * latest 100 deleted ones, because deleting a paid advert doesn't give its money back.
 * Used by pages/admin/boosts/BoostStats.tsx. Tests: frontend/tests/boost-stats.test.ts.
 */
import type { ProductBoost } from "../../../frontApisRoute/boosts";

const DAY = 24 * 60 * 60 * 1000;
/** The most adverts the server sends in one list. */
const LIST_LIMIT = 100;
export const REVENUE_DAYS = 30;
export const EXPIRING_DAYS = 3;

export interface BoostStats {
  /** Paid in the last 30 days, and in the 30 days before those. null: the lists don't reach back far enough to be sure. */
  revenue: { now: number; before: number } | null;
  running: { products: number; stores: number };
  /** waiting: the seller hasn't approved the payment yet. toCheck: GreenFarm must look at it. */
  payments: { waiting: number; toCheck: number };
  expiring: number;
  /** The list is full, so older adverts may be missing from the counts. */
  onlyLatest: boolean;
}

/** @param deleted null when that list couldn't be loaded. */
export function boostStats(adverts: ProductBoost[], deleted: ProductBoost[] | null, now: number): BoostStats {
  const isFull = (list: ProductBoost[]) => list.length >= LIST_LIMIT;
  const daysAgo = (days: number) => now - days * DAY;
  /** Whether nothing of the last 60 days can be missing. The lists are newest first; an advert is paid after it is made. */
  const reachesBack = (list: ProductBoost[]) => !isFull(list) || Date.parse(list.at(-1)!.createdAt) < daysAgo(2 * REVENUE_DAYS);

  /** What was paid after `from`, up to `to`. */
  const paidBetween = (from: number, to: number) => {
    const paid = [...adverts, ...(deleted ?? [])].filter(({ payment }) => {
      const at = payment.paidAt ? Date.parse(payment.paidAt) : 0;
      return at > from && at <= to;
    });
    return Math.round(paid.reduce((sum, advert) => sum + advert.package.price, 0) * 100) / 100;
  };
  const running = adverts.filter((advert) => advert.status === "active" && !!advert.endsAt && Date.parse(advert.endsAt) > now);
  const count = (list: ProductBoost[], test: (advert: ProductBoost) => boolean) => list.filter(test).length;

  return {
    revenue: deleted && reachesBack(adverts) && reachesBack(deleted)
      ? { now: paidBetween(daysAgo(REVENUE_DAYS), now), before: paidBetween(daysAgo(2 * REVENUE_DAYS), daysAgo(REVENUE_DAYS)) }
      : null,
    running: { products: count(running, (advert) => advert.kind === "product"), stores: count(running, (advert) => advert.kind === "store") },
    payments: { waiting: count(adverts, (advert) => advert.status === "awaiting-payment"), toCheck: count(adverts, (advert) => advert.status === "problem") },
    expiring: count(running, (advert) => Date.parse(advert.endsAt!) <= now + EXPIRING_DAYS * DAY),
    onlyLatest: isFull(adverts),
  };
}
