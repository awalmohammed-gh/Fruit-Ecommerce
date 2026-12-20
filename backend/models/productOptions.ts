/**
 * The ways one product is sold ("selling options"): a 5kg bag, a 25kg bag, one olonka... each with its own price and stock.
 *
 * Purpose: the option schema embedded in Product.variants, and the pure rules about options that the model, the
 * services and the migration share. No database access here.
 * Module: catalogue. Used by models/Product.ts, services/variants.ts, services/orders.ts, controllers/cartController.ts
 * and services/optionMigration.ts.
 *
 * Rules:
 * - Options live inside their product, so one read gives everything a shopper sees and one write keeps them together.
 * - The first option's ID is the product's own ID. Carts, orders and links from before options existed name only the
 *   product, and so keep meaning that first option without being rewritten.
 * - A product saved before options existed has no `variants`. optionsOf gives it one implied option made of its own
 *   unit, price and stock, so every reader handles both kinds the same way.
 * - Stock counts selling units: 10 means ten bags, never ten kilograms.
 * - An option can be sold on pre-order instead of from stock (models/preorderOptions.ts). Missing means in stock.
 * - A pack of several things says how many and what they are: itemCount 12, itemUnit "bottle". packageQuantity is then the
 *   size of EACH of them (12 x 500ml), and without itemCount it is the size of the whole option, as it always was.
 * - A container with no known size can be "small", "medium" or "large" (sizeName). It is never turned into a weight.
 * - Options are switched off, never deleted: a cancelled order must be able to put its stock back on the right one.
 */
import mongoose, { type Types } from 'mongoose';
import { SIZE_NAMES, type SizeName } from '../config/productTypes.js';
import { measuredUnits, measurements, MEASUREMENT_UNITS, type MeasurementUnit } from '../config/sellingUnits.js';
import { AVAILABILITIES, preorderOf, preorderSchema, priceNow, sellableStock, type Availability, type Preorder } from './preorderOptions.js';

/** Every option ever added counts, including ones switched off. */
export const MAX_OPTIONS = 12;
export const MAX_OPTION_LABEL = 40;
/** The most things one pack may hold. */
export const MAX_ITEMS = 10_000;
export const skuPattern = /^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/;

// 140 -> 130 is a 7% discount. A product that isn't marked down is always 0.
export function discountFor(price: number, originalPrice: number) {
  if (!(originalPrice > price)) return 0;
  return Math.round(((originalPrice - price) / originalPrice) * 100);
}

export const optionSchema = new mongoose.Schema({
  // What shoppers read: "5kg bag". Suggested from the unit and size, and editable.
  label: { type: String, required: true, trim: true, maxlength: MAX_OPTION_LABEL },
  // A selling unit code (config/sellingUnits.ts and the SellingUnit collection).
  sellingUnit: { type: String, required: true, trim: true, maxlength: 40 },
  // The size of one selling unit, when it is known: 5 and "kg" for a 5kg bag. With itemCount, the size of each item.
  packageQuantity: { type: Number, min: 0.001, max: 1_000_000 },
  measurementUnit: { type: String, enum: MEASUREMENT_UNITS },
  // "About 20kg": market containers are rarely exact.
  approximate: { type: Boolean, default: false },
  // How many things a pack holds, and what they are: a selling unit code ("bottle") or the thing itself ("egg").
  itemCount: { type: Number, min: 2, max: MAX_ITEMS, validate: { validator: Number.isInteger, message: 'The number of items must be a whole number' } },
  itemUnit: { type: String, trim: true, maxlength: 40 },
  sizeName: { type: String, enum: SIZE_NAMES },
  price: { type: Number, required: true, min: 0 },
  originalPrice: { type: Number, min: 0 },
  discount: { type: Number, default: 0, min: 0, max: 100 },
  stock: { type: Number, required: true, default: 0, min: 0, validate: { validator: Number.isInteger, message: 'Stock must be a whole number' } },
  // The seller's own stock code. Never shown to shoppers.
  sku: { type: String, trim: true, maxlength: 40, match: skuPattern },
  isActive: { type: Boolean, default: true },
  // Missing means in stock. `preorder` stays after a pre-order ends: it is the record of that opening.
  availability: { type: String, enum: AVAILABILITIES },
  preorder: { type: preorderSchema, default: undefined },
});

