/**
 * The selling options part of a product form: what is typed, the checks, and the request it becomes.
 *
 * Module: shared pure helpers (no React). Used by components/admin/SellingOptionsEditor.tsx and the two product forms
 * (pages/seller/SellerProductForm.tsx and pages/admin/AdminProductForm.tsx).
 * Only what changed is sent for an option that already exists. In particular its stock is sent only when it was
 * edited, together with the stock the form was opened with (expectedStock): orders that came in meanwhile are then
 * never overwritten, and the server answers 409 so the new figure can be checked. The server checks every field again.
 */
import type { MeasurementUnit, ProductVariant } from "../types";
import { MAX_OPTIONS, measuredUnits, optionIdentity, suggestedLabel } from "./sellingOptions.ts";

export interface SellingUnit { code: string; name: string; abbreviation: string; category: string }

/** One option as typed. Numbers stay text while typing. */
export interface OptionDraft {
  /** Stable React key. */
  key: string;
  /** The option as it was loaded; a new one has none. */
  saved?: ProductVariant;
  label: string;
  /** False: the label follows the unit and size (the suggestion). */
  labelEdited: boolean;
  sellingUnit: string;
  packageQuantity: string;
  measurementUnit: MeasurementUnit | "";
  approximate: boolean;
  price: string;
  originalPrice: string;
  stock: string;
  sku: string;
  isActive: boolean;
}
export type OptionErrors = Partial<Record<"sellingUnit" | "packageQuantity" | "measurementUnit" | "label" | "price" | "originalPrice" | "stock" | "sku", string>>;

/** One option in a create or update request. Without _id it is added; with it, only the fields sent change. */
export interface OptionInput {
  _id?: string; label?: string; sellingUnit?: string; packageQuantity?: number | null; measurementUnit?: MeasurementUnit | null; approximate?: boolean;
  price?: number; originalPrice?: number | null; stock?: number; expectedStock?: number; sku?: string | null; isActive?: boolean;
}

type Units = readonly SellingUnit[];
const unitOf = (units: Units, code: string) => units.find((unit) => unit.code === code);
const size = (draft: Pick<OptionDraft, "packageQuantity">) => (draft.packageQuantity.trim() === "" ? null : Number(draft.packageQuantity));

export const blankOption = (key: string): OptionDraft => ({
  key, label: "", labelEdited: false, sellingUnit: "", packageQuantity: "", measurementUnit: "", approximate: false,
  price: "", originalPrice: "", stock: "0", sku: "", isActive: true,
});

/** A saved option ready to edit. Its label counts as the seller's own unless it is exactly what would be suggested. */
export function draftOf(option: ProductVariant, units: Units): OptionDraft {
  const unit = unitOf(units, option.sellingUnit);
  return {
    key: option._id, saved: option, label: option.label,
    labelEdited: !unit || option.label !== suggestedLabel(unit, option.packageQuantity, option.measurementUnit, option.approximate),
    sellingUnit: option.sellingUnit, packageQuantity: option.packageQuantity ? String(option.packageQuantity) : "", measurementUnit: option.measurementUnit ?? "",
    approximate: option.approximate === true, price: String(option.price),
    originalPrice: (option.originalPrice ?? 0) > option.price ? String(option.originalPrice) : "",
    stock: String(option.stock), sku: option.sku ?? "", isActive: option.isActive !== false,
  };
}

/** The label shoppers will read: typed, or suggested from the unit and size. */
export function shownLabel(draft: OptionDraft, units: Units) {
  if (draft.labelEdited) return draft.label;
  const unit = unitOf(units, draft.sellingUnit);
  return unit ? suggestedLabel(unit, size(draft), draft.measurementUnit, draft.approximate) : draft.label;
}

/** Whether the option's wording, unit, size or SKU differs from what is saved (price, stock and on/off don't count). */
function described(draft: OptionDraft) {
  const { saved } = draft;
  if (!saved) return true;
  return draft.sellingUnit !== saved.sellingUnit || size(draft) !== (saved.packageQuantity ?? null) || (measuredUnits[draft.sellingUnit] ?? draft.measurementUnit) !== (saved.measurementUnit ?? "")
    || draft.approximate !== (saved.approximate === true) || (draft.labelEdited && draft.label.trim() !== saved.label) || draft.sku.trim() !== (saved.sku ?? "");
}

