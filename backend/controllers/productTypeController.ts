/**
 * Product types and subcategories: what sellers can say a product is, and how each is usually sold.
 *
 * Routes: GET /api/product-types (public, for the product forms and category menus: no counts, nothing switched off),
 * GET /api/product-types/summary (public: how many products are in each subcategory and type), and for administrators
 * GET/POST /api/admin/product-types, PATCH /api/admin/product-types/:code, POST /api/admin/product-types/subcategories and
 * PATCH /api/admin/product-types/subcategories/:code (routes/adminRoutes.ts).
 * Security: changes need categories:manage, like categories and selling units. Only the fields below are read; codes and
 * the subcategory or category something belongs to can't change afterwards. Each change is in the operations log.
 * Database: ProductType (one upsert or insert per change), Category.subcategories, Product (how many listings use a type).
 */
import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { defaultSubcategories, otherTypeCode, SIZE_KINDS, SIZE_NAMES, type OptionPreset, type ProductTypeFields, type SubcategoryFields } from '../config/productTypes.js';
import { measuredUnits, MEASUREMENT_UNITS } from '../config/sellingUnits.js';
import { HttpError } from '../middleware/errors.js';
import { catalogueCache } from '../middleware/cache.js';
import * as validate from '../middleware/validate.js';
import Category from '../models/Category.js';
import { recordOperation } from '../models/PlatformOperation.js';
import Product, { slugify } from '../models/Product.js';
import { MAX_ITEMS } from '../models/productOptions.js';
import ProductType, { MAX_TYPE_PRESETS, MAX_TYPE_UNITS, MAX_TYPE_WORDS } from '../models/ProductType.js';
import { allProductTypes, allSubcategories, misfit, subcategorySummary, type Units } from '../services/productTypes.js';
import { sellingUnitsByCode } from '../services/sellingUnits.js';

const codeOf = (name: string) => slugify(name).slice(0, 50).replace(/-+$/, '');
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The shared "shown or not" and "order" fields. */
function listing(body: Record<string, unknown>) {
  const fields: { isActive?: boolean; sortOrder?: number } = {};
  if (body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') throw new HttpError(400, 'Choose whether sellers can use this');
    fields.isActive = body.isActive;
  }
  if (body.sortOrder !== undefined) {
    const order = body.sortOrder;
    if (typeof order !== 'number' || !Number.isInteger(order) || order < 0 || order > 100_000) throw new HttpError(400, 'The order must be a whole number from 0 to 100000');
    fields.sortOrder = order;
  }
  return fields;
}
/** Reads the body, refusing fields this form doesn't have. */
function formBody(body: unknown, allowed: string[]): Record<string, unknown> {
  validate.bodyObject(body);
  if (Object.keys(body).some((key) => !allowed.includes(key))) throw new HttpError(400, 'This form contains a field you cannot change');
  return body;
}
/** A list of short texts without repeats. @throws 400 when it isn't one or is too long. */
function textList(value: unknown, what: string, max: number, maxLength: number) {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string' || entry.trim().length > maxLength)) throw new HttpError(400, `Check the ${what}`);
  const list = [...new Set(value.map((entry: string) => entry.trim().toLowerCase()).filter(Boolean))];
  if (list.length > max) throw new HttpError(400, `Use at most ${max} ${what}`);
  return list;
}

/** One example option. The type's own rules apply to it, so a form never offers something the server refuses. */
function presetFields(value: unknown, index: number): OptionPreset {
  const body = formBody(value, ['sellingUnit', 'packageQuantity', 'measurementUnit', 'approximate', 'itemCount', 'itemUnit', 'sizeName']);
  const shown = `example ${index + 1}`;
  const preset: OptionPreset = { sellingUnit: validate.text(body, 'sellingUnit', { required: true, max: 40 }).toLowerCase() };
  const given = (key: string) => body[key] !== undefined && body[key] !== null && body[key] !== '';
  if (given('packageQuantity') !== given('measurementUnit')) throw new HttpError(400, `Give both the size and what it is measured in for ${shown}`);
  if (given('packageQuantity')) {
    const size = Number(body.packageQuantity), unit = MEASUREMENT_UNITS.find((entry) => entry === body.measurementUnit);
    if (!unit || !Number.isFinite(size) || size <= 0 || size > 1_000_000) throw new HttpError(400, `Check the size of ${shown}`);
    Object.assign(preset, { packageQuantity: size, measurementUnit: unit });
  }
  if (given('itemCount') !== given('itemUnit')) throw new HttpError(400, `Say both how many and of what for ${shown}`);
  if (given('itemCount')) {
    const count = Number(body.itemCount);
    if (!Number.isInteger(count) || count < 2 || count > MAX_ITEMS) throw new HttpError(400, `Check the number of items in ${shown}`);
    Object.assign(preset, { itemCount: count, itemUnit: validate.text(body, 'itemUnit', { required: true, max: 40 }).toLowerCase() });
  }
  if (given('sizeName')) {
    const name = SIZE_NAMES.find((entry) => entry === body.sizeName);
    if (!name) throw new HttpError(400, `Choose small, medium or large for ${shown}`);
    preset.sizeName = name;
  }
  if (body.approximate === true) preset.approximate = true;
  return preset;
}

