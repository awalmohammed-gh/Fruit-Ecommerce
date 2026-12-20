/**
 * GreenFarm's built-in selling units, and the measurements a package size can be given in.
 *
 * Purpose: the starting list of ways a product can be sold (by the kilogram, the olonka, the crate...). Administrators
 * manage the live list on the Selling units page: their changes are stored in the SellingUnit collection and laid over
 * this list by services/sellingUnits.ts, so a new database needs no seeding.
 * Module: configuration. Used by models/SellingUnit.ts, services/sellingUnits.ts and services/variants.ts.
 *
 * Measured and other units:
 * - kilogram, gram, litre, millilitre and piece ARE a measurement: "500" of them is the whole package (500g).
 * - Every other unit (bag, olonka, basket...) has no universal size. Its size is optional and is whatever the seller
 *   states (a 5kg bag, a crate of 30 pieces, a basket of about 20kg). Nothing here converts between them.
 * The conversion factors below only compare sizes written in two ways (1000g and 1kg); they are fixed facts, so they
 * live in code and administrators can't change them.
 */
export const SELLING_UNIT_CATEGORIES = ['weight', 'volume', 'individual', 'packaging', 'market', 'grouped'] as const;
export type SellingUnitCategory = (typeof SELLING_UNIT_CATEGORIES)[number];

export const MEASUREMENT_UNITS = ['kg', 'g', 'l', 'ml', 'pieces'] as const;
export type MeasurementUnit = (typeof MEASUREMENT_UNITS)[number];

/** What each measurement counts, and how many of the smallest unit it is. Sizes compare only within one kind. */
export const measurements: Record<MeasurementUnit, { kind: 'weight' | 'volume' | 'count'; base: number; shown: string }> = {
  kg: { kind: 'weight', base: 1000, shown: 'kg' },
  g: { kind: 'weight', base: 1, shown: 'g' },
  l: { kind: 'volume', base: 1000, shown: 'L' },
  ml: { kind: 'volume', base: 1, shown: 'ml' },
  pieces: { kind: 'count', base: 1, shown: ' pieces' },
};

/** The units that are themselves a measurement, by unit code. */
export const measuredUnits: Readonly<Record<string, MeasurementUnit>> = {
  kilogram: 'kg', gram: 'g', litre: 'l', millilitre: 'ml', piece: 'pieces',
};

/**
 * Containers that come in many sizes, by unit code. A new option in one needs its size, or "small", "medium" or "large"
 * (services/productTypes.ts). A gallon is one of them: local gallons aren't one fixed number of litres.
 */
export const unstandardUnits: ReadonlySet<string> = new Set(['bag', 'sack', 'basket', 'crate', 'container', 'gallon']);

export interface SellingUnitFields {
  /** Permanent identifier, stored on options and orders. */
  code: string;
  name: string;
  abbreviation: string;
  category: SellingUnitCategory;
  isActive: boolean;
  sortOrder: number;
}

const unit = (category: SellingUnitCategory, names: string[]) =>
  names.map((entry) => { const [name = '', abbreviation = ''] = entry.split('|'); return { name, abbreviation, category }; });

/** The built-in list, in the order forms show it. */
export const defaultSellingUnits: readonly SellingUnitFields[] = [
  ...unit('weight', ['Kilogram|kg', 'Gram|g']),
  ...unit('volume', ['Litre|L', 'Millilitre|ml', 'Gallon|gal']),
  ...unit('individual', ['Piece|pc', 'Tuber', 'Finger', 'Loaf']),
  ...unit('packaging', ['Bag', 'Sack', 'Carton|ctn', 'Box', 'Pack|pk', 'Bottle|btl', 'Can', 'Tin', 'Jar', 'Sachet', 'Tub', 'Container']),
  ...unit('market', ['Olonka', 'Cup', 'Basket', 'Bowl', 'Bucket', 'Crate']),
  ...unit('grouped', ['Bunch', 'Bundle', 'Dozen|doz', 'Tray']),
].map((entry, index) => ({ ...entry, code: entry.name.toLowerCase(), isActive: true, sortOrder: (index + 1) * 10 }));
