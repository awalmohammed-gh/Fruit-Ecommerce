/**
 * Selling options: the ways one product is sold (a 5kg bag, a 25kg bag, one olonka), each with its own price and stock.
 *
 * Module: shared pure helpers (no React, no requests). Used by the product cards, the product page (VariantPicker), the
 * cart, the product forms (SellingOptionsEditor) and the inventory screens.
 * Mirrors backend models/productOptions.ts and config/sellingUnits.ts, which decide; here they only suggest labels and
 * show mistakes before saving. Nothing here is sent back as a price.
 */
import type { Availability, MeasurementUnit, Product, ProductVariant, SizeName } from "../types";

/** Options per product, including ones switched off. The server enforces it. */
export const MAX_OPTIONS = 12;

/** Units that are themselves a measurement: their size is the whole package, and its measurement follows. */
export const measuredUnits: Readonly<Record<string, MeasurementUnit>> = {
  kilogram: "kg", gram: "g", litre: "l", millilitre: "ml", piece: "pieces",
};
export const measurementLabels: Record<MeasurementUnit, string> = {
  kg: "kilograms (kg)", g: "grams (g)", l: "litres (L)", ml: "millilitres (ml)", pieces: "pieces",
};
/** Containers that come in many sizes: a new option in one needs its size, or "small", "medium" or "large". */
export const unstandardUnits: ReadonlySet<string> = new Set(["bag", "sack", "basket", "crate", "container", "gallon"]);
/** Items in one pack. The server enforces it. */
export const MAX_ITEMS = 10_000;
export type SizeKind = "weight" | "volume" | "count";
const measurements: Record<MeasurementUnit, { kind: SizeKind; base: number; shown: string }> = {
  kg: { kind: "weight", base: 1000, shown: "kg" }, g: { kind: "weight", base: 1, shown: "g" },
  l: { kind: "volume", base: 1000, shown: "L" }, ml: { kind: "volume", base: 1, shown: "ml" },
  pieces: { kind: "count", base: 1, shown: " pieces" },
};

/** What a measurement counts: 500 ml is a volume. */
export const sizeKindOf = (unit: MeasurementUnit): SizeKind => measurements[unit].kind;

/** The product fields options are read from. */
export type Sold = Pick<Product, "_id" | "unit" | "price" | "stock" | "preorder"> & { originalPrice?: number; discount?: number; variants?: ProductVariant[] };

/** Every option sent with a product. Without any (a product card, an older answer), the one its own fields describe. */
export function optionsOf(product: Sold): ProductVariant[] {
  if (product.variants?.length) return product.variants;
  return [{ _id: product._id, label: product.unit, sellingUnit: "", price: product.price, originalPrice: product.originalPrice ?? product.price, discount: product.discount ?? 0, stock: product.stock, isActive: true }];
}
/** The options on sale (management lists also carry the ones switched off). */
export const activeOptions = (product: Sold) => optionsOf(product).filter((option) => option.isActive !== false);

/** Whether an option is sold from its stock: not on pre-order and not marked unavailable. */
export const soldFromStock = (option: { availability?: Availability | undefined }) => !option.availability || option.availability === "in-stock";

/** Whether a shopper has to choose an option before adding the product to the cart. */
export const hasChoices = (product: Pick<Product, "optionCount">) => (product.optionCount ?? 1) > 1;
/** "From " before a card's price when the product's options have different prices. */
export const pricePrefix = (product: Pick<Product, "priceVaries">) => (product.priceVaries ? "From " : "");

/** The option the product page opens on: the one whose price the card showed (the cheapest in stock, else open for pre-orders). */
export function startingOption(options: ProductVariant[]) {
  const inStock = options.filter((option) => option.stock > 0);
  const open = options.filter((option) => option.preorder?.state === "open");
  return (inStock.length ? inStock : open.length ? open : options).reduce<ProductVariant | undefined>((best, option) => (!best || option.price < best.price ? option : best), undefined);
}

/** The product as it reads with one option chosen: that option's price, unit, discount and stock. */
export function withOption<T extends Sold>(product: T, option: ProductVariant): T {
  return { ...product, price: option.price, originalPrice: option.originalPrice ?? option.price, discount: option.discount ?? 0, unit: option.label, stock: option.stock, preorder: option.preorder };
}

/** Identifies a cart line: the product and the option chosen. Older answers without an option mean the product's first. */
export interface LineRef { product: { _id: string }; variant?: string | undefined }
export const lineKey = (line: LineRef) => `${line.product._id}:${line.variant ?? line.product._id}`;

/**
 * The basket's lines as the pages use them. The server sends each line's option as a whole record ({ _id, label,
 * price... }), but the pages, the line's key and the addresses for changing or removing a line need only its ID. Without
 * this, "+", "-" and Remove asked for option "[object Object]" and were refused.
 */
export function cartLines<T extends { variant?: unknown }>(items: T[]): (Omit<T, "variant"> & { variant?: string })[] {
  return items.map(({ variant, ...item }) => {
    const id = typeof variant === "string" ? variant : variant && typeof variant === "object" && "_id" in variant ? String(variant._id) : undefined;
    return id ? { ...item, variant: id } : item;
  });
}

