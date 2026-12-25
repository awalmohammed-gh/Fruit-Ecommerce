/**
 * The running boosts on the seller's Home page: when one is about to end.
 * Module: promotions; used by pages/seller/BoostPromo.tsx (tests/boost-promo.test.ts).
 */
const DAY = 24 * 60 * 60 * 1000;
/** Less than a day left. */
export const endsSoon = (endsAt: string, now: number) => new Date(endsAt).getTime() - now < DAY;
