/**
 * Words for a store's followers and seller scores (backend services/vendorStanding.ts works the numbers out).
 * Module: following stores and seller scores; used by components/vendor/SellerScores.tsx, FollowButton.tsx,
 * SellerPerformance.tsx, components/product/SellerCard.tsx, components/vendor/StoreCover.tsx and pages/seller/SellerOverview.tsx.
 */

const whole = new Intl.NumberFormat("en-GH");
const short = new Intl.NumberFormat("en-GH", { notation: "compact", maximumFractionDigits: 1 });

/** "240", "1,240", and from ten thousand the short form, "12.4K". */
export function followerNumber(count: number) {
  return count >= 10_000 ? short.format(count) : whole.format(count);
}

/** "1 follower", "240 followers", "12.4K followers". */
export function followersText(count: number) {
  return `${followerNumber(count)} ${count === 1 ? "follower" : "followers"}`;
}

/** The plain word for a 0 to 100 score. */
export function scoreWord(score: number) {
  if (score >= 90) return "Excellent";
  if (score >= 80) return "Very good";
  if (score >= 65) return "Good";
  if (score >= 50) return "Fair";
  return "Needs work";
}

/** The plain word for a cancellation rate, where lower is better. */
export function cancellationWord(rate: number) {
  return scoreWord(cancellationScore(rate));
}

/** A cancellation rate as a 0 to 100 score, so it takes the same words and tones: up to 2% is excellent, over 20% needs work. */
export function cancellationScore(rate: number) {
  if (rate <= 2) return 100;
  if (rate <= 5) return 85;
  if (rate <= 10) return 70;
  if (rate <= 20) return 55;
  return 30;
}

/** The tone a score is shown in: good (green), fair (amber) or poor (red). Words always go with it. */
export function scoreTone(score: number): "good" | "fair" | "poor" {
  if (score >= 80) return "good";
  if (score >= 50) return "fair";
  return "poor";
}

/** "Ready within an hour", "Ready in about 3 hours", "Ready in about 2 days". */
export function readyText(hours: number) {
  if (hours <= 1) return "Ready within an hour";
  if (hours < 36) return `Ready in about ${Math.round(hours)} hours`;
  return `Ready in about ${Math.round(hours / 24)} days`;
}

/** The explanation shown under "How is this worked out?", in the order the figures appear. */
export const STANDING_EXPLAINED = [
  ["Seller score", "The average of quality, customer rating and shipping speed."],
  ["Quality", "Of the store's orders in the last 90 days, the share delivered without a refund. Orders the store cancelled, or didn't confirm in time, count against it. Orders cancelled by the customer or GreenFarm don't count."],
  ["Customer rating", "The average stars shoppers gave the store's products."],
  ["Shipping speed", "The usual time from an order being placed to the store having it packed and ready for the rider. Pre-orders aren't counted."],
  ["Cancellation rate", "The share of the store's orders in the last 90 days that the store cancelled, or didn't confirm in time. Lower is better. It already counts towards quality, so it isn't added to the seller score again."],
  ["New sellers", "A store needs 5 finished orders in 90 days before it gets scores, so one order can't decide them."],
] as const;
