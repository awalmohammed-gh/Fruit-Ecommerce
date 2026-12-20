/**
 * The selling options part of a product form: what is typed, the checks, and the request it becomes.
 *
 * Module: shared pure helpers (no React). Used by components/admin/SellingOptionsEditor.tsx and the two product forms
 * (pages/seller/SellerProductForm.tsx and pages/admin/AdminProductForm.tsx).
 * Only what changed is sent for an option that already exists. In particular its stock is sent only when it was
 * edited, together with the stock the form was opened with (expectedStock): orders that came in meanwhile are then
 * never overwritten, and the server answers 409 so the new figure can be checked. The server checks every field again.
 *
 * Pre-orders: every option is in stock, on pre-order or unavailable. What was typed for a pre-order is kept while another
 * choice is selected, and sent only when the option is on pre-order. Dates are "YYYY-MM-DD", as date fields give them.
 * The expected date can't change here while customers wait; that is done on the Pre-orders page, which tells them.
 *
 * Package size: `pack` says how a container's size is given (an amount, separate items, small/medium/large, or not at all).
 * What was chosen for another way is never sent (sizeOf).
 * Product types: with a type, options must suit it. Only options that are new, resized, switched back on, or all of them
 * after the type itself changed are held to it, exactly as the server does, so old listings can always be repriced.
 */
import type { Availability, MeasurementUnit, ProductVariant, SizeName } from "../types";
import { MAX_PER_PRODUCT } from "./orderLimits.ts";
import { addDays, MAX_PREORDER_DAYS, MAX_PREORDER_LIMIT, today } from "./preorders.ts";
import { usualItem, usualMeasure } from "./packageSizes.ts";
import { misfit, nounOf, type OptionPreset, type ProductType } from "./productTypes.ts";
import { MAX_ITEMS, MAX_OPTIONS, measuredUnits, optionIdentity, suggestedLabel, unstandardUnits } from "./sellingOptions.ts";

export interface SellingUnit { code: string; name: string; abbreviation: string; category: string }

/** A pre-order's fields as typed: dates as "YYYY-MM-DD", numbers as text. */
export interface PreorderDraft {
  expectedFrom: string; expectedTo: string; opensAt: string; closesAt: string;
  limit: string; perCustomer: string; price: string; note: string; paused: boolean;
}
const blankPreorder: PreorderDraft = { expectedFrom: "", expectedTo: "", opensAt: "", closesAt: "", limit: "", perCustomer: "", price: "", note: "", paused: false };

/** How a container's size is given. */
export type PackKind = "amount" | "items" | "named" | "none";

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
  pack: PackKind;
  /** A pack of separate things: "12" and "bottle". packageQuantity is then the size of each. */
  itemCount: string;
  itemUnit: string;
  sizeName: SizeName | "";
  price: string;
  originalPrice: string;
  stock: string;
  sku: string;
  isActive: boolean;
  availability: Availability;
  preorder: PreorderDraft;
}
type PreorderField = Exclude<keyof PreorderDraft, "paused" | "price" | "note">;
export type OptionErrors = Partial<Record<"fit" | "pack" | "itemCount" | "itemUnit" | "sizeName" | "sellingUnit" | "packageQuantity" | "measurementUnit" | "label" | "price" | "originalPrice" | "stock" | "sku" | PreorderField | "preorderPrice", string>>;

/** One option in a create or update request. Without _id it is added; with it, only the fields sent change. */
export interface OptionInput {
  _id?: string; label?: string; sellingUnit?: string; packageQuantity?: number | null; measurementUnit?: MeasurementUnit | null; approximate?: boolean;
  itemCount?: number | null; itemUnit?: string | null; sizeName?: SizeName | null;
  price?: number; originalPrice?: number | null; stock?: number; expectedStock?: number; sku?: string | null; isActive?: boolean;
  availability?: Availability; preorder?: PreorderInput;
}
/** A pre-order's fields in a request; null clears one that may be empty. */
export interface PreorderInput {
  expectedFrom?: string; expectedTo?: string | null; opensAt?: string | null; closesAt?: string;
  limit?: number; perCustomer?: number; price?: number | null; note?: string | null; paused?: boolean;
}

