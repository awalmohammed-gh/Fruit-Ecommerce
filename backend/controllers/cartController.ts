/**
 * Customer-owned carts (/api/cart).
 *
 * Module: cart. Dependencies: models/Cart.ts (product and option IDs and quantities only), services/publicCatalogue.ts (the
 * public listing projection), config/pricing.ts and config/marketplaceCheckout.ts.
 * Phase 11: with marketplace checkout on, the cart takes any public listing from a seller that is open for orders;
 * off, GreenFarm's catalogue only, as before. Every answer keeps the flat `items` list and adds `groups`: one per
 * seller, in the order the sellers first appear, with that seller's product IDs and server-priced subtotal, delivery
 * fee, tax and total, plus `totals` for the whole cart. Each line also carries `maxQuantity`, the most of it that can
 * be bought now.
 * Selling options: a line is one option of one product, so two sizes of the same product are two lines. Each line
 * has its option as `variant`, and its `product` shows that option's price, unit and stock. An option the seller
 * switched off drops out like an unpublished listing; it is never replaced by another one. Adding to the cart doesn't
 * take stock: that happens once, at checkout.
 *
 * Pre-orders: each line says whether it is bought now or pre-ordered (`mode`), decided by its option at this moment, and
 * each seller has one group per mode, because the two are checked out separately. Nothing is reserved in the basket.
 *
 * Security: the cart owner is the signed-in customer (customerAuth); the X-Cart-Owner check in routes/cartRoutes.ts
 * catches a shared cookie switching accounts. Nothing about price, stock or seller is stored or accepted from the
 * client: listings are re-read from the public catalogue on every answer, so an unpublished listing or a closed
 * seller simply drops out. Lines show stock up to orderLimits.maxPerProduct, the most one customer may buy.
 */
import mongoose from 'mongoose';
import type { Request, Response } from 'express';
import Cart, { type CartDocument } from '../models/Cart.js';
import Product from '../models/Product.js';
import { greenFarmOwnership } from '../config/vendorOwnership.js';
import { marketplaceCheckout } from '../config/marketplaceCheckout.js';
import { publicListings, type PublicProduct } from '../services/publicCatalogue.js';
import { orderLimits } from '../config/orderLimits.js';
import { orderTotals, productCount, roundMoney } from '../config/pricing.js';
import { HttpError } from '../middleware/errors.js';
import { activeOption, activeOptions } from '../models/productOptions.js';
import { preorderOf, sellableStock } from '../models/preorderOptions.js';
import { deliveryCharges } from '../services/deliveryFees.js';
import { preorderMaximum, type SaleMode } from '../services/preorders.js';
import { bodyObject, id } from '../middleware/validate.js';

/** The listings the cart may hold: every public listing with marketplace checkout on, GreenFarm's otherwise. */
const buyable = () => marketplaceCheckout() ? {} : greenFarmOwnership;

/** The products' real options and stock (the public projection masks independent sellers'). Reads: Product. */
async function realOptions(ids: mongoose.Types.ObjectId[]) {
  const rows = ids.length ? await Product.find({ _id: { $in: ids } }).select('unit price originalPrice discount stock variants').lean() : [];
  return new Map(rows.map((row) => [String(row._id), row]));
}
type CartLine = CartDocument['items'][number];
/** Which option a line means: the product's first one for lines saved before options existed. */
const optionId = (line: Pick<CartLine, 'product' | 'variant'>) => String(line.variant ?? line.product);

/** The most of an option one customer can put in the basket now. */
function buyableNow(option: NonNullable<ReturnType<typeof activeOption>>) {
  const preorder = preorderOf(option);
  return Math.max(0, preorder ? preorderMaximum(preorder) : Math.min(sellableStock(option), orderLimits.maxPerProduct));
}

const cents = (value: number) => Math.round(value * 100);