const TYPE_FIELDS = ['name', 'units', 'sizes', 'item', 'words', 'presets', 'isActive', 'sortOrder'];
/** Reads a type's form. With `partial`, only the fields sent. @throws 400 naming what to fix. */
function typeFields(value: unknown, partial: boolean): Partial<ProductTypeFields> {
  const body = formBody(value, partial ? TYPE_FIELDS : [...TYPE_FIELDS, 'subcategory']);
  const fields: Partial<ProductTypeFields> = listing(body);
  const has = (key: string) => !partial || body[key] !== undefined;
  if (has('name')) fields.name = validate.text(body, 'name', { required: true, max: 60 });
  if (has('units')) fields.units = textList(body.units ?? [], 'recommended units', MAX_TYPE_UNITS, 40);
  if (has('sizes')) {
    const chosen = textList(body.sizes, 'kinds of size', SIZE_KINDS.length, 20);
    fields.sizes = SIZE_KINDS.filter((kind) => chosen.includes(kind));
    if (!fields.sizes.length || fields.sizes.length !== chosen.length) throw new HttpError(400, 'Choose weight, volume or number of pieces');
  }
  if (has('item')) fields.item = (validate.text(body, 'item', { max: 40 }) || 'piece').toLowerCase();
  if (has('words')) fields.words = textList(body.words ?? [], 'words', MAX_TYPE_WORDS, 60);
  if (has('presets')) {
    const presets = body.presets ?? [];
    if (!Array.isArray(presets) || presets.length > MAX_TYPE_PRESETS) throw new HttpError(400, `Use at most ${MAX_TYPE_PRESETS} example options`);
    fields.presets = presets.map(presetFields);
  }
  return fields;
}

/** The whole type must make sense together: real units, and nothing recommended that the type itself refuses. */
function checkType(type: ProductTypeFields, units: Units) {
  for (const code of type.units) {
    const unit = units.get(code);
    if (!unit) throw new HttpError(400, 'Recommend only units from the selling units list');
    const problem = misfit({ sellingUnit: code }, type, units);
    if (problem) throw new HttpError(400, `${unit.name} can't be recommended. ${problem}`);
  }
  if (measuredUnits[type.item] && type.item !== 'piece') throw new HttpError(400, 'What a pack holds must be a thing, such as a bottle or an egg');
  type.presets.forEach((preset, index) => {
    const problem = units.has(preset.sellingUnit) ? misfit(preset, type, units) : 'Choose a unit from the selling units list.';
    if (problem) throw new HttpError(400, `Example ${index + 1}: ${problem}`);
  });
}

const shownType = ({ code, name, subcategory, units, sizes, item, words, presets }: ProductTypeFields) => ({ code, name, subcategory, units, sizes, item, words, presets });

