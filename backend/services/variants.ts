/**
 * Selling options inside a product: saving them, and finding products by an option's stock.
 *
 * Module: catalogue. Used by controllers/productController.ts (create, update, lists, figures),
 * controllers/vendorOverviewController.ts and services/orders.ts. The rules about one option are in
 * models/productOptions.ts; the request is read by middleware/validate.ts (productOptions).
 *
 * Integrity: applyOptions only changes the product in memory. The caller reads the product and saves it inside one
 * transaction, so an order that takes stock at the same moment makes MongoDB retry the save on the new figures.
 * A stock figure sent with `expectedStock` is refused (409) when the stock has changed since the form was opened.
 * Availability and pre-orders: services/preorders.ts (applyAvailability). An option on pre-order or marked unavailable is
 * never "out of stock" or "low": nobody has to restock it.
 * Vendor isolation: the caller has already found the product inside the signed-in seller's scope, and an option is only
 * ever looked up inside that product.
 */
import mongoose, { type QueryFilter } from 'mongoose';
import type { SizeName } from '../config/productTypes.js';
import { measuredUnits, type MeasurementUnit, type SellingUnitFields } from '../config/sellingUnits.js';
import { HttpError } from '../middleware/errors.js';
import type { Availability } from '../models/preorderOptions.js';
import { applyAvailability, plainPreorder, type PreorderInput } from './preorders.js';
import type Product from '../models/Product.js';
import type { ProductDocument } from '../models/Product.js';
import {
  MAX_OPTIONS, hasOptions, optionIdentity, optionsOf, suggestedLabel, type ProductOption, type SoldProduct,
} from '../models/productOptions.js';

/** One option as a form sends it. With `_id`, only the fields sent change; without, a new option is added. */
export interface OptionInput {
  _id?: string;
  label?: string;
  sellingUnit?: string;
  packageQuantity?: number | null;
  measurementUnit?: MeasurementUnit | null;
  approximate?: boolean;
  itemCount?: number | null;
  itemUnit?: string | null;
  sizeName?: SizeName | null;
  price?: number;
  originalPrice?: number | null;
  stock?: number;
  /** The stock the form was opened with, sent with `stock`. */
  expectedStock?: number;
  sku?: string | null;
  isActive?: boolean;
  availability?: Availability;
  preorder?: PreorderInput;
}

/** The 409 for a stock figure typed over one that has since changed (an order came in). */
export const stockChanged = (name: string, stock: number) => new HttpError(409,
  `The stock of ${name} changed to ${stock} while you were editing. Check it and save again.`, { code: 'stock_changed', stock });

/**
 * Resolves the "was" price that goes with a new selling price. Leaving originalPrice out of an update keeps a running
 * sale; something that wasn't on sale stays that way when it's repriced.
 */
export function originalPriceFor(price: number, requested: number | null | undefined, current?: { price: number; originalPrice?: number | null }) {
  let originalPrice = requested ?? price;
  if (requested === undefined && current && (current.originalPrice ?? 0) > current.price) originalPrice = current.originalPrice!;
  if (originalPrice < price) throw new HttpError(400, "The original price can't be lower than the selling price");
  return originalPrice;
}

/**
 * Checks what a pack holds: a number and a thing together, and a thing that is a selling unit or what this product itself
 * is called (`noun`, from its type). Text saved before passes, so a type that changes never blocks a price edit.
 */
function checkItems(option: ProductOption, unit: SellingUnitFields, units: ReadonlyMap<string, SellingUnitFields>, noun: string | undefined, saved: string | null | undefined) {
  const { itemCount, itemUnit } = option;
  if (!itemCount && !itemUnit) return;
  const name = unit.name.toLowerCase();
  if (measuredUnits[unit.code]) throw new HttpError(400, `Something sold by the ${name} can't hold separate items. Choose a pack, carton or other container.`);
  if (!itemCount) throw new HttpError(400, `Enter how many are in the ${name}`);
  if (!itemUnit) throw new HttpError(400, `Choose what the ${name} holds`);
  const known = itemUnit === noun || itemUnit === saved || itemUnit === 'piece' || (units.get(itemUnit)?.isActive && !measuredUnits[itemUnit]);
  if (!known) throw new HttpError(400, `Choose what the ${name} holds from the list`);
  if (option.measurementUnit === 'pieces') throw new HttpError(400, `The number of items already says how many are in the ${name}. Give the size of each in kg, g, litres or ml, or leave it empty.`);
}

