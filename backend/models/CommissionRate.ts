/**
 * The percentage GreenFarm keeps from a seller's price. Module: finance.
 * One document for each place a percentage is set: the normal one (_id "normal"), a main category ("category:<slug>")
 * or one product ("product:<id>"), where each size can also have its own. Which one counts for an order line is decided
 * in services/commission.ts. Only the Super Admin writes these (controllers/financeController.ts).
 * Each place, and each size, can also have price ranges with their own percentage (`bands`, models/commissionBands.ts).
 * A range that holds the price counts before the place's one percentage.
 *
 * 0 is a real percentage: GreenFarm takes nothing. "Not set" is null (or no document), and then the next one counts.
 * An increase waits: sellers were promised notice, so it is kept in `next` with the day it starts, and the percentage above
 * it counts until then. Nothing has to run on that day; readers compare the date (services/commission.ts ruleAt).
 * The last changes are kept in `history`, newest last: what was saved, who by, when it starts and the reason they gave.
 * Placed orders keep the percentage they were placed with (Order.items.commissionRate).
 */
import mongoose, { type InferSchemaType } from 'mongoose';
import { bandsField } from './commissionBands.js';
import { HISTORY_KEPT } from './DeliveryRate.js';
import { MAX_COMMISSION, percent } from './FinanceSettings.js';
import { MAX_OPTIONS } from './productOptions.js';

export const COMMISSION_SCOPES = ['normal', 'category', 'product'] as const;
const size = new mongoose.Schema({
  // The selling option's ID; a product without saved options uses the product's own ID, as orders do.
  variant: { type: mongoose.Schema.Types.ObjectId, required: true },
  // Null when the size has only price ranges. A size with neither isn't saved: it has no percentage of its own.
  rate: { ...percent(MAX_COMMISSION), default: null, required: function (this: { bands?: unknown[] | null }) { return !this.bands?.length; } },
  bands: bandsField,
}, { _id: false });
const values = {
  rate: { ...percent(MAX_COMMISSION), default: null },
  bands: bandsField,
  sizes: { type: [size], default: [], validate: (sizes: unknown[]) => sizes.length <= MAX_OPTIONS },
} as const;

const planned = { ...values, from: { type: Date, required: true } } as const;
const change = new mongoose.Schema({
  ...values, from: Date, reason: { type: String, trim: true, maxlength: 300 },
  by: { type: String, required: true, maxlength: 254 }, at: { type: Date, default: Date.now },
}, { _id: false });

const schema = new mongoose.Schema({
  _id: { type: String, required: true, maxlength: 80 },
  scope: { type: String, enum: COMMISSION_SCOPES, required: true, immutable: true },
  category: { type: String, maxlength: 60, immutable: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', immutable: true },
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', immutable: true },
  ...values,
  /** The whole percentage and sizes that replace the ones above from `from` on. */
  next: { type: new mongoose.Schema(planned, { _id: false }), default: undefined },
  updatedBy: { type: String, required: true, maxlength: 254 },
  history: { type: [change],
    default: [], validate: (entries: unknown[]) => entries.length <= HISTORY_KEPT },
}, { timestamps: true, optimisticConcurrency: true });

// The Percentages page: products with their own percentage, last changed first.
schema.index({ scope: 1, updatedAt: -1 });

export const rateKey = {
  normal: 'normal',
  category: (slug: string) => `category:${slug}`,
  product: (id: unknown) => `product:${String(id)}`,
};
export type CommissionRateFields = InferSchemaType<typeof schema>;
export default mongoose.model('CommissionRate', schema);
