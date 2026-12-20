/**
 * The sizes a product form offers to choose from, so sellers pick one instead of typing it.
 * Module: shared pure helpers (no React, no requests). Used by components/admin/PackageFields.tsx and utils/optionForm.ts.
 *
 * A type's own sizes come first. They are its example options, which administrators manage on the Product Types page.
 * Then come round sizes that fit any goods, so every product has a list. Neither is a rule: any other size can be typed.
 */
import type { MeasurementUnit } from "../types";
import type { OptionPreset, ProductType } from "./productTypes.ts";
import { unstandardUnits } from "./sellingOptions.ts";

const common: Record<MeasurementUnit, readonly number[]> = {
  kg: [0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 10, 15, 20, 25, 30, 40, 50, 100],
  g: [10, 20, 25, 50, 70, 100, 125, 150, 160, 200, 250, 300, 350, 400, 500, 750, 800, 900],
  l: [0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 10, 15, 20, 25],
  ml: [50, 100, 150, 200, 250, 300, 330, 350, 500, 750],
  pieces: [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 24, 30, 40, 50, 100],
};
const commonCounts = [2, 3, 4, 5, 6, 8, 10, 12, 15, 18, 20, 24, 25, 30, 36, 40, 48, 50, 60, 100] as const;
/** Containers whose contents are told in kilograms or litres rather than grams or millilitres. */
const big = (unit: string) => unstandardUnits.has(unit) || ["carton", "bucket", "bowl", "olonka"].includes(unit);

export interface Choices { usual: number[]; others: number[] }
/** The type's own sizes first, then the round ones, each size once and from small to large. */
function choices(own: (number | undefined)[], all: readonly number[]): Choices {
  const usual = [...new Set(own.filter((size) => size !== undefined))].sort((a, b) => a - b);
  return { usual, others: all.filter((size) => !usual.includes(size)) };
}

/** Whether an example tells the size of one such thing: a "500ml bottle" does for a bottle, and so does "12 × 500ml bottles". */
const sizesOne = (preset: OptionPreset, thing: string) => (preset.itemCount ? preset.itemUnit : preset.sellingUnit) === thing;

/** Sizes to offer for one `thing` in a measurement: the package itself, or what is inside it. */
export const amountChoices = (type: ProductType | null, measurement: MeasurementUnit, thing: string): Choices =>
  choices((type?.presets ?? []).filter((preset) => preset.measurementUnit === measurement && sizesOne(preset, thing)).map((preset) => preset.packageQuantity), common[measurement]);

/** How many to offer inside a package. */
export const countChoices = (type: ProductType | null, unit: string): Choices =>
  choices((type?.presets ?? []).filter((preset) => preset.sellingUnit === unit).map((preset) => preset.itemCount), commonCounts);

/** What a package usually holds: sachets in a bag of water, though water's own item is a bottle. */
export const usualItem = (type: ProductType, unit: string) => type.presets.find((preset) => preset.sellingUnit === unit && preset.itemUnit)?.itemUnit ?? type.item;

/**
 * What the size of one package or item is usually measured in, to start with: as in the type's own examples for it, or by
 * how big it is. Empty when the type isn't known, or is only counted. The seller can choose another.
 */
export function usualMeasure(type: ProductType | null, unit: string): MeasurementUnit | "" {
  const weighed = type?.sizes.includes("weight");
  if (!type || (!weighed && !type.sizes.includes("volume"))) return "";
  const measure = (fits: (preset: OptionPreset) => boolean) => type.presets.find((preset) => preset.measurementUnit && preset.measurementUnit !== "pieces" && fits(preset))?.measurementUnit;
  const own = measure((preset) => sizesOne(preset, unit));
  if (own) return own;
  const usual = measure(() => true);
  // "500ml" among the examples: it is a liquid, even where weights are accepted too.
  const liquid = usual ? usual === "l" || usual === "ml" : !weighed;
  return big(unit) ? (liquid ? "l" : "kg") : usual ?? (liquid ? "ml" : "g");
}
