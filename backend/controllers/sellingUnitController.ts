/**
 * Selling units: the list sellers choose from when adding a product option.
 *
 * Routes: GET /api/selling-units (public: names only, for the product forms), and for administrators
 * GET/POST /api/admin/selling-units and PATCH /api/admin/selling-units/:code (routes/adminRoutes.ts).
 * Security: changing the list needs categories:manage, the permission that also covers categories. Only the fields below
 * are read; the code can't be changed afterwards. Each change is recorded in the operations log.
 * Database: SellingUnit (read all; one upsert or insert per change), Product (how many listings use a unit).
 */
import type { Request, Response } from 'express';
import { SELLING_UNIT_CATEGORIES, type SellingUnitFields } from '../config/sellingUnits.js';
import { HttpError } from '../middleware/errors.js';
import * as validate from '../middleware/validate.js';
import { recordOperation } from '../models/PlatformOperation.js';
import Product, { slugify } from '../models/Product.js';
import SellingUnit from '../models/SellingUnit.js';
import { allSellingUnits } from '../services/sellingUnits.js';

const FIELDS = ['name', 'abbreviation', 'category', 'isActive', 'sortOrder'];

/** Reads the form. With `partial`, only the fields sent. @throws 400 naming what to fix. */
function unitFields(body: unknown, partial: boolean): Partial<SellingUnitFields> {
  validate.bodyObject(body);
  if (Object.keys(body).some((key) => !FIELDS.includes(key))) throw new HttpError(400, 'This form contains a field you cannot change');
  const fields: Partial<SellingUnitFields> = {};
  if (!partial || body.name !== undefined) fields.name = validate.text(body, 'name', { required: true, max: 40 });
  if (!partial || body.abbreviation !== undefined) fields.abbreviation = validate.text(body, 'abbreviation', { max: 10 });
  if (!partial || body.category !== undefined) {
    const category = SELLING_UNIT_CATEGORIES.find((entry) => entry === body.category);
    if (!category) throw new HttpError(400, 'Choose what kind of unit this is');
    fields.category = category;
  }
  if (body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') throw new HttpError(400, 'Choose whether sellers can use this unit');
    fields.isActive = body.isActive;
  }
  if (body.sortOrder !== undefined) {
    const order = body.sortOrder;
    if (typeof order !== 'number' || !Number.isInteger(order) || order < 0 || order > 100_000) throw new HttpError(400, 'The order must be a whole number from 0 to 100000');
    fields.sortOrder = order;
  }
  return fields;
}

export const sellingUnitController = {
  /** The units a seller may choose now. */
  publicList: async (_req: Request, res: Response) => {
    const units = (await allSellingUnits()).filter((unit) => unit.isActive);
    res.json({ units: units.map(({ code, name, abbreviation, category }) => ({ code, name, abbreviation, category })) });
  },
  /** Every unit, with how many listings use it. */
  list: async (_req: Request, res: Response) => {
    const [units, used] = await Promise.all([
      allSellingUnits(),
      Product.aggregate<{ _id: string; count: number }>([
        { $match: { 'variants.0': { $exists: true } } },
        { $project: { units: { $setUnion: ['$variants.sellingUnit', []] } } },
        { $unwind: '$units' }, { $group: { _id: '$units', count: { $sum: 1 } } },
      ]),
    ]);
    const counts = new Map(used.map((row) => [row._id, row.count]));
    res.json({ units: units.map((unit) => ({ ...unit, productCount: counts.get(unit.code) ?? 0 })) });
  },
  /** Adds a unit. @returns 201 { message, unit }. 409 when a unit with that name exists. */
  create: async (req: Request, res: Response) => {
    const fields = unitFields(req.body, false);
    const code = slugify(fields.name!).slice(0, 40).replace(/-+$/, '');
    if (!code) throw new HttpError(400, 'Use letters or numbers in the name');
    const units = await allSellingUnits();
    if (units.some((unit) => unit.code === code || unit.name.toLowerCase() === fields.name!.toLowerCase()))
      throw new HttpError(409, `A selling unit called "${fields.name}" already exists`);
    const sortOrder = fields.sortOrder ?? Math.min(100_000, Math.max(0, ...units.map((unit) => unit.sortOrder)) + 10);
    const unit = await SellingUnit.create({ ...fields, code, sortOrder });
    await recordOperation(req.admin, 'selling-unit-saved', { kind: 'selling-unit', id: code, label: unit.name }, unit.isActive ? 'active' : 'off');
    res.status(201).json({ message: 'Selling unit added', unit });
  },
  /** Changes a unit, or switches it on or off. Options already using it are unaffected. 404 for an unknown code. */
  update: async (req: Request, res: Response) => {
    const fields = unitFields(req.body, true);
    const units = await allSellingUnits();
    const current = units.find((unit) => unit.code === String(req.params.code).toLowerCase());
    if (!current) throw new HttpError(404, 'Selling unit not found');
    if (fields.name && units.some((unit) => unit.code !== current.code && unit.name.toLowerCase() === fields.name!.toLowerCase()))
      throw new HttpError(409, `A selling unit called "${fields.name}" already exists`);
    const { builtIn: _builtIn, code, ...rest } = current;
    // A built-in unit is stored the first time it is changed.
    const unit = await SellingUnit.findOneAndUpdate({ code }, { $set: { ...rest, ...fields }, $setOnInsert: { code } },
      { upsert: true, returnDocument: 'after', runValidators: true });
    await recordOperation(req.admin, 'selling-unit-saved', { kind: 'selling-unit', id: code, label: unit.name }, unit.isActive ? 'active' : 'off');
    res.json({ message: 'Selling unit updated', unit });
  },
};