/**
 * The customer's cart as the storefront shows it: the lines whose listings can still be bought, each with its
 * public product and `maxQuantity`, grouped by seller with server-priced totals (config/pricing.ts orderTotals, per
 * seller, the same as checkout).
 * Reads: Cart (unless `saved`, the cart just saved, is given), the public catalogue and Product stock.
 */
async function snapshot(userId: mongoose.Types.ObjectId, saved?: CartDocument) {
  const cart = saved ?? await Cart.findOne({ user: userId });
  const ids = cart?.items.map(line => line.product) ?? [];
  // Cart products inherit the public projection and are limited to the listings enabled for checkout.
  const [products, real, charges] = await Promise.all([
    ids.length ? publicListings({ ...buyable(), _id: { $in: ids } }) : [] as PublicProduct[], realOptions(ids), deliveryCharges(),
  ]);
  const byId = new Map(products.map((product) => [String(product._id), product]));
  const items = (cart?.items ?? []).flatMap((line) => {
    const listing = byId.get(String(line.product));
    const variant = listing?.variants.find((option) => String(option._id) === optionId(line));
    const stored = real.get(String(line.product));
    if (!listing || !variant || !stored) return [];
    const option = activeOption(stored, variant._id);
    const mode: SaleMode = variant.preorder ? 'preorder' : 'now';
    // "closed" is also what shoppers see when GreenFarm stopped the seller's pre-orders.
    const maxQuantity = !option || variant.preorder?.state === 'closed' ? 0 : buyableNow(option);
    // The line's product reads as the chosen option, so its price and unit are never another option's.
    const { variants: _variants, ...shown } = listing;
    const product = { ...shown, price: variant.price, originalPrice: variant.originalPrice, discount: variant.discount, unit: variant.label, stock: variant.stock, preorder: variant.preorder };
    return [{ product, variant, mode, quantity: line.quantity, maxQuantity, lineTotal: roundMoney(cents(product.price) * line.quantity / 100) }];
  });
  const groups = new Map<string, { seller: PublicProduct['seller']; mode: SaleMode; productIds: string[]; pesewas: number }>();
  for (const item of items) {
    const key = `${item.product.seller.slug}:${item.mode}`;
    const group = groups.get(key) ?? { seller: item.product.seller, mode: item.mode, productIds: [], pesewas: 0 };
    const productId = String(item.product._id);
    if (!group.productIds.includes(productId)) group.productIds.push(productId);
    group.pesewas += cents(item.lineTotal);
    groups.set(key, group);
  }
  const parts = [...groups.values()].map(({ seller, mode, productIds, pesewas }) => ({ seller, mode, productIds, ...orderTotals(pesewas / 100, productCount(productIds), charges) }));
  const add = (key: 'subtotal' | 'deliveryFee' | 'tax' | 'total') => roundMoney(parts.reduce((sum, part) => sum + cents(part[key]), 0) / 100);
  return {
    ownerId: String(userId),
    items,
    groups: parts,
    totals: { subtotal: add('subtotal'), deliveryFee: add('deliveryFee'), tax: add('tax'), total: add('total') },
  };
}

// Optimistic concurrency prevents concurrent requests/tabs overwriting one another's changes.
async function mutate(userId: mongoose.Types.ObjectId, change: (cart: CartDocument) => void) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const cart = await Cart.findOne({ user: userId }) ?? new Cart({ user: userId });
    change(cart);
    try {
      await cart.save();
      // The cart as just saved: no second read, so each change is one database trip quicker.
      return snapshot(userId, cart);
    } catch (error) {
      const duplicateOwner = (error as { code?: number; keyPattern?: { user?: number } }).code === 11000
        && (error as { keyPattern?: { user?: number } }).keyPattern?.user;
      if (!(error instanceof mongoose.Error.VersionError) && !duplicateOwner) throw error;
    }
  }
  throw new HttpError(409, 'Your cart changed in another request. Please try again.');
}