/** Checks the options like the server does. @returns errors by option key, and one for the whole list. */
export function checkOptions(drafts: readonly OptionDraft[], units: Units): { errors: Record<string, OptionErrors>; general?: string } {
  const errors: Record<string, OptionErrors> = {};
  const seen = new Map<string, OptionDraft>();
  const skus = new Set<string>();
  for (const draft of drafts) {
    const found: OptionErrors = {};
    const measured = measuredUnits[draft.sellingUnit];
    // A product from before selling options keeps its old unit until its options are edited.
    const needsUnit = drafts.length > 1 || described(draft) || !draft.isActive;
    if (!draft.sellingUnit && needsUnit) found.sellingUnit = "Choose a selling unit.";
    const amount = size(draft);
    if (amount !== null && (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000)) found.packageQuantity = "Enter a size above zero.";
    else if (amount !== null && Math.abs(Math.round(amount * 1000) - amount * 1000) > 1e-6) found.packageQuantity = "Use at most three decimals.";
    else if (measured && amount === null) found.packageQuantity = `Enter how many ${(unitOf(units, draft.sellingUnit)?.name ?? draft.sellingUnit).toLowerCase()}s are in one.`;
    else if (amount !== null && (measured ?? draft.measurementUnit) === "pieces" && !Number.isInteger(amount)) found.packageQuantity = "Enter a whole number of pieces.";
    else if (!measured && amount === null && draft.measurementUnit) found.packageQuantity = "Enter the size, or leave its measurement empty.";
    if (!measured && amount !== null && !draft.measurementUnit && !found.packageQuantity) found.measurementUnit = "Choose what the size is measured in.";
    const price = Number(draft.price);
    if (draft.price.trim() === "" || !Number.isFinite(price) || price <= 0) found.price = "Enter a price above zero.";
    if (draft.originalPrice.trim() !== "") {
      const original = Number(draft.originalPrice);
      if (!Number.isFinite(original) || original < 0) found.originalPrice = "Enter a price, or leave it blank.";
      else if (!found.price && original < price) found.originalPrice = "Can't be lower than the selling price.";
    }
    const stock = Number(draft.stock);
    if (draft.stock.trim() === "" || !Number.isInteger(stock) || stock < 0) found.stock = "Enter a whole number of zero or more.";
    const sku = draft.sku.trim();
    if (sku && !/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(sku)) found.sku = "Use letters, numbers, spaces and . _ / - only.";
    else if (sku && skus.has(sku.toLowerCase())) found.sku = "Another option already uses this SKU.";
    if (sku) skus.add(sku.toLowerCase());
    if (draft.sellingUnit && !found.packageQuantity && !found.measurementUnit) {
      const identity = optionIdentity({ sellingUnit: draft.sellingUnit, packageQuantity: amount, measurementUnit: draft.measurementUnit, label: shownLabel(draft, units) });
      const twin = seen.get(identity);
      if (twin) found.label = twin.isActive ? `Same as "${shownLabel(twin, units)}". Change the unit or size.` : `You already have "${shownLabel(twin, units)}", switched off. Switch it back on instead.`;
      else seen.set(identity, draft);
    }
    if (Object.keys(found).length) errors[draft.key] = found;
  }
  if (!drafts.some((draft) => draft.isActive)) return { errors, general: "Keep at least one selling option available to shoppers. To stop selling the product, set its stock to 0." };
  if (drafts.length > MAX_OPTIONS) return { errors, general: `A product can have up to ${MAX_OPTIONS} selling options.` };
  return { errors };
}

/** The `variants` to send: every new option in full, and for a saved one only what changed. Empty: nothing changed. */
export function optionInputs(drafts: readonly OptionDraft[], units: Units): OptionInput[] {
  return drafts.flatMap((draft): OptionInput[] => {
    const { saved } = draft;
    const measured = measuredUnits[draft.sellingUnit];
    const full = {
      // An empty label asks the server for its suggestion.
      label: draft.labelEdited ? draft.label.trim() : "", sellingUnit: draft.sellingUnit, packageQuantity: size(draft),
      measurementUnit: size(draft) === null ? null : measured ?? (draft.measurementUnit || null),
      approximate: !measured && size(draft) !== null && draft.approximate, sku: draft.sku.trim() || null,
    };
    const price = Number(draft.price), stock = Number(draft.stock);
    const originalPrice = draft.originalPrice.trim() === "" ? null : Number(draft.originalPrice);
    if (!saved) return [{ ...full, price, originalPrice, stock, isActive: draft.isActive }];
    const before = draftOf(saved, units);
    const input: OptionInput = {
      ...(described(draft) && full),
      ...(price !== saved.price && { price }),
      ...(draft.originalPrice !== before.originalPrice && { originalPrice }),
      ...(stock !== saved.stock && { stock, expectedStock: saved.stock }),
      ...(draft.isActive !== before.isActive && { isActive: draft.isActive }),
    };
    return Object.keys(input).length ? [{ _id: saved._id, ...input }] : [];
  });
}

/**
 * After the server refused a save because stock changed: the options with the new stock as their starting point. What
 * was typed stays, unless the stock field was never touched, which then follows the new figure.
 */
export function withFreshStock(drafts: readonly OptionDraft[], fresh: readonly ProductVariant[]): OptionDraft[] {
  return drafts.map((draft) => {
    const now = draft.saved && fresh.find((option) => option._id === draft.saved!._id);
    if (!now || now.stock === draft.saved!.stock) return draft;
    const untouched = Number(draft.stock) === draft.saved!.stock;
    return { ...draft, saved: { ...draft.saved!, stock: now.stock }, stock: untouched ? String(now.stock) : draft.stock };
  });
}