type Units = readonly SellingUnit[];
const unitOf = (units: Units, code: string) => units.find((unit) => unit.code === code);
const numberOf = (text: string) => (text.trim() === "" ? null : Number(text));
type Type = ProductType | null;
/** The product's type, and whether this form changed it (then every option must suit it). */
export interface TypeRules { type: Type; changed: boolean }
const noRules: TypeRules = { type: null, changed: false };

type Size = Required<Pick<OptionInput, "packageQuantity" | "measurementUnit" | "approximate" | "itemCount" | "itemUnit" | "sizeName">>;
/** The size an option really has: only the fields that belong to its unit and to the way its size is given. */
export function sizeOf(draft: OptionDraft): Size {
  const measured = measuredUnits[draft.sellingUnit];
  const none: Size = { packageQuantity: null, measurementUnit: null, approximate: false, itemCount: null, itemUnit: null, sizeName: null };
  if (!measured && draft.pack === "none") return none;
  const packageQuantity = numberOf(draft.packageQuantity);
  const measurementUnit = packageQuantity === null ? null : measured ?? (draft.measurementUnit || null);
  if (measured) return { ...none, packageQuantity, measurementUnit, sizeName: draft.sellingUnit === "piece" ? draft.sizeName || null : null };
  const sized = { ...none, packageQuantity, measurementUnit, approximate: packageQuantity !== null && draft.approximate };
  if (draft.pack === "amount") return sized;
  const sizeName = draft.sizeName || null;
  return draft.pack === "named" ? { ...sized, sizeName } : { ...sized, sizeName, itemCount: numberOf(draft.itemCount), itemUnit: draft.itemUnit || null };
}
const savedSize = (option: ProductVariant): Size => ({
  packageQuantity: option.packageQuantity ?? null, measurementUnit: option.measurementUnit ?? null, approximate: option.approximate === true,
  itemCount: option.itemCount ?? null, itemUnit: option.itemUnit ?? null, sizeName: option.sizeName ?? null,
});
/** Whether the unit or size differs from what is saved. A new option always counts. */
function resized(draft: OptionDraft) {
  if (!draft.saved) return true;
  const now = sizeOf(draft), before = savedSize(draft.saved);
  return draft.sellingUnit !== draft.saved.sellingUnit || (Object.keys(now) as (keyof Size)[]).some((key) => now[key] !== before[key]);
}
const suggestion = (unit: SellingUnit, size: Size, units: Units, type: Type) => suggestedLabel(unit, size.packageQuantity, size.measurementUnit, size.approximate, {
  itemCount: size.itemCount, itemName: size.itemUnit && (unitOf(units, size.itemUnit)?.name.toLowerCase() ?? size.itemUnit), sizeName: size.sizeName, noun: nounOf(type, units),
});

/**
 * How the size of a unit is usually given: as in the type's own example for it, or else a tray of eggs by its count, a
 * tuber or a bunch not at all, a bag by its weight.
 */
function usualPack(unit: SellingUnit | undefined, type: Type): PackKind {
  const example = type?.presets.find((preset) => preset.sellingUnit === unit?.code);
  if (example && !(unstandardUnits.has(example.sellingUnit) && packOf(example) === "none")) return packOf(example);
  if (type && unit && (unit.code === "bunch" || unit.code === "bundle")) return "none";
  // A crate of drinks or a carton of biscuits is told by how many it holds.
  if (type?.sizes.includes("count") && unit && (unit.code === "carton" || unit.code === "crate")) return "items";
  if (!unit || unit.category === "individual" || (unit.category === "market" && !unstandardUnits.has(unit.code)) || unit.code === "dozen") return "none";
  return type && type.sizes.every((kind) => kind === "count") ? "items" : "amount";
}
/**
 * What choosing another unit changes. The way its size is given, and what that is measured in, follow the unit and the
 * type, unless a size was already chosen.
 */
