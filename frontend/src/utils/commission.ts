/**
 * Percentages on screen: GreenFarm's part of a seller's price, and tax. Module: utils. Pure functions.
 * The server works out the real figures when an order is placed (backend/services/commission.ts); these follow the same
 * rules. Which percentage counts for a price: commissionRanges.ts, and sellerCommission.ts for a seller.
 */

/** What a price leaves the seller and GreenFarm, to the pesewa, rounded as the server rounds it. */
export function split(price: number, rate: number) {
  const pesewas = Math.round(price * 100);
  const commission = Math.round(pesewas * Math.round(rate * 100) / 10_000);
  return { commission: commission / 100, receive: (pesewas - commission) / 100 };
}

/** 7.5 becomes "7.5%", 10 becomes "10%". */
export const percentText = (rate: number) => `${Number(rate.toFixed(2))}%`;
/** "Tax (12.5%)" from the pricing rules' fraction, or just "Tax" while it isn't known. */
export const taxLabel = (fraction: number | undefined) => (fraction === undefined ? "Tax" : `Tax (${percentText(fraction * 100)})`);

/** A typed percentage, or null when it isn't one from 0 to `max` with at most two decimals. */
export function readPercent(text: string, max: number) {
  const value = Number(text);
  return text.trim() !== "" && Number.isFinite(value) && value >= 0 && value <= max && Math.round(value * 100) / 100 === value ? value : null;
}