export interface ProductOption {
  _id: Types.ObjectId;
  label: string;
  sellingUnit: string;
  packageQuantity?: number | null;
  measurementUnit?: MeasurementUnit | null;
  approximate?: boolean | null;
  itemCount?: number | null;
  itemUnit?: string | null;
  sizeName?: SizeName | null;
  price: number;
  originalPrice?: number | null;
  discount?: number | null;
  stock: number;
  sku?: string | null;
  isActive?: boolean | null;
  availability?: Availability | null;
  preorder?: Preorder | null;
}

/** The product fields options are read from (a document or a lean record). */
export interface SoldProduct {
  _id: Types.ObjectId; unit: string; price: number; originalPrice?: number | null; discount?: number | null; stock: number;
  variants?: ArrayLike<unknown> | null;
}

/** Whether the product has saved options (false: it only has the implied one). */
export const hasOptions = (product: { variants?: ArrayLike<unknown> | null }) => (product.variants?.length ?? 0) > 0;

const oldSize = /^(\d+(?:\.\d+)?)\s*(kg|kilograms?|g|grams?|l|litres?|liters?|ml|millilitres?|pcs?|pieces?)$/i;
/**
 * The selling unit and size an older free-text unit states ("500g", "1.5L", "12pcs"), or null when it states none
 * ("Cup"): the seller must say, so nothing is ever guessed.
 */
export function readSize(text: string): { sellingUnit: string; packageQuantity: number; measurementUnit: MeasurementUnit } | null {
  const match = oldSize.exec(text.trim());
  const quantity = Number(match?.[1]);
  if (!match || !(quantity > 0)) return null;
  const word = match[2]!.toLowerCase();
  const sellingUnit = word.startsWith('k') ? 'kilogram' : word.startsWith('g') ? 'gram' : word.startsWith('p') ? 'piece'
    : word === 'ml' || word.startsWith('milli') ? 'millilitre' : 'litre';
  if (sellingUnit === 'piece' && !Number.isInteger(quantity)) return null;
  return { sellingUnit, packageQuantity: quantity, measurementUnit: measuredUnits[sellingUnit]! };
}

/** Every option of a product, switched on or off. A product without saved options has the one its own fields describe. */
export function optionsOf(product: SoldProduct): ProductOption[] {
  if (hasOptions(product)) return Array.from(product.variants as ArrayLike<ProductOption>);
  return [{
    _id: product._id, label: product.unit, sellingUnit: '', ...readSize(product.unit), approximate: false, price: product.price,
    originalPrice: product.originalPrice ?? product.price, discount: product.discount ?? 0, stock: product.stock, isActive: true,
  }];
}

export const activeOptions = (product: SoldProduct) => optionsOf(product).filter((option) => option.isActive !== false);

/** The option with this ID that can be bought, or undefined. Never another one in its place. */
export const activeOption = (product: SoldProduct, id: unknown) => activeOptions(product).find((option) => String(option._id) === String(id));

/** The name on carts, orders and notices: with the option when the product has several ("Rice (5kg bag)"). */
export const optionName = (product: SoldProduct & { name: string }, option: ProductOption) =>
  optionsOf(product).length > 1 ? `${product.name} (${option.label})` : product.name;

/**
 * The product-level price, unit and stock that cards, sorting, filters, deals and search engines read. They copy the
 * cheapest option in stock, else the cheapest on pre-order, else the cheapest of all, so a card's price can be bought
 * whenever anything can; stock is the total that can be bought now across the options on sale.
 */
export function summaryOf(options: readonly ProductOption[]) {
  const active = options.filter((option) => option.isActive !== false);
  const inStock = active.filter((option) => sellableStock(option) > 0);
  const onPreorder = active.filter((option) => preorderOf(option));
  const choice = inStock.length ? inStock : onPreorder.length ? onPreorder : active.length ? active : options;
  const shown = choice.reduce((best, option) => priceNow(option) < priceNow(best) ? option : best);
  const price = priceNow(shown);
  // A pre-order price is its own price, not a discount on the normal one.
  const originalPrice = preorderOf(shown)?.price != null ? price : shown.originalPrice ?? price;
  return {
    price, originalPrice, discount: discountFor(price, originalPrice), unit: shown.label,
    stock: active.reduce((sum, option) => sum + sellableStock(option), 0),
  };
}