export function unitFields(draft: OptionDraft, code: string, units: Units, type: Type): Partial<OptionDraft> {
  const measured = measuredUnits[code], was = measuredUnits[draft.sellingUnit];
  const typed = !was && [draft.packageQuantity, draft.itemCount, draft.sizeName].some((value) => value.trim() !== "");
  const pack = typed ? draft.pack : usualPack(unitOf(units, code), type);
  const measure = typed ? draft.measurementUnit : pack === "amount" ? usualMeasure(type, code) : "";
  return {
    sellingUnit: code, measurementUnit: measured ?? measure, pack,
    // "500" grams says nothing about the size of a bag.
    ...(was && !measured ? { packageQuantity: "" } : {}),
    ...(pack === "items" && type && (!typed || !draft.itemUnit) ? { itemUnit: usualItem(type, code) } : {}),
  };
}
/** A ready-made example as form fields. */
export const presetFields = (preset: OptionPreset): Partial<OptionDraft> => ({
  sellingUnit: preset.sellingUnit, packageQuantity: preset.packageQuantity ? String(preset.packageQuantity) : "", measurementUnit: preset.measurementUnit ?? "", approximate: preset.approximate === true,
  itemCount: preset.itemCount ? String(preset.itemCount) : "", itemUnit: preset.itemUnit ?? "", sizeName: preset.sizeName ?? "", pack: packOf(preset),
});
const packOf = (option: Pick<ProductVariant, "itemCount" | "sizeName" | "packageQuantity">): PackKind =>
  (option.itemCount ? "items" : option.sizeName ? "named" : option.packageQuantity ? "amount" : "none");
/** Form fields as a ready-made example, without empty fields. */
export const presetOf = (draft: OptionDraft): OptionPreset =>
  Object.fromEntries(Object.entries({ sellingUnit: draft.sellingUnit, ...sizeOf(draft) }).filter(([, value]) => value)) as unknown as OptionPreset;

export const blankOption = (key: string): OptionDraft => ({
  key, label: "", labelEdited: false, sellingUnit: "", packageQuantity: "", measurementUnit: "", approximate: false,
  pack: "amount", itemCount: "", itemUnit: "", sizeName: "", price: "", originalPrice: "", stock: "0", sku: "", isActive: true, availability: "in-stock", preorder: blankPreorder,
});

const dayField = (value: string | null | undefined) => value?.slice(0, 10) ?? "";
/** The saved pre-order as form fields. From one that has ended only what is likely to be the same again: never its dates. */
function preorderDraft({ availability, preorder }: ProductVariant): PreorderDraft {
  if (!preorder) return blankPreorder;
  const numbers = { limit: String(preorder.limit ?? ""), perCustomer: String(preorder.perCustomer ?? ""), price: preorder.price ? String(preorder.price) : "", note: preorder.note ?? "" };
  if (availability !== "pre-order") return { ...blankPreorder, ...numbers };
  return { ...numbers, expectedFrom: dayField(preorder.expectedFrom), expectedTo: dayField(preorder.expectedTo), opensAt: dayField(preorder.opensAt), closesAt: dayField(preorder.closesAt), paused: preorder.paused === true };
}
/** How many of an option customers are waiting for. Its expected date and availability can't change here until that is 0. */
export const waitingFor = (option: ProductVariant | undefined) =>
  (option?.availability === "pre-order" ? Math.max(0, (option.preorder?.reserved ?? 0) - (option.preorder?.allocated ?? 0)) : 0);

