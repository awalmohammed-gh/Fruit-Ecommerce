/**
 * Subcategories and product types in use, and the rules a type puts on a product's selling options.
 *
 * Module: catalogue taxonomy. Used by controllers/productTypeController.ts (the lists and their management) and
 * controllers/productController.ts (every product save, and the shop's lists by subcategory or type). Data: config/productTypes.ts with administrators' changes laid
 * over it, read from ProductType and Category (small collections, so there is no cache to go stale).
 *
 * Integrity: the server decides from its own list, whatever the form sent. Nothing here changes a product's options, and
 * an option that isn't being changed is never refused, so a price or stock edit always works on an older listing.
 * Vendor isolation: types are global. The caller has already found the product inside the signed-in seller's scope.
 */
import type { ClientSession, QueryFilter } from 'mongoose';
import { defaultProductTypes, defaultSubcategories, otherType, otherTypeCode, sizeKindOf, type OptionPreset, type ProductTypeFields, type SizeKind, type SubcategoryFields } from '../config/productTypes.js';
import { measuredUnits, unstandardUnits, type SellingUnitFields } from '../config/sellingUnits.js';
import { HttpError } from '../middleware/errors.js';
import Category from '../models/Category.js';
import ProductType from '../models/ProductType.js';
import type { ProductOption } from '../models/productOptions.js';
import type { ProductDocument } from '../models/Product.js';
import { publicListingSummary } from './publicCatalogue.js';

const byOrder = (a: { sortOrder: number; name: string }, b: { sortOrder: number; name: string }) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
type BuiltIn = { builtIn: boolean };
export type Units = ReadonlyMap<string, SellingUnitFields>;

/** Every subcategory, switched on or off, in form order. */
export async function allSubcategories(session: ClientSession | null = null): Promise<(SubcategoryFields & BuiltIn)[]> {
  const saved = await Category.find({ 'subcategories.0': { $exists: true } }).select('slug subcategories').session(session).lean();
  const list = new Map<string, SubcategoryFields & BuiltIn>(defaultSubcategories.map((entry) => [entry.code, { ...entry, builtIn: true }]));
  for (const { slug, subcategories } of saved) for (const { code, name, isActive, sortOrder } of subcategories ?? [])
    list.set(code, { code, name, category: slug, isActive: isActive !== false, sortOrder: sortOrder ?? 0, builtIn: list.get(code)?.builtIn ?? false });
  return [...list.values()].sort(byOrder);
}

/** Every product type, switched on or off, in form order, including each subcategory's "Something else". */
export async function allProductTypes(session: ClientSession | null = null, subcategories?: readonly SubcategoryFields[]): Promise<(ProductTypeFields & BuiltIn)[]> {
  // One after the other inside a transaction: MongoDB sessions don't run operations side by side.
  const saved = await ProductType.find().select('-_id -__v -createdAt -updatedAt').session(session).lean();
  const list = new Map<string, ProductTypeFields & BuiltIn>(defaultProductTypes.map((type) => [type.code, { ...type, builtIn: true }]));
  for (const { code } of subcategories ?? await allSubcategories(session))
    if (!list.has(otherTypeCode(code))) list.set(otherTypeCode(code), { ...otherType(code), builtIn: true });
  for (const type of saved) list.set(type.code, {
    ...type, isActive: type.isActive !== false, sortOrder: type.sortOrder ?? 0, presets: (type.presets ?? []) as OptionPreset[], builtIn: list.get(type.code)?.builtIn ?? false,
  });
  return [...list.values()].sort(byOrder);
}

/** Matches a name that has one of these words, however it is written: "Yam", "yams"; "berry", "Berries". Whole words only. */
const named = (words: readonly string[]) => new RegExp(`(^|[^a-z0-9])(${words
  .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/y$/, '(y|ie)').replace(/ +/g, '[^a-z0-9]+')).join('|')})(s|es)?($|[^a-z0-9])`, 'i');

/**
 * How to find the chosen types' listings from before types existed, which have none saved: by their names, with the words
 * that recognise a type in the product form. A name with a longer phrase of another type in the same category belongs
 * there: "Smoked fish" isn't fresh fish. Null when the types have no words ("Something else").
 */
function nameRules(chosen: ProductTypeFields[], types: ProductTypeFields[], subcategories: SubcategoryFields[], category: string) {
  const inCategory = new Set(subcategories.filter((entry) => entry.category === category).map((entry) => entry.code));
  const words = chosen.flatMap((entry) => entry.words);
  const others = types.filter((entry) => inCategory.has(entry.subcategory) && !chosen.includes(entry)).flatMap((entry) => entry.words)
    .filter((phrase) => words.some((word) => phrase !== word && ` ${phrase} `.includes(` ${word} `)));
  return words.length ? { find: named(words), not: others.length ? named(others) : null } : null;
}

