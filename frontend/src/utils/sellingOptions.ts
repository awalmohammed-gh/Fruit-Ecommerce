/**
 * Selling options: the ways one product is sold (a 5kg bag, a 25kg bag, one olonka), each with its own price and stock.
 *
 * Module: shared pure helpers (no React, no requests). Used by the product cards, the product page (VariantPicker), the
 * cart, the product forms (SellingOptionsEditor) and the inventory screens.
 * Mirrors backend models/productOptions.ts and config/sellingUnits.ts, which decide; here they only suggest labels and
 * show mistakes before saving. Nothing here is sent back as a price.
 */
import type { Availability, MeasurementUnit, Product, ProductVariant } from "../types";

/** Options per product, including ones switched off. The server enforces it. */
export const MAX_OPTIONS = 12;

/** Units that are themselves a measurement: their size is the whole package, and its measurement follows. */
export const measuredUnits: Readonly<Record<string, MeasurementUnit>> = {
  kilogram: "kg", gram: "g", litre: "l", millilitre: "ml", piece: "pieces",
};
export const measurementLabels: Record<MeasurementUnit, string> = {
  kg: "kilograms (kg)", g: "grams (g)", l: "litres (L)", ml: "millilitres (ml)", pieces: "pieces",
};
const measurements: Record<MeasurementUnit, { kind: string; base: number; shown: string }> = {
  kg: { kind: "weight", base: 1000, shown: "kg" }, g: { kind: "weight", base: 1, shown: "g" },
  l: { kind: "volume", base: 1000, shown: "L" }, ml: { kind: "volume", base: 1, shown: "ml" },
  pieces: { kind: "count", base: 1, shown: " pieces" },
};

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

/** "500g", "1.5L", "1 piece", "12 pieces". */
export function sizeText(quantity: number, unit: MeasurementUnit) {
  return unit === "pieces" ? `${quantity} ${quantity === 1 ? "piece" : "pieces"}` : `${quantity}${measurements[unit].shown}`;
}

/** The label suggested for an option: "500g", "5kg bag", "Basket (about 20kg)", "Olonka". */
export function suggestedLabel(unit: { code: string; name: string }, quantity?: number | null, measurementUnit?: MeasurementUnit | "" | null, approximate?: boolean | null) {
  const measured = measuredUnits[unit.code] ?? measurementUnit;
  if (!quantity || !measured) return unit.name;
  const size = sizeText(quantity, measured);
  if (measuredUnits[unit.code]) return size;
  return (approximate ? `${unit.name} (about ${size})` : measured === "pieces" ? `${unit.name} of ${size}` : `${size} ${unit.name.toLowerCase()}`).slice(0, 40);
}

/** What makes two options the same purchase: the same unit holding the same amount (1000g is 1kg), or the same label. */
export function optionIdentity(option: { sellingUnit: string; packageQuantity?: number | null; measurementUnit?: MeasurementUnit | "" | null; label: string }) {
  const measurementUnit = measuredUnits[option.sellingUnit] ?? option.measurementUnit;
  if (option.packageQuantity && measurementUnit) {
    const { kind, base } = measurements[measurementUnit];
    const amount = `${kind}:${Math.round(option.packageQuantity * base * 1000) / 1000}`;
    return measuredUnits[option.sellingUnit] ? amount : `${option.sellingUnit}:${amount}`;
  }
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