/** Checks the unit and size together and fills in what follows from the unit. @throws 400 naming what to fix. */
function checkSize(option: ProductOption, unit: SellingUnitFields) {
  const measured = measuredUnits[unit.code];
  if (measured && unit.code !== 'piece' && option.sizeName) throw new HttpError(400, `Small, medium and large can't be used for something sold by the ${unit.name.toLowerCase()}`);
  if (measured) {
    if (!option.packageQuantity) throw new HttpError(400, `Enter how many ${unit.name.toLowerCase()}s are in one`);
    option.measurementUnit = measured;
    option.approximate = false;
  } else if (!option.packageQuantity !== !option.measurementUnit) {
    throw new HttpError(400, option.packageQuantity
      ? `Choose what the size of the ${unit.name.toLowerCase()} is measured in` : `Enter the size of the ${unit.name.toLowerCase()}, or leave its measurement empty`);
  }
  if (!option.packageQuantity) option.approximate = false;
  if (option.measurementUnit === 'pieces' && !Number.isInteger(option.packageQuantity))
    throw new HttpError(400, 'A number of pieces must be a whole number');
}

/** A product as read or created through its model. */
export type ListingDocument = InstanceType<typeof Product>;

const sizeFields = ['sellingUnit', 'packageQuantity', 'measurementUnit', 'approximate', 'itemCount', 'itemUnit', 'sizeName', 'label'] as const;

/**
 * Applies a form's options to a product document (not saved yet). Options the form leaves out stay as they are; none
 * is ever removed. `units` is every selling unit by code: a newly chosen unit must be switched on, while an option
 * keeps a unit that was switched off after it was chosen. `noun` is what one of the product is called ("egg"), from its type;
 * whether the options suit that type is checked afterwards (services/productTypes.ts checkOptionsForType).
 * @returns whether anything shoppers read changed (an option added, or its label, unit or size), which sends an
 *   independent seller's listing back to review. Price and stock changes don't.
 * @throws 400 for a bad unit, size, price, duplicate or too many options; 404 for an option of another product;
 *   409 when the stock changed since the form was opened.
 */