/**
 * The products of one subcategory or product type, for the shop's lists (?subcategory=rice-grains, ?type=rice): those
 * saved with it, and older ones found by name (nameRules). Nothing is written to them.
 * @returns conditions to add to a product query, null when neither was asked for, or conditions that match nothing for
 *   a code that doesn't exist. Reads the subcategories and types (two small collections).
 */
export async function typeFilter(subcategory: string, type: string): Promise<QueryFilter<ProductDocument> | null> {
  if (!subcategory && !type) return null;
  const subcategories = await allSubcategories();
  const types = await allProductTypes(null, subcategories);
  const chosen = types.filter((entry) => (!type || entry.code === type) && (!subcategory || entry.subcategory === subcategory));
  const category = subcategories.find((entry) => entry.code === chosen[0]?.subcategory)?.category;
  if (!category) return { _id: { $in: [] } };
  const rules = nameRules(chosen, types, subcategories, category);
  return {
    category,
    $or: [
      { productType: { $in: chosen.map((entry) => entry.code) } },
      ...(rules ? [{ productType: null, name: { $regex: rules.find, ...(rules.not && { $not: rules.not }) } }] : []),
    ],
  };
}

export interface ShelfSummary {
  subcategories: Record<string, { count: number }>;
  /** Only types with products. image: a product's own photo, "" when none has one. */
  types: Record<string, { count: number; image: string }>;
}

/**
 * How many products shoppers find in each active subcategory and product type, with a photo per type, for the category
 * menus and the Categories page.
 * Counts the same listings as typeFilter. Reads every public listing once, grouped by type (and by name where there is
 * none), instead of asking once per subcategory.
 */
export async function subcategorySummary(): Promise<ShelfSummary> {
  type Row = { _id: { category: string; type: string | null; name: string | null }; count: number; image: string | null };
  const [subcategories, rows] = await Promise.all([allSubcategories(), publicListingSummary<Row>({}, [
    { $group: {
      _id: { category: '$category', type: { $ifNull: ['$productType', null] }, name: { $cond: [{ $ifNull: ['$productType', false] }, null, '$name'] } },
      count: { $sum: 1 }, image: { $max: '$image' },
    } },
  ])]);
  const types = await allProductTypes(null, subcategories);
  const find = (chosen: ProductTypeFields[], category: string) => {
    const codes = new Set(chosen.map((type) => type.code)), rules = nameRules(chosen, types, subcategories, category);
    const found = rows.filter(({ _id: { type, name, ...row } }) => row.category === category
      && (type ? codes.has(type) : !!rules && rules.find.test(name ?? '') && !rules.not?.test(name ?? '')));
    return { count: found.reduce((sum, row) => sum + row.count, 0), image: found.find((row) => row.image)?.image ?? '' };
  };
  const active = subcategories.filter((entry) => entry.isActive);
  const inside = (code: string) => types.filter((type) => type.subcategory === code);
  return {
    subcategories: Object.fromEntries(active.map(({ code, category }) => [code, { count: find(inside(code), category).count }])),
    types: Object.fromEntries(active.flatMap(({ code, category }) => inside(code).filter((type) => type.isActive)
      .map((type) => [type.code, find([type], category)] as const)).filter(([, { count }]) => count > 0)),
  };
}

/** The type a product has after a save, and whether this save changes it. */
export interface ChosenType { type: ProductTypeFields | null; changed: boolean }

/**
 * Works out a product's type from what a form sent and what is saved.
 * @param category the product's category after the save.
 * @param requested the type sent; undefined when the form sent none, null when it was cleared.
 * @param saved the type on the product before.
 * @param required whether a product without a type is refused: a new one with selling options. Others may stay without.
 * @returns the type, or null when the product has none (listings from before types existed, the older form fields, and categories without any).
 * @throws 400 for an unknown or switched-off type, one that belongs to another category, clearing a chosen type, or a
 *   required one that is missing.
 */