export const productTypeController = {
  /** Everything a product form needs, in one answer: the subcategories and types a seller may choose now. */
  publicList: async (_req: Request, res: Response) => {
    const subcategories = (await allSubcategories()).filter((entry) => entry.isActive);
    const usable = new Set(subcategories.map((entry) => entry.code));
    const types = (await allProductTypes(null, subcategories)).filter((type) => type.isActive && usable.has(type.subcategory));
    catalogueCache(res);
    res.json({ subcategories: subcategories.map(({ code, name, category }) => ({ code, name, category })), types: types.map(shownType) });
  },
  /** What the category menus and the Categories page show: how many products are in each subcategory and type, and a photo per type. */
  summary: async (_req: Request, res: Response) => {
    const summary = await subcategorySummary();
    catalogueCache(res);
    res.json(summary);
  },
  /** Every subcategory and type, with how many listings use each type and how many have none. */
  list: async (_req: Request, res: Response) => {
    const subcategories = await allSubcategories();
    const [types, used] = await Promise.all([
      allProductTypes(null, subcategories),
      Product.aggregate<{ _id: string | null; count: number }>([{ $group: { _id: { $ifNull: ['$productType', null] }, count: { $sum: 1 } } }]),
    ]);
    const counts = new Map(used.map((row) => [row._id, row.count]));
    res.json({ subcategories, types: types.map((type) => ({ ...type, productCount: counts.get(type.code) ?? 0 })), withoutType: counts.get(null) ?? 0 });
  },
  /** Adds a type to a subcategory. @returns 201 { message, type }. 400 for rules that contradict each other, 409 for a name in use there. */
  create: async (req: Request, res: Response) => {
    const fields = typeFields(req.body, false);
    const subcategories = await allSubcategories();
    const subcategory = subcategories.find((entry) => entry.code === req.body.subcategory);
    if (!subcategory) throw new HttpError(400, 'Choose a subcategory from the list');
    const types = await allProductTypes(null, subcategories);
    const code = codeOf(fields.name!);
    if (!code) throw new HttpError(400, 'Use letters or numbers in the name');
    if (types.some((type) => type.code === code || (type.subcategory === subcategory.code && sameName(type.name, fields.name!))))
      throw new HttpError(409, `A product type called "${fields.name}" already exists`);
    // After the others, and before "Something else".
    const sortOrder = fields.sortOrder ?? Math.min(99_990, Math.max(0, ...types.filter((type) => type.subcategory === subcategory.code && type.code !== otherTypeCode(subcategory.code)).map((type) => type.sortOrder)) + 10);
    const type = { ...fields, code, subcategory: subcategory.code, isActive: fields.isActive ?? true, sortOrder } as ProductTypeFields;
    checkType(type, await sellingUnitsByCode());
    const created = await ProductType.create(type);
    await recordOperation(req.admin, 'product-type-saved', { kind: 'product-type', id: code, label: type.name }, type.isActive ? 'active' : 'off');
    res.status(201).json({ message: 'Product type added', type: created });
  },
  /** Changes a type's name and rules, or switches it on or off. Products that have it keep it, and keep selling. */
  update: async (req: Request, res: Response) => {
    const fields = typeFields(req.body, true);
    const types = await allProductTypes();
    const current = types.find((type) => type.code === String(req.params.code).toLowerCase());
    if (!current) throw new HttpError(404, 'Product type not found');
    if (current.code === otherTypeCode(current.subcategory)) throw new HttpError(400, '"Something else" can\'t be changed. It is there so every product can be listed.');
    if (fields.name && types.some((type) => type.code !== current.code && type.subcategory === current.subcategory && sameName(type.name, fields.name!)))
      throw new HttpError(409, `A product type called "${fields.name}" already exists`);
    const { builtIn: _builtIn, code, subcategory, ...rest } = current;
    checkType({ ...rest, ...fields, code, subcategory }, await sellingUnitsByCode());
    // A built-in type is stored the first time it is changed.
    const type = await ProductType.findOneAndUpdate({ code }, { $set: { ...rest, ...fields }, $setOnInsert: { code, subcategory } },
      { upsert: true, returnDocument: 'after', runValidators: true });
    await recordOperation(req.admin, 'product-type-saved', { kind: 'product-type', id: code, label: type.name }, type.isActive ? 'active' : 'off');
    res.json({ message: 'Product type updated', type });
  },
  /** Adds a subcategory { name, category } to a category. It starts with "Something else". 400 unknown category, 409 name in use. */
  createSubcategory: async (req: Request, res: Response) => {
    const body = formBody(req.body, ['name', 'category', 'isActive', 'sortOrder']);
    const name = validate.text(body, 'name', { required: true, max: 60 }), category = validate.text(body, 'category', { required: true, max: 60 });
    const code = codeOf(name);
    if (!code) throw new HttpError(400, 'Use letters or numbers in the name');
    const entry = await saveSubcategory(async (all) => {
      if (all.some((other) => other.code === code || (other.category === category && sameName(other.name, name)))) throw new HttpError(409, `A subcategory called "${name}" already exists`);
      return { code, name, category, isActive: true, sortOrder: Math.min(100_000, Math.max(0, ...all.filter((other) => other.category === category).map((other) => other.sortOrder)) + 10), ...listing(body) };
    }, req);
    res.status(201).json({ message: 'Subcategory added', subcategory: entry });
  },
  /** Renames a subcategory, or switches it on or off. Its products keep their type. */
  updateSubcategory: async (req: Request, res: Response) => {
    const body = formBody(req.body, ['name', 'isActive', 'sortOrder']);
    const entry = await saveSubcategory(async (all) => {
      const current = all.find((other) => other.code === String(req.params.code).toLowerCase());
      if (!current) throw new HttpError(404, 'Subcategory not found');
      const { builtIn: _builtIn, ...rest } = current;
      const name = body.name === undefined ? current.name : validate.text(body, 'name', { required: true, max: 60 });
      if (all.some((other) => other.code !== current.code && other.category === current.category && sameName(other.name, name))) throw new HttpError(409, `A subcategory called "${name}" already exists`);
      return { ...rest, name, ...listing(body) };
    }, req);
    res.json({ message: 'Subcategory updated', subcategory: entry });
  },
};

/**
 * Stores one subcategory on its category, in a transaction, so two administrators saving at once don't undo each other.
 * @throws 400 when the category has no record to store it on.
 */
async function saveSubcategory(decide: (all: Awaited<ReturnType<typeof allSubcategories>>) => Promise<SubcategoryFields>, req: Request) {
  return mongoose.connection.transaction(async (session) => {
    const entry = await decide(await allSubcategories(session));
    const category = await Category.findOne({ slug: entry.category }).session(session);
    if (!category) throw new HttpError(400, 'Choose one of GreenFarm\'s categories');
    const { category: _category, ...stored } = entry;
    const others = (category.subcategories ?? []).filter((saved) => saved.code !== entry.code);
    category.set('subcategories', [...others, stored]);
    await category.save({ session });
    await recordOperation(req.admin, 'subcategory-saved', { kind: 'subcategory', id: entry.code, label: entry.name }, entry.isActive ? 'active' : 'off', session);
    return { ...entry, builtIn: defaultSubcategories.some((builtIn) => builtIn.code === entry.code) };
  });
}