/** "egg" -> "eggs", "box" -> "boxes", "mango" -> "mangoes", "loaf" -> "loaves". Fish stay fish. */
export function pluralOf(noun: string) {
  if (/(fish|dozen)$/.test(noun)) return noun;
  if (/loaf$/.test(noun)) return noun.replace(/af$/, "aves");
  return /(s|x|z|ch|sh|mango|tomato|potato)$/.test(noun) ? `${noun}es` : `${noun}s`;
}

/** "500g", "1.5L", "1 piece", "12 pieces"; with a noun, "6 eggs". */
export function sizeText(quantity: number, unit: MeasurementUnit, noun = "piece") {
  return unit === "pieces" ? `${quantity} ${quantity === 1 ? noun : pluralOf(noun)}` : `${quantity}${measurements[unit].shown}`;
}

const MAX_LABEL = 40;
/** What suggestedLabel needs beyond a size. `itemName` is the item in words; `noun` what one piece of the product is called. */
export interface PackWording { itemCount?: number | null | undefined; itemName?: string | null | undefined; sizeName?: SizeName | null | undefined; noun?: string | undefined }

/**
 * The label suggested for an option: "500g", "5kg bag", "Basket (about 20kg)", "Olonka", "Small basket", "Tray of 30 eggs",
 * "Carton of 12 × 500ml bottles".
 */
export function suggestedLabel(unit: { code: string; name: string }, quantity?: number | null, measurementUnit?: MeasurementUnit | "" | null, approximate?: boolean | null, pack: PackWording = {}) {
  const { itemCount, sizeName, noun } = pack;
  const measured = measuredUnits[unit.code] ?? measurementUnit;
  const size = quantity && measured ? sizeText(quantity, measured, noun) : "";
  const named = sizeName ? `${sizeName[0]!.toUpperCase()}${sizeName.slice(1)} ${unit.name.toLowerCase()}` : unit.name;
  if (measuredUnits[unit.code]) return !size ? unit.name : sizeName ? `${size} (${sizeName})` : size;
  if (itemCount) {
    const items = pluralOf(pack.itemName || "piece");
    const whole = !size ? `${named} of ${itemCount} ${items}` : approximate ? `${named} of ${itemCount} ${items} (about ${size} each)` : `${named} of ${itemCount} × ${size} ${items}`;
    // Too long to fit: the count matters more than a rough size.
    return (whole.length > MAX_LABEL && approximate ? `${named} of ${itemCount} ${items}` : whole).slice(0, MAX_LABEL);
  }
  if (!size) return named;
  return (approximate ? `${named} (about ${size})` : sizeName ? `${named} (${size})` : measured === "pieces" ? `${unit.name} of ${size}` : `${size} ${unit.name.toLowerCase()}`).slice(0, MAX_LABEL);
}

/**
 * What makes two options the same purchase: the same unit holding the same amount (1000g is 1kg), or the same label. A
 * pack counts its items too: 12 x 500ml bottles is neither one 500ml bottle nor 24 of them.
 */
export function optionIdentity(option: { sellingUnit: string; packageQuantity?: number | null; measurementUnit?: MeasurementUnit | "" | null; itemCount?: number | null; itemUnit?: string | null; sizeName?: SizeName | null; label: string }) {
  const measurementUnit = measuredUnits[option.sellingUnit] ?? option.measurementUnit;
  const named = option.sizeName ? `:${option.sizeName}` : "";
  const size = option.packageQuantity && measurementUnit ? measurements[measurementUnit] : null;
  const amount = size ? `${size.kind}:${Math.round(option.packageQuantity! * size.base * 1000) / 1000}` : "";
  if (option.itemCount) {
    // "Tray of 30 pieces" may have been saved as a size of 30 pieces, before packs had items. It is the same tray.
    const items = `count:${option.itemCount}${!option.itemUnit || option.itemUnit === "piece" ? "" : `:${option.itemUnit}`}`;
    return `${option.sellingUnit}:${items}${amount && `:${amount}`}${named}`;
  }
  if (amount) return (measuredUnits[option.sellingUnit] ? amount : `${option.sellingUnit}:${amount}`) + named;
  return `${option.sellingUnit}:${option.label.trim().toLowerCase()}`;
}

/** For product lists: the unit, or how many options there are. */
export const unitText = (product: Sold) => { const { length } = activeOptions(product); return length > 1 ? `${length} options` : product.unit; };
/** "From " when the options on sale have different prices (management lists carry the options themselves). */
export const listPricePrefix = (product: Sold) => (new Set(activeOptions(product).map((option) => option.price)).size > 1 ? "From " : "");

/** One row of a stock list: a product and one of its options. `several` says the option needs naming. */
export interface OptionRow<T> { key: string; product: T; option: ProductVariant; several: boolean }
/** A product list as one row per option on sale, in the list's order, optionally only the options `keep` accepts. */
export function optionRows<T extends Sold>(products: T[], keep: (option: ProductVariant) => boolean = () => true): OptionRow<T>[] {
  return products.flatMap((product) => {
    const options = activeOptions(product);
    return options.filter(keep).map((option) => ({ key: `${product._id}:${option._id}`, product, option, several: options.length > 1 }));
  });
}
