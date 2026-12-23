/**
 * Finds a trusted seller's change that would lower GreenFarm's percentage, so it is reviewed before it goes live.
 * Module: finance and catalogue. Used by controllers/productController.ts (create, update).
 *
 * A trusted seller's listings skip review. Without this they could leave a percentage set for one product or size by
 * moving the product to a cheaper category, selling a slightly different size, or adding the product again.
 * Each size of the changed product is compared, at its new price, with what the change leaves behind:
 * - the old category, when the category changed;
 * - the sizes with their own percentage, for a size that is new or was changed;
 * - the seller's other products with the same name and their own percentage, for a new product or a new name.
 * Both sides use the same price, so a change of price alone is never a reason: price ranges are meant for that.
 * An announced increase counts too, or a product could be moved in the days before it starts.
 */
import type { ClientSession, Types } from 'mongoose';
import { vendorData } from '../config/vendorOwnership.js';
import Product from '../models/Product.js';
import { optionIdentity, optionsOf, type ProductOption } from '../models/productOptions.js';
import { pesewas, placeSays, plannedDays, rateFor, rateRows, sheetAt, type RateSheet } from './commission.js';
import { commissionOn, financeSettings } from './finance.js';
import type { ListingDocument } from './variants.js';

/** The listing before the change: its category and its sizes. */
export interface ListingBefore { category: string; options: readonly ProductOption[] }

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The seller's other products with this name, whatever their capitals and spaces. Archived ones too: they are easy to replace. */
const sameName = (vendorId: Types.ObjectId, product: ListingDocument, session: ClientSession | null) =>
  Product.find(vendorData(vendorId).where({ _id: { $ne: product._id }, name: { $regex: `^\\s*${product.name.trim().split(/\s+/).map(escapeRegex).join('\\s+')}\\s*$`, $options: 'i' } }, true))
    .select('name category unit price stock variants').limit(20).session(session).lean();

/**
 * Why this change has to be reviewed, in words for the seller and GreenFarm, or null when it lowers nothing.
 * `product` holds the change and isn't saved yet; `before` is null for a new product.
 * Reads: nothing for a change that can't matter; else the finance settings, the percentages and products with that name.
 */
export async function commissionDrop(vendorId: Types.ObjectId, product: ListingDocument, before: ListingBefore | null, session: ClientSession | null): Promise<string | null> {
  const options = optionsOf(product);
  const old = new Map(before?.options.map((option) => [String(option._id), optionIdentity(option)]));
  const resized = before ? options.filter((option) => old.get(String(option._id)) !== optionIdentity(option)) : [];
  const moved = before && before.category !== product.category ? { _id: product._id, category: before.category } : null;
  const named = !before || product.isModified('name');
  if (!moved && !resized.length && !named) return null;
  const settings = await financeSettings(session);
  if (!settings.commissionStartsAt) return null;

  const others = named ? await sameName(vendorId, product, session) : [];
  const rows = await rateRows([product, ...(moved ? [moved] : []), ...others], session);
  /** The highest percentage this size would have had without the change. */
  const without = (sheet: RateSheet, option: ProductOption, price: number) => Math.max(0,
    ...(moved ? [rateFor(sheet, moved, option._id, price).rate] : []),
    ...(resized.includes(option) ? [...sheet.products.get(String(product._id))?.sizes.values() ?? []].map((size) => placeSays(size, price)?.rate ?? 0) : []),
    ...others.filter((other) => sheet.products.has(String(other._id))).flatMap((other) => optionsOf(other).map((size) => rateFor(sheet, other, size._id, price).rate)));

  const first = commissionOn(settings) ? new Date() : settings.commissionStartsAt;
  for (const at of [first, ...plannedDays(rows, first)]) {
    const sheet = sheetAt(rows, at);
    for (const option of options) {
      const price = pesewas(option.price), was = without(sheet, option, price), { rate } = rateFor(sheet, product, option._id, price);
      if (rate < was) return `This would lower GreenFarm's percentage for ${option.label} from ${was}% to ${rate}%${at > new Date() ? ` (from ${at.toISOString().slice(0, 10)})` : ''}, so GreenFarm checks it first.`;
    }
  }
  return null;
}