function quantity(body: unknown) {
  bodyObject(body);
  const value = body.quantity;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > orderLimits.maxPerProduct)
    throw new HttpError(400, `Quantity must be a whole number from 1 to ${orderLimits.maxPerProduct}`);
  return value;
}

/**
 * The line a change is for: the named option's, or, from a page that names only the product, that product's only line.
 * With several options in the cart such a page can't say which one it means, so the change is refused.
 */
function lineFor(cart: CartDocument, productId: string, variantId: string | undefined) {
  const lines = cart.items.filter((line) => String(line.product) === productId);
  if (variantId) return lines.find((line) => optionId(line) === variantId);
  if (lines.length > 1) throw new HttpError(409, 'Your cart has several sizes of this product. Reload the page and try again.');
  return lines[0];
}
const lineIds = (req: Request) => ({
  productId: id(req.params.productId, 'productId').toLowerCase(),
  variantId: req.params.variantId === undefined ? undefined : id(req.params.variantId, 'Selling option').toLowerCase(),
});

export const cartController = {
  list: async (req: Request, res: Response) => { res.json(await snapshot(req.user._id)); },
  add: async (req: Request, res: Response) => {
    const count = quantity(req.body);
    const productId = id(req.body.productId, 'productId').toLowerCase();
    const [product] = await publicListings({ ...buyable(), _id: new mongoose.Types.ObjectId(productId) });
    if (!product) throw new HttpError(404, 'Product not found');
    // The stored options, read directly (the stock code and pre-order counts aren't in the public projection).
    const stored = (await realOptions([product._id])).get(productId);
    if (!stored) throw new HttpError(404, 'Product not found');
    const options = activeOptions(stored);
    if (req.body.variantId === undefined && options.length > 1) throw new HttpError(400, `Choose how you want to buy ${product.name} first`);
    const option = req.body.variantId === undefined ? options[0] : activeOption(stored, id(req.body.variantId, 'Selling option').toLowerCase());
    if (!option) throw new HttpError(409, 'That size is no longer available. Choose another one.');
    const limit = buyableNow(option);
    const variantId = String(option._id);
    const preorder = product.variants.find((entry) => String(entry._id) === variantId)?.preorder;
    if (preorder && (limit < 1 || preorder.state !== 'open')) throw new HttpError(409, preorder.state === 'upcoming' ? `Pre-orders for ${product.name} haven't opened yet`
      : preorder.state === 'full' ? `Every ${product.name} on pre-order has been taken` : `${product.name} can't be pre-ordered any more`);
    if (limit < 1) throw new HttpError(409, options.length > 1 ? `${option.label} is out of stock` : 'This product is out of stock');
    res.json(await mutate(req.user._id, (cart) => {
      const line = cart.items.find((entry) => String(entry.product) === productId && optionId(entry) === variantId);
      if (line) line.quantity = Math.min(line.quantity + count, limit);
      else {
        if (cart.items.length >= 50) throw new HttpError(400, 'A cart can contain at most 50 different products');
        cart.items.push({ product: product._id, variant: option._id, quantity: Math.min(count, limit) });
      }
    }));
  },
  update: async (req: Request, res: Response) => {
    const count = quantity(req.body);
    const { productId, variantId } = lineIds(req);
    res.json(await mutate(req.user._id, (cart) => {
      const line = lineFor(cart, productId, variantId);
      if (!line) throw new HttpError(404, 'Cart item not found');
      line.quantity = count;
    }));
  },
  remove: async (req: Request, res: Response) => {
    const { productId, variantId } = lineIds(req);
    res.json(await mutate(req.user._id, (cart) => {
      const removed = lineFor(cart, productId, variantId);
      cart.items = cart.items.filter((line) => line !== removed) as typeof cart.items;
    }));
  },
  clear: async (req: Request, res: Response) => {
    res.json(await mutate(req.user._id, (cart) => { cart.items.splice(0); }));
  },
};
