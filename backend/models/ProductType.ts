/**
 * A product type as administrators have changed or added it (rice, eggs, bottled water...).
 *
 * Purpose: GreenFarm's own rules for how each product is sold. Only differences from the built-in list are stored: the
 * list in use is config/productTypes.ts with these records laid over it, by code (services/productTypes.ts).
 * Module: catalogue taxonomy. Written only by controllers/productTypeController.ts (categories:manage). Global: types
 * have no vendorId, because every seller lists into the same set. Subcategories are stored on their Category.
 *
 * The code is permanent because products store it, and the subcategory is fixed so a product never changes category by
 * itself. Types are never deleted: switching one off hides it from forms, and products that have it keep it.
 */
import mongoose, { type InferSchemaType } from 'mongoose';
import { SIZE_KINDS, SIZE_NAMES } from '../config/productTypes.js';
import { MEASUREMENT_UNITS } from '../config/sellingUnits.js';

export const productTypeCode = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MAX_TYPE_UNITS = 20;
export const MAX_TYPE_WORDS = 40;
export const MAX_TYPE_PRESETS = 10;
const upTo = (max: number, what: string) => ({ validator: (list: unknown[]) => list.length <= max, message: `A product type can have up to ${max} ${what}` });

const preset = new mongoose.Schema({
  sellingUnit: { type: String, required: true, maxlength: 40 },
  packageQuantity: Number,
  measurementUnit: { type: String, enum: MEASUREMENT_UNITS },
  approximate: Boolean,
  itemCount: Number,
  itemUnit: { type: String, maxlength: 40 },
  sizeName: { type: String, enum: SIZE_NAMES },
}, { _id: false });

const schema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, immutable: true, lowercase: true, trim: true, maxlength: 60, match: productTypeCode },
  name: { type: String, required: true, trim: true, maxlength: 60 },
  subcategory: { type: String, required: true, immutable: true, maxlength: 60, match: productTypeCode },
  units: { type: [{ type: String, maxlength: 40 }], default: [], validate: upTo(MAX_TYPE_UNITS, 'recommended units') },
  sizes: { type: [{ type: String, enum: SIZE_KINDS }], required: true, validate: { validator: (list: unknown[]) => list.length > 0, message: 'Choose at least one kind of size' } },
  item: { type: String, required: true, trim: true, maxlength: 40 },
  words: { type: [{ type: String, maxlength: 60 }], default: [], validate: upTo(MAX_TYPE_WORDS, 'words') },
  presets: { type: [preset], default: [], validate: upTo(MAX_TYPE_PRESETS, 'example options') },
  isActive: { type: Boolean, default: true },
  sortOrder: { type: Number, default: 0, min: 0, max: 100_000, validate: { validator: Number.isInteger, message: 'The order must be a whole number' } },
}, { timestamps: true, toJSON: { versionKey: false } });

export type ProductTypeRecord = InferSchemaType<typeof schema>;
export default mongoose.model('ProductType', schema);