/** A saved option ready to edit. Its label counts as the seller's own unless it is exactly what would be suggested. */
export function draftOf(option: ProductVariant, units: Units, type: Type = null): OptionDraft {
  const unit = unitOf(units, option.sellingUnit);
  return {
    key: option._id, saved: option, label: option.label,
    labelEdited: !unit || option.label !== suggestion(unit, savedSize(option), units, type),
    sellingUnit: option.sellingUnit, packageQuantity: option.packageQuantity ? String(option.packageQuantity) : "", measurementUnit: option.measurementUnit ?? "",
    approximate: option.approximate === true, pack: packOf(option), itemCount: option.itemCount ? String(option.itemCount) : "", itemUnit: option.itemUnit ?? "", sizeName: option.sizeName ?? "",
    price: String(option.price),
    originalPrice: (option.originalPrice ?? 0) > option.price ? String(option.originalPrice) : "",
    stock: String(option.stock), sku: option.sku ?? "", isActive: option.isActive !== false,
    availability: option.availability ?? "in-stock", preorder: preorderDraft(option),
  };
}

/** The label shoppers will read: typed, as saved while the size is the same, or suggested from the unit and size. */
export function shownLabel(draft: OptionDraft, units: Units, type: Type = null) {
  if (draft.labelEdited || (draft.saved && draft.label === draft.saved.label && !resized(draft))) return draft.label;
  const unit = unitOf(units, draft.sellingUnit);
  return unit ? suggestion(unit, sizeOf(draft), units, type) : draft.label;
}

/** Whether the option's wording, unit, size or SKU differs from what is saved (price, stock and on/off don't count). */
function described(draft: OptionDraft, units: Units, type: Type) {
  const { saved } = draft;
  return !saved || resized(draft) || shownLabel(draft, units, type).trim() !== saved.label || draft.sku.trim() !== (saved.sku ?? "");
}

/** Why an option doesn't suit the product's type, or undefined. Looks only at options on sale that this save would change. */
export function typeProblem(draft: OptionDraft, units: Units, { type, changed }: TypeRules): string | undefined {
  if (!type || !draft.sellingUnit || !draft.isActive) return undefined;
  if (!changed && draft.saved && draft.saved.isActive !== false && !resized(draft)) return undefined;
  return misfit({ sellingUnit: draft.sellingUnit, ...sizeOf(draft) }, type, units) ?? undefined;
}

/** Checks how a container's size is given. The size itself (packageQuantity) is checked with every option's. */
function packErrors(draft: OptionDraft, units: Units, rules: TypeRules): OptionErrors {
  if (!draft.sellingUnit || measuredUnits[draft.sellingUnit]) return {};
  const found: OptionErrors = {};
  const { packageQuantity, itemCount, itemUnit, sizeName } = sizeOf(draft);
  const name = (unitOf(units, draft.sellingUnit)?.name ?? draft.sellingUnit).toLowerCase();
  if (draft.pack === "items") {
    if (itemCount === null || !Number.isInteger(itemCount) || itemCount < 2 || itemCount > MAX_ITEMS) found.itemCount = `Choose how many are in the ${name}: a whole number from 2.`;
    if (!itemUnit) found.itemUnit = `Choose what the ${name} holds.`;
  } else if (draft.pack === "named") {
    if (!sizeName) found.sizeName = "Choose small, medium or large.";
  } else if (rules.type && draft.isActive && packageQuantity === null && unstandardUnits.has(draft.sellingUnit) && resized(draft)) {
    found[draft.pack === "amount" ? "packageQuantity" : "pack"] = `Say how big the ${name} is, or choose small, medium or large.`;
  }
  return found;
}