export function applyOptions(product: ListingDocument, inputs: readonly OptionInput[], units: ReadonlyMap<string, SellingUnitFields>, noun?: string): boolean {
  const saved = hasOptions(product);
  const only = inputs[0];
  // A quick price or stock change on a product that has no saved options yet: no need to ask for its unit.
  if (!product.isNew && !saved && inputs.length === 1 && only?._id === String(product._id) && sizeFields.every((key) => only[key] === undefined)
    && only.sku === undefined && only.isActive !== false && (only.availability ?? 'in-stock') === 'in-stock') {
    if (only.expectedStock !== undefined && only.stock !== undefined && only.expectedStock !== product.stock) throw stockChanged(product.name, product.stock);
    const price = only.price ?? product.price;
    product.originalPrice = originalPriceFor(price, only.originalPrice, product);
    product.price = price;
    if (only.stock !== undefined) product.stock = only.stock;
    return false;
  }
  const options: ProductOption[] = product.isNew ? [] : optionsOf(product).map((option) => ({
    _id: option._id, label: option.label, sellingUnit: option.sellingUnit, packageQuantity: option.packageQuantity ?? null, measurementUnit: option.measurementUnit ?? null,
    approximate: option.approximate ?? false, itemCount: option.itemCount ?? null, itemUnit: option.itemUnit ?? null, sizeName: option.sizeName ?? null, price: option.price, originalPrice: option.originalPrice ?? null, stock: option.stock, sku: option.sku ?? null, isActive: option.isActive !== false,
    availability: option.availability ?? null, preorder: option.preorder ? plainPreorder(option.preorder) : null,
  }));
  const textOf = (option: ProductOption) => JSON.stringify([option.label, option.preorder?.note ?? '', ...(saved ? [option.sellingUnit, option.packageQuantity ?? null, option.measurementUnit ?? null, !!option.approximate, option.itemCount ?? null, option.itemUnit ?? null, option.sizeName ?? null] : [])]);
  const before = new Map(options.map((option) => [String(option._id), textOf(option)]));
  for (const input of inputs) {
    let option = input._id ? options.find((entry) => String(entry._id) === input._id!.toLowerCase()) : undefined;
    if (input._id && !option) throw new HttpError(404, 'That selling option is not part of this product. Reload the page and try again.');
    const current = option && { price: option.price, originalPrice: option.originalPrice ?? null };
    if (!option) {
      if (!input.sellingUnit) throw new HttpError(400, 'Choose a selling unit for each option');
      if (input.price === undefined) throw new HttpError(400, 'Enter a price for each option');
      // The first option carries the product's own ID (see models/productOptions.ts).
      option = { _id: options.length ? new mongoose.Types.ObjectId() : product._id, label: '', sellingUnit: '', price: input.price, stock: 0, isActive: true };
      options.push(option);
    }
    const unitCode = input.sellingUnit ?? option.sellingUnit;
    const unit = units.get(unitCode);
    if (!unitCode || !unit) throw new HttpError(400, 'Choose a selling unit from the list');
    if (unitCode !== option.sellingUnit && !unit.isActive) throw new HttpError(400, `"${unit.name}" can't be used for new options any more. Choose another selling unit.`);
    if (input.stock !== undefined) {
      if (current && input.expectedStock !== undefined && input.expectedStock !== option.stock) throw stockChanged(`${product.name} (${option.label})`, option.stock);
      option.stock = input.stock;
    }
    option.sellingUnit = unitCode;
    if (input.packageQuantity !== undefined) option.packageQuantity = input.packageQuantity;
    if (input.measurementUnit !== undefined) option.measurementUnit = input.measurementUnit;
    if (input.approximate !== undefined) option.approximate = input.approximate;
    const savedItem = option.itemUnit;
    if (input.itemCount !== undefined) option.itemCount = input.itemCount;
    if (input.itemUnit !== undefined) option.itemUnit = input.itemUnit;
    if (input.sizeName !== undefined) option.sizeName = input.sizeName;
    checkItems(option, unit, units, noun, savedItem);
    checkSize(option, unit);
    if (input.label !== undefined || !option.label) option.label = input.label || suggestedLabel(unit, option.packageQuantity, option.measurementUnit, option.approximate, {
      itemCount: option.itemCount, itemName: option.itemUnit && (units.get(option.itemUnit)?.name.toLowerCase() ?? option.itemUnit), sizeName: option.sizeName, noun: noun && units.has(noun) ? undefined : noun,
    });
    if (input.price !== undefined) option.price = input.price;
    option.originalPrice = originalPriceFor(option.price, input.originalPrice, current);
    if (input.sku !== undefined) option.sku = input.sku;
    if (input.isActive !== undefined) option.isActive = input.isActive;
    applyAvailability(option, input);
  }
  if (options.length > MAX_OPTIONS) throw new HttpError(400, `A product can have up to ${MAX_OPTIONS} selling options, including ones switched off. Reuse one that is off.`);
  if (!options.some((option) => option.isActive)) throw new HttpError(400, 'Keep at least one selling option on. To stop selling the product, archive it or set its stock to 0.');
  const seen = new Map<string, ProductOption>();
  const skus = new Set<string>();
  for (const option of options) {
    const identity = optionIdentity(option);
    const twin = seen.get(identity);
    if (twin) throw new HttpError(400, twin.isActive && option.isActive
      ? `"${option.label}" is the same selling option as "${twin.label}". Change its unit or size.`
      : `You already have the option "${(twin.isActive ? option : twin).label}", but it is switched off. Switch it back on instead of adding it again.`);
    seen.set(identity, option);
    const sku = option.sku?.toLowerCase();
    if (sku && skus.has(sku)) throw new HttpError(400, `Two options use the SKU "${option.sku}". Give each option its own.`);
    if (sku) skus.add(sku);
  }
  // Empty optional fields are left out of the record instead of being stored as null.
  product.set('variants', options.map((option) => Object.fromEntries(Object.entries(option).filter(([, value]) => value !== null && value !== undefined && value !== ''))));
  return options.some((option) => before.get(String(option._id)) !== textOf(option));
}

