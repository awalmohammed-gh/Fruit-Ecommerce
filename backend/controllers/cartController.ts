/**
 * Customer-owned carts (/api/cart).
 *
 * Module: cart. Dependencies: models/Cart.ts (product IDs and quantities only), services/publicCatalogue.ts (the
 * public listing projection), config/pricing.ts and config/marketplaceCheckout.ts.
 * Phase 11: with marketplace checkout on, the cart takes any public listing from a seller that is open for orders;
 * off, GreenFarm's catalogue only, as before. Every answer keeps the flat `items` list and adds `groups`: one per
 * seller, in the order the sellers first appear, with that seller's product IDs and server-priced subtotal, delivery
 * fee, tax and total, plus `totals` for the whole cart. Each line also carries `maxQuantity`, the most of it that can
 * be bought now.
 *
 * Security: the cart owner is the signed-in customer (customerAuth); the X-Cart-Owner check in routes/cartRoutes.ts
 * catches a shared cookie switching accounts. Nothing about price, stock or seller is stored or accepted from the
 * client: listings are re-read from the public catalogue on every answer, so an unpublished listing or a closed
 * seller simply drops out. An independent seller's exact stock stays private: lines show at most
 * orderLimits.maxPerProduct, the most one customer may buy.
 */
import mongoose from 'mongoose';
import type { Request, Response } from 'express';
import Cart, { type CartDocument } from '../models/Cart.js';
import Product from '../models/Product.js';
import { greenFarmOwnership } from '../config/vendorOwnership.js';
import { marketplaceCheckout } from '../config/marketplaceCheckout.js';
import { publicListings, type PublicProduct } from '../services/publicCatalogue.js';
import { orderLimits } from '../config/orderLimits.js';
import { orderTotals, roundMoney } from '../config/pricing.js';
import { HttpError } from '../middleware/errors.js';
import { bodyObject, id } from '../middleware/validate.js';

/** The listings the cart may hold: every public listing with marketplace checkout on, GreenFarm's otherwise. */
const buyable = () => marketplaceCheckout() ? {} : greenFarmOwnership;

/** The real stock of these products (the public projection masks independent sellers'). Reads: Product, stock only. */
async function stockOf(ids: mongoose.Types.ObjectId[]) {
  const rows = ids.length ? await Product.find({ _id: { $in: ids } }).select('stock').lean() : [];
  return new Map(rows.map((row) => [String(row._id), row.stock ?? 0]));
}

const cents = (value: number) => Math.round(value * 100);

/**
 * The customer's cart as the storefront shows it: the lines whose listings can still be bought, each with its
 * public product and `maxQuantity`, grouped by seller with server-priced totals (config/pricing.ts orderTotals, per
 * seller, the same as checkout).
 * Reads: Cart, the public catalogue and Product stock.
 */
async function snapshot(userId: mongoose.Types.ObjectId) {
  const cart = await Cart.findOne({ user: userId });
  const ids = cart?.items.map(line => line.product) ?? [];
  // Cart products inherit the public projection and are limited to the listings enabled for checkout.
  const [products, stock] = ids.length
    ? await Promise.all([publicListings({ ...buyable(), _id: { $in: ids } }), stockOf(ids)])
    : [[] as PublicProduct[], new Map<string, number>()];
  const byId = new Map(products.map((product) => [String(product._id), product]));
  const items = (cart?.items ?? []).flatMap((line) => {
    const product = byId.get(String(line.product));
    if (!product) return [];
    const maxQuantity = Math.max(0, Math.min(stock.get(String(product._id)) ?? 0, orderLimits.maxPerProduct));
    return [{ product, quantity: line.quantity, maxQuantity, lineTotal: roundMoney(cents(product.price) * line.quantity / 100) }];
  });
  const groups = new Map<string, { seller: PublicProduct['seller']; productIds: string[]; pesewas: number }>();
  for (const item of items) {
    const group = groups.get(item.product.seller.slug) ?? { seller: item.product.seller, productIds: [], pesewas: 0 };
    group.productIds.push(String(item.product._id));
    group.pesewas += cents(item.lineTotal);
    groups.set(item.product.seller.slug, group);
  }
  const parts = [...groups.values()].map(({ seller, productIds, pesewas }) => ({ seller, productIds, ...orderTotals(pesewas / 100) }));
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
      return snapshot(userId);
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

export const cartController = {
  list: async (req: Request, res: Response) => { res.json(await snapshot(req.user._id)); },
  add: async (req: Request, res: Response) => {
    const count = quantity(req.body);
    const productId = id(req.body.productId, 'productId').toLowerCase();
    const [product] = await publicListings({ ...buyable(), _id: new mongoose.Types.ObjectId(productId) });
    if (!product) throw new HttpError(404, 'Product not found');
    // The real stock, not the public projection's masked figure for independent sellers.
    const stock = (await stockOf([product._id])).get(String(product._id)) ?? 0;
    if (stock < 1) throw new HttpError(409, 'This product is out of stock');
    res.json(await mutate(req.user._id, (cart) => {
      const line = cart.items.find((entry) => String(entry.product) === productId);
      const limit = Math.min(stock, orderLimits.maxPerProduct);
      if (line) line.quantity = Math.min(line.quantity + count, limit);
      else {
        if (cart.items.length >= 50) throw new HttpError(400, 'A cart can contain at most 50 different products');
        cart.items.push({ product: product._id, quantity: Math.min(count, limit) });
      }
    }));
  },
  update: async (req: Request, res: Response) => {
    const count = quantity(req.body);
    const productId = id(req.params.productId, 'productId').toLowerCase();
    res.json(await mutate(req.user._id, (cart) => {
      const line = cart.items.find((entry) => String(entry.product) === productId);
      if (!line) throw new HttpError(404, 'Cart item not found');
      line.quantity = count;
    }));
  },
  remove: async (req: Request, res: Response) => {
    const productId = id(req.params.productId, 'productId').toLowerCase();
    res.json(await mutate(req.user._id, (cart) => {
      cart.items = cart.items.filter((line) => String(line.product) !== productId) as typeof cart.items;
    }));
  },
  clear: async (req: Request, res: Response) => {
    res.json(await mutate(req.user._id, (cart) => { cart.items.splice(0); }));
  },
};
