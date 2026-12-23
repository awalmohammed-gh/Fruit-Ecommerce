/**
 * Price ranges for GreenFarm's percentage: "from GH₵50 to below GH₵150, 4%". Module: finance.
 *
 * Purpose: the range schema embedded in models/CommissionRate.ts, and the pure rules about ranges that the model and
 * services/commission.ts share. No database access here.
 *
 * Rules:
 * - Prices are whole pesewas (5000 is GH₵50.00), so a price on an edge is never misread through decimals.
 * - `from` is in the range and `below` is not: GH₵50.00 belongs to "from 50", never to "below 50". No `below`: no end.
 * - Ranges are kept lowest first and never overlap, so at most one holds a price. A gap between them is allowed: there
 *   the place's own percentage counts, or the more general one (services/commission.ts rateFor).
 * - The price is what one unit of the size costs the customer, whatever quantity they buy.
 */
import mongoose from 'mongoose';
import { MAX_COMMISSION, isPercent, percent } from './FinanceSettings.js';

/** The most ranges one place (the normal one, a category, a product or a size) can have. */
export const MAX_BANDS = 10;

export interface CommissionBand {
  /** The lowest price in the range, in pesewas. */
  from: number;
  /** The first price above the range, in pesewas; null when it has no end. */
  below?: number | null;
  rate: number;
}

const isPesewas = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const cedis = (pesewas: number) => `GH₵${(pesewas / 100).toFixed(2)}`;

/** The range as people read it: "GH₵50.00 to below GH₵150.00" or "GH₵500.00 and above". */
export const bandText = ({ from, below }: Pick<CommissionBand, 'from' | 'below'>) =>
  below == null ? `${cedis(from)} and above` : `${cedis(from)} to below ${cedis(below)}`;

/** What is wrong with a list of ranges, in words for the Super Admin, or null when it can be saved. */
export function bandProblem(bands: readonly CommissionBand[]): string | null {
  if (bands.length > MAX_BANDS) return `Use at most ${MAX_BANDS} price ranges`;
  for (const [index, band] of bands.entries()) {
    if (!isPesewas(band.from) || (band.below != null && !isPesewas(band.below))) return 'Enter prices from GH₵0.00, with at most two decimals';
    if (band.below != null && band.below <= band.from) return `The end of a price range must be higher than its start (${cedis(band.from)})`;
    if (!isPercent(band.rate, MAX_COMMISSION)) return `Enter a percentage from 0 to ${MAX_COMMISSION}% for ${bandText(band)}, with at most two decimals`;
    const before = bands[index - 1];
    if (!before) continue;
    if (band.from < before.from) return 'Put the price ranges in order, lowest first';
    if (before.below == null || band.from < before.below) return `These price ranges overlap: ${bandText(before)}, and ${bandText(band)}`;
  }
  return null;
}

/** The range that holds a price in pesewas, if one does. */
export const bandFor = <T extends CommissionBand>(bands: readonly T[], price: number) =>
  bands.find((band) => band.from <= price && (band.below == null || price < band.below));

const bandSchema = new mongoose.Schema({
  from: { type: Number, required: true },
  below: { type: Number, default: null },
  rate: { ...percent(MAX_COMMISSION), required: true },
}, { _id: false });

/** The `bands` field of a place. Left out when it has none, so percentages saved before ranges existed stay as they are. */
export const bandsField = {
  type: [bandSchema], default: undefined,
  validate: { validator: (bands: CommissionBand[] | null) => !bands || !bandProblem(bands), message: ({ value }: { value: CommissionBand[] }) => bandProblem(value) ?? '' },
} as const;