/** "egg" -> "eggs", "box" -> "boxes", "mango" -> "mangoes", "loaf" -> "loaves". Fish stay fish. */
export function plural(noun: string) {
  if (/(fish|dozen)$/.test(noun)) return noun;
  if (/loaf$/.test(noun)) return noun.replace(/af$/, 'aves');
  return /(s|x|z|ch|sh|mango|tomato|potato)$/.test(noun) ? `${noun}es` : `${noun}s`;
}

/** "500g", "1.5L", "1 piece", "12 pieces"; with a noun, "6 eggs". */
export function sizeText(quantity: number, unit: MeasurementUnit, noun = 'piece') {
  return unit === 'pieces' ? `${quantity} ${quantity === 1 ? noun : plural(noun)}` : `${quantity}${measurements[unit].shown}`;
}

/** What suggestedLabel needs beyond a size. `itemName` is the item in words; `noun` what one piece of the product is called. */
export interface PackWording { itemCount?: number | null | undefined; itemName?: string | null | undefined; sizeName?: SizeName | null | undefined; noun?: string | undefined }

/**
 * The label suggested for an option: "500g", "5kg bag", "Basket (about 20kg)", "Olonka", "Small basket", "Tray of 30 eggs",
 * "Carton of 12 × 500ml bottles". The storefront forms mirror it.
 */
export function suggestedLabel(unit: { code: string; name: string }, quantity?: number | null, measurementUnit?: MeasurementUnit | null, approximate?: boolean | null, pack: PackWording = {}) {
  const { itemCount, sizeName, noun } = pack;
  const size = quantity && measurementUnit ? sizeText(quantity, measurementUnit, noun) : '';
  const named = sizeName ? `${sizeName[0]!.toUpperCase()}${sizeName.slice(1)} ${unit.name.toLowerCase()}` : unit.name;
  if (measuredUnits[unit.code]) return !size ? unit.name : sizeName ? `${size} (${sizeName})` : size;
  if (itemCount) {
    const items = plural(pack.itemName || 'piece');
    const whole = !size ? `${named} of ${itemCount} ${items}` : approximate ? `${named} of ${itemCount} ${items} (about ${size} each)` : `${named} of ${itemCount} × ${size} ${items}`;
    // Too long to fit: the count matters more than a rough size, and half a word helps nobody.
    return (whole.length > MAX_OPTION_LABEL && approximate ? `${named} of ${itemCount} ${items}` : whole).slice(0, MAX_OPTION_LABEL);
  }
  if (!size) return named;
  return (approximate ? `${named} (about ${size})` : sizeName ? `${named} (${size})` : measurementUnit === 'pieces' ? `${unit.name} of ${size}` : `${size} ${unit.name.toLowerCase()}`).slice(0, MAX_OPTION_LABEL);
}

/**
 * What makes two options the same purchase: the same unit holding the same amount (1000g and 1kg are equal). Options
 * without a stated size are told apart by their label, since "small basket" and "large basket" are different things.
 * A pack counts its items too: 12 x 500ml bottles is neither one 500ml bottle nor 24 of them.
 */
export function optionIdentity(option: Pick<ProductOption, 'sellingUnit' | 'packageQuantity' | 'measurementUnit' | 'itemCount' | 'itemUnit' | 'sizeName' | 'label'>) {
  const named = option.sizeName ? `:${option.sizeName}` : '';
  const size = option.packageQuantity && option.measurementUnit ? measurements[option.measurementUnit] : null;
  const amount = size ? `${size.kind}:${Math.round(option.packageQuantity! * size.base * 1000) / 1000}` : '';
  if (option.itemCount) {
    // "Tray of 30 pieces" may have been saved as a size of 30 pieces, before packs had items. It is the same tray.
    const items = `count:${option.itemCount}${!option.itemUnit || option.itemUnit === 'piece' ? '' : `:${option.itemUnit}`}`;
    return `${option.sellingUnit}:${items}${amount && `:${amount}`}${named}`;
  }
  if (amount) {
    // A kilogram and 1000 grams are both "by weight", with no container around them.
    return (measuredUnits[option.sellingUnit] ? amount : `${option.sellingUnit}:${amount}`) + named;
  }
  return `${option.sellingUnit}:${option.label.trim().toLowerCase()}`;
}