/** Checks a pre-order's fields. Dates that are saved and unchanged pass, so a late pre-order can still be edited. */
function preorderErrors({ preorder, saved }: OptionDraft): OptionErrors {
  const found: OptionErrors = {};
  const before = saved?.availability === "pre-order" ? preorderDraft(saved) : blankPreorder;
  const { expectedFrom, expectedTo, opensAt, closesAt } = preorder;
  const now = today(), last = addDays(now, MAX_PREORDER_DAYS);
  const moved = expectedFrom !== before.expectedFrom || expectedTo !== before.expectedTo;
  if (!expectedFrom) found.expectedFrom = "Enter when you expect it.";
  else if (moved && expectedFrom <= now) found.expectedFrom = "Choose a date in the future.";
  else if (moved && (expectedTo || expectedFrom) > last) found[expectedTo ? "expectedTo" : "expectedFrom"] = `At most ${MAX_PREORDER_DAYS} days from now.`;
  if (expectedTo && expectedFrom && expectedTo < expectedFrom) found.expectedTo = "Can't be before the first date.";
  if (!closesAt) found.closesAt = "Enter the last day customers can pre-order.";
  else if (closesAt !== before.closesAt && closesAt < now) found.closesAt = "Choose today or later.";
  else if (expectedFrom && closesAt > expectedFrom) found.closesAt = "Must be on or before the day it is expected.";
  if (opensAt && closesAt && opensAt > closesAt) found.opensAt = "Must be on or before the closing date.";
  const whole = (value: string, max: number) => { const number = Number(value); return value.trim() !== "" && Number.isInteger(number) && number >= 1 && number <= max; };
  const reserved = before === blankPreorder ? 0 : saved?.preorder?.reserved ?? 0;
  if (!whole(preorder.limit, MAX_PREORDER_LIMIT)) found.limit = "Enter a whole number of one or more.";
  else if (Number(preorder.limit) < reserved && !moved) found.limit = `${reserved} are already pre-ordered.`;
  if (!whole(preorder.perCustomer, MAX_PER_PRODUCT)) found.perCustomer = `Enter a whole number from 1 to ${MAX_PER_PRODUCT}.`;
  else if (!found.limit && Number(preorder.perCustomer) > Number(preorder.limit)) found.perCustomer = "Can't be more than the total.";
  if (preorder.price.trim() !== "" && !(Number(preorder.price) > 0)) found.preorderPrice = "Enter a price above zero, or leave it blank.";
  return found;
}

/** Checks the options like the server does. @returns errors by option key, and one for the whole list. */
export function checkOptions(drafts: readonly OptionDraft[], units: Units, rules: TypeRules = noRules): { errors: Record<string, OptionErrors>; general?: string } {
  const errors: Record<string, OptionErrors> = {};
  const seen = new Map<string, OptionDraft>();
  const skus = new Set<string>();
  for (const draft of drafts) {
    const found: OptionErrors = {};
    const measured = measuredUnits[draft.sellingUnit];
    const shown = shownLabel(draft, units, rules.type);
    // A product from before selling options keeps its old unit until its options are edited.
    const needsUnit = drafts.length > 1 || described(draft, units, rules.type) || !draft.isActive;
    if (!draft.sellingUnit && needsUnit) found.sellingUnit = "Choose a selling unit.";
    const sized = sizeOf(draft);
    const amount = sized.packageQuantity;
    Object.assign(found, packErrors(draft, units, rules));
    const problem = typeProblem(draft, units, rules);
    if (problem) found.fit = problem;
    if (amount !== null && (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000)) found.packageQuantity = "Enter a size above zero.";
    else if (amount !== null && Math.abs(Math.round(amount * 1000) - amount * 1000) > 1e-6) found.packageQuantity = "Use at most three decimals.";
    else if (measured && amount === null) found.packageQuantity = `Choose how many ${(unitOf(units, draft.sellingUnit)?.name ?? draft.sellingUnit).toLowerCase()}s are in one.`;
    else if (amount !== null && (measured ?? draft.measurementUnit) === "pieces" && !Number.isInteger(amount)) found.packageQuantity = "Enter a whole number of pieces.";
    // The form chooses a type's usual measurement by itself, so there a whole package may go without a size (a jar of shito).
    // Anywhere else the seller asked for it by choosing a measurement.
    else if (!measured && draft.pack !== "none" && !(rules.type && draft.pack === "amount") && amount === null && draft.measurementUnit) found.packageQuantity = "Choose the size, or choose not to say it.";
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
    if (draft.availability === "pre-order") {
      if (!found.stock && stock > 0) found.stock = "Must be 0 to take pre-orders. Sell what you have first.";
      Object.assign(found, preorderErrors(draft));
    }
    const sku = draft.sku.trim();
    if (sku && !/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(sku)) found.sku = "Use letters, numbers, spaces and . _ / - only.";
    else if (sku && skus.has(sku.toLowerCase())) found.sku = "Another option already uses this SKU.";
    if (sku) skus.add(sku.toLowerCase());
    if (draft.sellingUnit && !["packageQuantity", "measurementUnit", "itemCount", "itemUnit", "sizeName"].some((key) => found[key as keyof OptionErrors])) {
      const identity = optionIdentity({ sellingUnit: draft.sellingUnit, ...sized, label: shown });
      const twin = seen.get(identity);
      if (twin) found.label = twin.isActive ? `Same as "${shownLabel(twin, units, rules.type)}". Change the unit or size.` : `You already have "${shownLabel(twin, units, rules.type)}", switched off. Switch it back on instead.`;
      else seen.set(identity, draft);
    }
    if (Object.keys(found).length) errors[draft.key] = found;
  }
  if (!drafts.some((draft) => draft.isActive)) return { errors, general: "Keep at least one selling option available to shoppers. To stop selling the product, set its stock to 0." };
  if (drafts.length > MAX_OPTIONS) return { errors, general: `A product can have up to ${MAX_OPTIONS} selling options.` };
  return { errors };
}

