/**
 * A selling unit as administrators have changed or added it (kilogram, bag, olonka...).
 *
 * Purpose: the central list sellers choose from. Only differences from the built-in list are stored: the list in use
 * is config/sellingUnits.ts with these records laid over it, by code (services/sellingUnits.ts).
 * Module: catalogue taxonomy. Written only by controllers/sellingUnitController.ts (categories:manage).
 *
 * The code is permanent because product options and orders store it. Units are never deleted: switching one off hides
 * it from forms, while options already sold in it keep working.
 */
import mongoose, { type InferSchemaType } from 'mongoose';
import { SELLING_UNIT_CATEGORIES } from '../config/sellingUnits.js';

export const sellingUnitCode = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const schema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, immutable: true, lowercase: true, trim: true, maxlength: 40, match: sellingUnitCode },
  name: { type: String, required: true, trim: true, maxlength: 40 },
  abbreviation: { type: String, trim: true, default: '', maxlength: 10 },
  category: { type: String, required: true, enum: SELLING_UNIT_CATEGORIES },
  isActive: { type: Boolean, default: true },
  sortOrder: { type: Number, default: 0, min: 0, max: 100_000, validate: { validator: Number.isInteger, message: 'The order must be a whole number' } },
}, { timestamps: true, toJSON: { versionKey: false } });

export type SellingUnitRecord = InferSchemaType<typeof schema>;
export default mongoose.model('SellingUnit', schema);
