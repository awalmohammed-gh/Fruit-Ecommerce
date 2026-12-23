/**
 * The boost card on the seller's Home page: whether its invitation was closed, and when a boost is about to end.
 * Module: promotions; pure functions, used by pages/seller/BoostPromo.tsx (tests/boost-promo.test.ts).
 */
const DAY = 24 * 60 * 60 * 1000;
/** Closing the invitation hides it for this long, for this business on this device. */
export const HIDE_DAYS = 14;
export const hideKey = (slug: string) => `greenfarm:boost-card-hidden:${slug}`;

/** saved: when it was closed, as saved in the browser. Anything unreadable, or a time still to come, doesn't hide it. */
export function inviteHidden(saved: string | null, now: number): boolean {
  const closed = Number(saved);
  return !!saved && Number.isFinite(closed) && closed <= now && now - closed < HIDE_DAYS * DAY;
}

/** Less than a day left. */
export const endsSoon = (endsAt: string, now: number) => new Date(endsAt).getTime() - now < DAY;