/** The pre-order as the server takes it, or only the fields that differ from `before`. Nothing: no change. */
function preorderInput(draft: PreorderDraft, before?: PreorderDraft): PreorderInput | undefined {
  const all: Required<PreorderInput> = {
    expectedFrom: draft.expectedFrom, expectedTo: draft.expectedTo || null, opensAt: draft.opensAt || null, closesAt: draft.closesAt,
    limit: Number(draft.limit), perCustomer: Number(draft.perCustomer), price: draft.price.trim() === "" ? null : Number(draft.price), note: draft.note.trim() || null, paused: draft.paused,
  };
  if (!before) return all;
  const changed = Object.entries(all).filter(([key]) => draft[key as keyof PreorderDraft] !== before[key as keyof PreorderDraft]);
  return changed.length ? Object.fromEntries(changed) : undefined;
}

/** The `variants` to send: every new option in full, and for a saved one only what changed. Empty: nothing changed. */
export function optionInputs(drafts: readonly OptionDraft[], units: Units, type: Type = null): OptionInput[] {
  return drafts.flatMap((draft): OptionInput[] => {
    const { saved } = draft;
    const { packageQuantity, measurementUnit, approximate, itemCount, itemUnit, sizeName } = sizeOf(draft);
    const full = {
      // An empty label asks the server for its suggestion. An option whose size didn't change keeps its name.
      label: draft.labelEdited || !resized(draft) ? shownLabel(draft, units, type).trim() : "", sellingUnit: draft.sellingUnit, packageQuantity, measurementUnit, approximate, sku: draft.sku.trim() || null,
      // What a pack holds and its size name go only when there is one, or to clear a saved one.
      ...((itemCount || saved?.itemCount) && { itemCount, itemUnit }), ...((sizeName || saved?.sizeName) && { sizeName }),
    };
    const price = Number(draft.price), stock = Number(draft.stock);
    const originalPrice = draft.originalPrice.trim() === "" ? null : Number(draft.originalPrice);
    const onPreorder = draft.availability === "pre-order";
    if (!saved) return [{ ...full, price, originalPrice, stock, isActive: draft.isActive,
      ...(draft.availability !== "in-stock" && { availability: draft.availability }), ...(onPreorder && { preorder: preorderInput(draft.preorder)! }) }];
    const before = draftOf(saved, units);
    const preorder = onPreorder ? preorderInput(draft.preorder, before.availability === "pre-order" ? before.preorder : undefined) : undefined;
    const input: OptionInput = {
      ...(described(draft, units, type) && full),
      ...(price !== saved.price && { price }),
      ...(draft.originalPrice !== before.originalPrice && { originalPrice }),
      ...(stock !== saved.stock && { stock, expectedStock: saved.stock }),
      ...(draft.isActive !== before.isActive && { isActive: draft.isActive }),
      ...(draft.availability !== before.availability && { availability: draft.availability }),
      ...(preorder && { preorder }),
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
