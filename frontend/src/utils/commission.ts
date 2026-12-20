/**
 * Percentages on screen: GreenFarm's part of a seller's price, and tax. Module: utils. Pure functions.
 * The server works out the real figures when an order is placed (backend/services/commission.ts); these follow the same
 * rules so a seller sees what they will receive while typing a price.
 */

interface RateSet {
  normal: number | null;
  categories: Record<string, number>;
  product: { rate: number | null; sizes: Record<string, number> } | null;
}
/** The percentages that count for one seller (GET /vendors/:slug/commission). Rates are 0 to 50; null means not set. */
export interface CommissionInfo extends RateSet {
  /** Orders placed now carry the percentage. */
  on: boolean;
  /** When it starts or started; null when GreenFarm keeps nothing. */
  startsAt: string | null;
  /** The percentages from each day an announced increase starts, soonest first. */
  upcoming: (RateSet & { from: string })[];
}

/** The percentage for one size: its own, its product's, its category's, the normal one, else 0. 0 is a real percentage. */
export function commissionRate(info: RateSet, category: string, size: string | null) {
  return (size !== null ? info.product?.sizes[size] : undefined) ?? info.product?.rate ?? info.categories[category] ?? info.normal ?? 0;
}

/** The next announced change of a size's percentage, or null when nothing changes for it. */
export function nextCommission(info: CommissionInfo, category: string, size: string | null) {
  const now = commissionRate(info, category, size);
  const change = info.upcoming.find((set) => commissionRate(set, category, size) !== now);
  return change ? { from: change.from, rate: commissionRate(change, category, size) } : null;
}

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