/** A short record of price, stock and on/off changes for the activity logs: "5kg bag: stock 10 to 8, price 60 to 65". */
export function optionChanges(before: readonly ProductOption[], after: readonly ProductOption[]) {
  const old = new Map(before.map((option) => [String(option._id), option]));
  return after.flatMap((option) => {
    const was = old.get(String(option._id));
    if (!was) return [`${option.label}: added`];
    const parts = [
      was.price !== option.price && `price ${was.price} to ${option.price}`,
      was.stock !== option.stock && `stock ${was.stock} to ${option.stock}`,
      (was.availability ?? 'in-stock') !== (option.availability ?? 'in-stock') && `now ${option.availability === 'pre-order' ? 'on pre-order' : option.availability ?? 'in stock'}`,
      option.availability === 'pre-order' && was.preorder && option.preorder && was.preorder.limit !== option.preorder.limit && `pre-order limit ${was.preorder.limit} to ${option.preorder.limit}`,
      option.availability === 'pre-order' && !!was.preorder?.paused !== !!option.preorder?.paused && (option.preorder?.paused ? 'pre-orders stopped' : 'pre-orders taken again'),
      (was.isActive !== false) !== (option.isActive !== false) && (option.isActive !== false ? 'switched on' : 'switched off'),
    ].filter(Boolean);
    return parts.length ? [`${option.label}: ${parts.join(', ')}`] : [];
  }).join('; ').slice(0, 500);
}

/** Products where at least one option on sale has this stock (for the low-stock and out-of-stock lists). */
export function anyOptionStock(stock: { $gt?: number; $lt?: number; $lte?: number }): QueryFilter<ProductDocument> {
  return { $or: [{ variants: { $elemMatch: { isActive: true, availability: { $in: [null, 'in-stock'] }, stock } } }, { 'variants.0': { $exists: false }, stock }] };
}

/** Aggregation: the options sold from stock, as { stock, price }, whether or not the product has saved ones. */
const optionsOnSale = { $cond: [
  { $gt: [{ $size: { $ifNull: ['$variants', []] } }, 0] },
  { $filter: { input: '$variants', as: 'option', cond: { $and: [{ $ne: ['$$option.isActive', false] }, { $eq: [{ $ifNull: ['$$option.availability', 'in-stock'] }, 'in-stock'] }] } } },
  [{ stock: '$stock', price: '$price' }],
] };
const anyOption = (test: object) => ({ $anyElementTrue: [{ $map: { input: optionsOnSale, as: 'option', in: test } }] });
/** Aggregation tests that match anyOptionStock: some option on sale is out of stock, or below `threshold` but not out. */
export const someOptionOut = anyOption({ $lte: ['$$option.stock', 0] });
export const someOptionLow = (threshold: number) => anyOption({ $and: [{ $gt: ['$$option.stock', 0] }, { $lt: ['$$option.stock', threshold] }] });
/** Low or out: matches ?stock=restock, and counts a product once even when one size is low and another is out. */
export const someOptionToRestock = (threshold: number) => anyOption({ $lt: ['$$option.stock', threshold] });
/** Aggregation: how many options are sold from stock, and how many of those are low or out (the stock pages show options). */
export const stockOptions = { $size: optionsOnSale };
const countOptions = (test: object) => ({ $size: { $filter: { input: optionsOnSale, as: 'option', cond: test } } });
export const optionsOut = countOptions({ $lte: ['$$option.stock', 0] });
export const optionsLow = (threshold: number) => countOptions({ $and: [{ $gt: ['$$option.stock', 0] }, { $lt: ['$$option.stock', threshold] }] });
/** Aggregation: what the stock of every option on sale is worth at its own price. */
export const stockValue = { $sum: { $map: { input: optionsOnSale, as: 'option', in: { $multiply: ['$$option.price', '$$option.stock'] } } } };

/** A product for its own seller or an administrator: always with `variants`, saved or implied. */
export function withOptions<T extends SoldProduct>(product: T) {
  return { ...product, variants: optionsOf(product) };
}
