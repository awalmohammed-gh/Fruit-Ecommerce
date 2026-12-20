/**
 * The selling units in use: the built-in list with administrators' changes laid over it.
 * Module: catalogue taxonomy. Used by controllers/sellingUnitController.ts and by product saves (services/variants.ts
 * needs to know which units may be chosen). Reads SellingUnit: a few dozen small records, so there is no cache to go stale.
 */
import type { ClientSession } from 'mongoose';
import { defaultSellingUnits, type SellingUnitFields } from '../config/sellingUnits.js';
import SellingUnit from '../models/SellingUnit.js';

const byOrder = (a: SellingUnitFields, b: SellingUnitFields) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);

/** Every unit, switched on or off, in form order. `builtIn` marks the ones that ship with GreenFarm. */
export async function allSellingUnits(session: ClientSession | null = null): Promise<(SellingUnitFields & { builtIn: boolean })[]> {
  const saved = await SellingUnit.find().select('code name abbreviation category isActive sortOrder -_id').session(session).lean();
  const builtIn = new Set(defaultSellingUnits.map((unit) => unit.code));
  const units = new Map<string, SellingUnitFields>(defaultSellingUnits.map((unit) => [unit.code, unit]));
  for (const unit of saved) units.set(unit.code, { ...unit, abbreviation: unit.abbreviation ?? '', isActive: unit.isActive !== false, sortOrder: unit.sortOrder ?? 0 });
  return [...units.values()].sort(byOrder).map((unit) => ({ ...unit, builtIn: builtIn.has(unit.code) }));
}

/** The units by code, for checking and labelling a product's options. */
export async function sellingUnitsByCode(session: ClientSession | null = null) {
  return new Map<string, SellingUnitFields>((await allSellingUnits(session)).map((unit) => [unit.code, unit]));
}
