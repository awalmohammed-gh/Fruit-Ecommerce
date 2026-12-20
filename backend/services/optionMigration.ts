/**
 * Gives every older product a saved selling option made from its own unit, price and stock.
 * Module: catalogue maintenance. Dependencies: models/Product.ts, models/productOptions.ts (readSize, optionsOf).
 * Interactions: run only by the operator script scripts/migrateSellingOptions.ts (never by a request), and by tests.
 *
 * What it does, and nothing more:
 * - a product whose unit states a size ("500g", "1.5L", "12pcs") gets one option with that unit, size, price and stock.
 *   The option's ID is the product's ID, so carts, orders and links that name the product keep working unchanged;
 * - a product whose unit states none ("Cup") is listed for review and left alone: only its seller knows what it is.
 *   It keeps selling exactly as before until someone chooses its selling unit in the product form.
 * Names, descriptions, prices, stock, review state and "last updated" are never changed, and orders are never touched.
 *
 * The store doesn't depend on it: products without a saved option are sold through the implied one (optionsOf). Running
 * it twice is safe, because products that already have options are not in the plan.
 *
 * Integrity: the change runs in one transaction, and a product only changes while its unit, price and stock are still
 * what the plan read, so an order placed in between stops the run with nothing written. The totals are compared
 * before it commits.
 * Security / vendor isolation: an operator tool with full database access; nothing a seller wrote is altered.
 */
import mongoose, { type ClientSession } from 'mongoose';
import type { MeasurementUnit } from '../config/sellingUnits.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import Product from '../models/Product.js';
import { discountFor, readSize } from '../models/productOptions.js';

export interface PlannedOption {
  id: string; name: string; seller: string | null; unit: string; price: number; originalPrice: number; stock: number;
  sellingUnit: string; packageQuantity: number; measurementUnit: MeasurementUnit;
}
export interface OptionPlan {
  options: PlannedOption[];
  /** Products whose unit doesn't say what one is: they need a person to choose. */
  review: { id: string; name: string; seller: string | null; unit: string }[];
  /** Products that already have saved options. */
  done: number;
}
/** Totals that must be the same before and after. */
export interface StockTotals { products: number; stock: number; value: number }
export interface OptionRecord extends OptionPlan { database: string; appliedAt: string; before: StockTotals; after: StockTotals }

const withoutOptions = { 'variants.0': { $exists: false } } as const;

/** Works out the change without writing anything. Reads every product's name, unit, price and stock. */
export async function planOptions(): Promise<OptionPlan> {
  const [products, done] = await Promise.all([
    Product.find(withoutOptions).select('name unit price originalPrice stock vendorId').sort({ name: 1 }).lean(),
    Product.countDocuments({ 'variants.0': { $exists: true } }),
  ]);
  const plan: OptionPlan = { options: [], review: [], done };
  for (const product of products) {
    const seller = product.vendorId && !product.vendorId.equals(GREENFARM_VENDOR_ID) ? String(product.vendorId) : null;
    const shown = { id: String(product._id), name: product.name, seller, unit: product.unit };
    const size = readSize(product.unit);
    if (size) plan.options.push({ ...shown, price: product.price, originalPrice: product.originalPrice ?? product.price, stock: product.stock, ...size });
    else plan.review.push(shown);
  }
  return plan;
}

async function totals(session: ClientSession): Promise<StockTotals> {
  const [sums] = await Product.aggregate<StockTotals>([
    // What shoppers are sold from: the options when there are any, the product's own stock otherwise.
    { $project: { sold: { $cond: [{ $gt: [{ $size: { $ifNull: ['$variants', []] } }, 0] }, '$variants', [{ stock: '$stock', price: '$price' }]] } } },
    { $project: { stock: { $sum: '$sold.stock' }, value: { $sum: { $map: { input: '$sold', as: 'option', in: { $multiply: ['$$option.stock', '$$option.price'] } } } } } },
    { $group: { _id: null, products: { $sum: 1 }, stock: { $sum: '$stock' }, value: { $sum: '$value' } } },
    { $project: { _id: 0, products: 1, stock: 1, value: { $round: ['$value', 2] } } },
  ]).session(session);
  return sums ?? { products: 0, stock: 0, value: 0 };
}

/**
 * Applies a plan in one transaction and checks the totals. Call planOptions first, show it, then apply that same plan.
 * @returns the record of what changed (save it: restoreOptions needs it).
 * @throws when a product changed since the plan was made, or the totals differ; nothing is written then.
 */
export async function applyOptionPlan(plan: OptionPlan): Promise<OptionRecord> {
  let before!: StockTotals, after!: StockTotals;
  await mongoose.connection.transaction(async (session) => {
    before = await totals(session);
    for (const item of plan.options) {
      const result = await Product.updateOne(
        { _id: item.id, unit: item.unit, price: item.price, stock: item.stock, ...withoutOptions },
        { $set: { variants: [{
          _id: item.id, label: item.unit, sellingUnit: item.sellingUnit, packageQuantity: item.packageQuantity, measurementUnit: item.measurementUnit,
          approximate: false, price: item.price, originalPrice: item.originalPrice, discount: discountFor(item.price, item.originalPrice), stock: item.stock, isActive: true,
        }] } },
        { session, timestamps: false, runValidators: true },
      );
      if (!result.modifiedCount) throw new Error(`${item.name} (${item.id}) changed since the plan was made. Run it again.`);
    }
    after = await totals(session);
    if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error(`The totals would change from ${JSON.stringify(before)} to ${JSON.stringify(after)}. Nothing was changed.`);
  });
  return { ...plan, database: mongoose.connection.name, appliedAt: new Date().toISOString(), before, after };
}

/**
 * Undoes an applied change: products that still have just the one option it gave them go back to having none. Their
 * unit, price and stock already carry any sales and edits since (the product's fields follow its options), so
 * nothing is lost. A product that has been given more options since is left as it is and reported.
 * @returns how many went back, and the names of those left alone. @throws when the record is for another database.
 */
export async function restoreOptions(record: OptionRecord) {
  if (record.database !== mongoose.connection.name) throw new Error(`The record is for ${record.database}, but this is ${mongoose.connection.name}.`);
  let restored = 0;
  let kept: string[] = [];
  await mongoose.connection.transaction(async (session) => {
    restored = 0; kept = [];
    for (const item of record.options) {
      const result = await Product.updateOne({ _id: item.id, variants: { $size: 1 } }, { $unset: { variants: 1 } }, { session, timestamps: false });
      if (result.modifiedCount) restored += 1;
      else if (await Product.exists({ _id: item.id, 'variants.1': { $exists: true } }).session(session)) kept.push(item.name);
    }
  });
  return { restored, kept };
}
