/**
 * Product types in the browser: recognising a product from its name, and which selling options suit it.
 *
 * Purpose: the product form asks what a product is (Rice, Eggs, Liquid milk) and then offers only units and sizes that
 * make sense for it. The list itself comes from the server (GET /api/product-types); no mapping is written here.
 * Module: shared pure helpers (no React, no requests). Used by utils/optionForm.ts, ProductTypePicker, PackageFields, the
 * two product forms and pages/admin/AdminProductTypes.tsx.
 * Mirrors misfit() of backend services/productTypes.ts, which decides: here it only shows a mistake before saving.
 */
import type { MeasurementUnit, SizeName } from "../types";
import { measuredUnits, sizeKindOf, type SizeKind } from "./sellingOptions.ts";

/** A ready-made option ("25kg bag", "Tray of 30 eggs"). Never has a price or stock. */
export interface OptionPreset {
  sellingUnit: string; packageQuantity?: number; measurementUnit?: MeasurementUnit; approximate?: boolean;
  itemCount?: number; itemUnit?: string; sizeName?: SizeName;
}
/** `category` is the slug of the main category it belongs to. */
export interface Subcategory { code: string; name: string; category: string }
export interface ProductType {
  code: string; name: string;
  /** The subcategory's code. */
  subcategory: string;
  /** Recommended selling units, best first. */
  units: string[];
  /** The kinds of size the server accepts for it. */
  sizes: SizeKind[];
  /** What a pack of it holds: a unit code ("bottle") or the thing itself ("egg"). */
  item: string;
  /** Lower-case words that recognise it in a name. */
  words: string[];
  presets: OptionPreset[];
}
export interface ProductCatalogue { subcategories: Subcategory[]; types: ProductType[] }

type Units = readonly { code: string; name: string; category: string }[];
export const sizeKindNames: Record<SizeKind, string> = { weight: "weight", volume: "volume", count: "number of pieces" };
/** "weight, volume or number of pieces" */
export const orList = (words: readonly string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} or ${words.at(-1)}` : words[0] ?? "");

/** Lower case, without accents, sizes ("5kg") or punctuation, with a space on both sides so whole words can be found. */
const plain = (text: string) => ` ${text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/\b\d+(\.\d+)?\s*(kg|g|l|ml|pcs?|pieces?)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim()} `;
/** The ways a word may be written: "berry", "berrys", "berryes", "berries". A wrong one never matches anything. */
const forms = (word: string) => [word, `${word}s`, `${word}es`, ...(word.endsWith("y") ? [`${word.slice(0, -1)}ies`] : [])];

/**
 * The product type a name describes, or null. Whole words only; the phrase with most words wins ("tomato paste" over
 * "tomato"), then the one nearest the end, which is what the thing is ("milk chocolate" is chocolate).
 * It is a guess for the seller to confirm: "Rice cooker" looks like rice.
 */
export const recognise = (name: string, types: readonly ProductType[]): ProductType | null => bestMatch(name, types)?.type ?? null;

/** The same, with how many words matched and where in the name they start, counted in words (utils/quickEntry.ts). */
export function bestMatch(name: string, types: readonly ProductType[]): { type: ProductType; words: number; from: number } | null {
  const text = plain(name);
  if (!text.trim()) return null;
  let best: { type: ProductType; words: number; end: number } | null = null;
  for (const type of types) for (const word of type.words) {
    const wanted = plain(word).trim();
    const words = wanted.split(" ").length;
    if (!wanted || (best && words < best.words)) continue;
    for (const form of forms(wanted)) {
      const at = text.lastIndexOf(` ${form} `);
      if (at >= 0 && (!best || words > best.words || at + form.length > best.end)) best = { type, words, end: at + form.length };
    }
  }
  return best && { type: best.type, words: best.words, from: text.slice(0, best.end + 1).trim().split(" ").length - best.words };
}

/**
 * The type to suggest for a name, or null: the one it describes when none is chosen, or when the name says nothing of the
 * chosen one ("Fresh tomatoes" listed as Rice). "Something else" was chosen on purpose, so it is left alone.
 */
export function suggestedType(name: string, chosen: string, types: readonly ProductType[]): ProductType | null {
  const found = recognise(name, types), current = types.find((type) => type.code === chosen);
  if (!found || found === current || (chosen && !current)) return null;
  return current && (current.code === `${current.subcategory}-other` || recognise(name, [current])) ? null : found;
}

/** An option's unit and size, as the rules look at them. */
export interface Sized {
  sellingUnit: string; packageQuantity?: number | null; measurementUnit?: MeasurementUnit | null;
  itemCount?: number | null; itemUnit?: string | null; sizeName?: SizeName | null;
}
/** Units that count whole things rather than hold an amount: a tuber, a loaf, a dozen. */
const countsThings = (units: Units, code: string) => code === "dozen" || units.find((unit) => unit.code === code)?.category === "individual";

/** Why an option doesn't suit a product type, as a sentence, or null when it does. The same rules and words as the server's. */
export function misfit(option: Sized, type: Pick<ProductType, "name" | "sizes">, units: Units): string | null {
  const accepts = (kind: SizeKind) => type.sizes.includes(kind);
  const nameOf = (code: string) => (units.find((unit) => unit.code === code)?.name ?? code).toLowerCase();
  const instead = `"${type.name}" is sold by ${orList(type.sizes.map((kind) => sizeKindNames[kind]))}.`;
  const measured = measuredUnits[option.sellingUnit];
  if ((measured && !accepts(sizeKindOf(measured))) || (!accepts("count") && countsThings(units, option.sellingUnit)))
    return `${instead} Choose another selling unit than ${nameOf(option.sellingUnit)}.`;
  if (option.measurementUnit && !accepts(sizeKindOf(option.measurementUnit))) return `${instead} Change what its size is measured in.`;
  if (option.itemCount && option.itemUnit && !accepts("count")) {
    if (!units.some((unit) => unit.code === option.itemUnit) || countsThings(units, option.itemUnit)) return `${instead} Say what the ${nameOf(option.sellingUnit)} holds, such as bags or packs.`;
    if (!option.packageQuantity) return `Enter the size of each ${nameOf(option.itemUnit)} in the ${nameOf(option.sellingUnit)}.`;
  }
  return null;
}

/** What one piece of a product is called ("egg"), or undefined when a pack of it holds bags, bottles or other units. */
export const nounOf = (type: ProductType | null | undefined, units: Units) => (type && !units.some((unit) => unit.code === type.item) ? type.item : undefined);

/** Whether products in this category have a type to choose. */
export const hasTypes = (catalogue: ProductCatalogue, category: string) => catalogue.subcategories.some((entry) => entry.category === category);
/** The main category a type belongs to. */
export const categoryOf = (catalogue: ProductCatalogue, type: ProductType) => catalogue.subcategories.find((entry) => entry.code === type.subcategory)?.category;