export async function chooseType(category: string, requested: string | null | undefined, saved: string | null | undefined, required = false, session: ClientSession | null = null): Promise<ChosenType> {
  const code = requested === undefined ? saved : requested;
  if (!code && !saved && !required) return { type: null, changed: false };
  const subcategories = await allSubcategories(session);
  const inCategory = subcategories.filter((entry) => entry.category === category);
  if (!code && !saved && !inCategory.some((entry) => entry.isActive)) return { type: null, changed: false };
  // A category without subcategories has nothing to choose, so moving a product there takes its type away.
  if (!inCategory.length && (!code || code === saved)) return { type: null, changed: !!saved };
  if (!code) throw new HttpError(400, 'Choose the product type. If the product isn\'t in the list, choose "Something else". If you don\'t see that field, reload the page.');
  const type = (await allProductTypes(session, subcategories)).find((entry) => entry.code === code);
  const subcategory = type && subcategories.find((entry) => entry.code === type.subcategory);
  if (!type || !subcategory) {
    // A saved type that is no longer listed doesn't stop other edits.
    if (requested === undefined) return { type: null, changed: false };
    throw new HttpError(400, 'Choose a product type from the list');
  }
  if (subcategory.category !== category) throw new HttpError(400, `"${type.name}" isn't in this category. Choose the product type again.`);
  const changed = code !== (saved ?? null);
  if (changed && !(type.isActive && subcategory.isActive)) throw new HttpError(400, `"${type.name}" can't be chosen any more. Choose another product type.`);
  return { type, changed };
}

/** Units that count whole things rather than hold an amount: a tuber, a loaf, a dozen. */
const countsThings = (unit: SellingUnitFields | undefined, code: string) => unit?.category === 'individual' || code === 'dozen';
const kindNames: Record<SizeKind, string> = { weight: 'weight', volume: 'volume', count: 'number of pieces' };
const orList = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} or ${words.at(-1)}` : words[0] ?? '');

/** The part of an option (or a ready-made example) that a type's rules look at. */
export type Sized = Pick<ProductOption, 'sellingUnit' | 'packageQuantity' | 'measurementUnit' | 'itemCount' | 'itemUnit' | 'sizeName'>;

/**
 * Why an option doesn't fit a product type, as a sentence for the form, or null when it fits. The kinds of size a type
 * accepts are a rule; its recommended units are not, so any other unit passes as long as its size makes sense.
 */
export function misfit(option: Sized, type: Pick<ProductTypeFields, 'name' | 'sizes'>, units: Units): string | null {
  const accepts = (kind: SizeKind) => type.sizes.includes(kind);
  const unitName = units.get(option.sellingUnit)?.name ?? option.sellingUnit;
  const instead = `"${type.name}" is sold by ${orList(type.sizes.map((kind) => kindNames[kind]))}.`;
  const measured = measuredUnits[option.sellingUnit];
  if (measured && !accepts(sizeKindOf(measured))) return `${instead} Choose another selling unit than ${unitName.toLowerCase()}.`;
  if (!accepts('count') && countsThings(units.get(option.sellingUnit), option.sellingUnit)) return `${instead} Choose another selling unit than ${unitName.toLowerCase()}.`;
  if (option.measurementUnit && !accepts(sizeKindOf(option.measurementUnit))) return `${instead} Change what its size is measured in.`;
  if (option.itemCount && option.itemUnit && !accepts('count')) {
    // Rice by the carton of 10 bags makes sense once each bag has a size; a carton of 10 "pieces" of rice never does.
    const item = units.get(option.itemUnit);
    if (!item || countsThings(item, option.itemUnit)) return `${instead} Say what the ${unitName.toLowerCase()} holds, such as bags or packs.`;
    if (!option.packageQuantity) return `Enter the size of each ${item.name.toLowerCase()} in the ${unitName.toLowerCase()}.`;
  }
  return null;
}

const sameSize = (a: Sized, b: Sized) => (['sellingUnit', 'packageQuantity', 'measurementUnit', 'itemCount', 'itemUnit', 'sizeName'] as const).every((key) => (a[key] || null) === (b[key] || null));

/**
 * Refuses options that don't fit the product's type. Looks only at options on sale that this save adds, resizes or
 * switches on, or at all of them when the type itself changes: anything else was accepted before and stays.
 * Containers without a standard size (a basket, a sack) need a size or "small", "medium" or "large" when they are new
 * or resized, so shoppers aren't left guessing. GreenFarm never fills in a weight.
 * @throws 400 naming the option and what to change.
 */
export function checkOptionsForType({ type, changed }: ChosenType, before: readonly ProductOption[], after: readonly ProductOption[], units: Units) {
  if (!type) return;
  const old = new Map(before.map((option) => [String(option._id), option]));
  for (const option of after) {
    if (option.isActive === false) continue;
    const was = old.get(String(option._id));
    const resized = !was || !sameSize(was, option);
    if (!resized && !changed && was.isActive !== false) continue;
    const problem = misfit(option, type, units);
    if (problem) throw new HttpError(400, `${option.label}: ${problem}`);
    if (resized && unstandardUnits.has(option.sellingUnit) && !option.packageQuantity && !option.itemCount && !option.sizeName)
      throw new HttpError(400, `${option.label}: say how big it is. Enter its size, or choose small, medium or large.`);
  }
}
