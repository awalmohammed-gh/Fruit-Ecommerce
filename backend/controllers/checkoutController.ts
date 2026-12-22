/**
 * Checkout API. One checkout (since 2026-12-22): GET /api/checkout/quote and POST /api/checkout/orders check out
 * every seller in the basket at once (services/oneCheckout.ts); the storefront's /checkout page uses them.
 * Vendor checkout (/api/checkout/:vendorSlug): one seller's quote and placing one seller's order, kept for pages and
 * links from before.
 *
 * Module: orders (customer API). Routes: routes/checkoutRoutes.ts. Dependencies: services/checkout.ts (all the
 * checkout rules), services/orders.ts (transaction, present), middleware/validate.ts.
 * The storefront's checkout page (frontend/src/pages/Checkout.tsx) calls quote when it opens and whenever the
 * customer picks another address, and place when they press "Place order".
 *
 * What the browser sends: the seller's slug (in the address), the chosen address ID, delivery instructions, the total
 * it showed the customer (`expectedTotal`, compared only) and an Idempotency-Key header. Which products, quantities,
 * prices, delivery fee and seller the order has all come from the database and the customer's server cart.
 *
 * Pre-orders: the same two endpoints with `mode` "preorder" (?mode= for the quote, in the body to place). Placing one
 * also needs `acceptedTerms` true and `expectedTerms`, the key from the quote, which stands for the dates the customer
 * was shown. Without `mode` everything means goods in stock, so a page opened before pre-orders existed keeps working.
 *
 * Security: customerAuth sets req.user; every read is scoped to that customer (cart, address, earlier orders). The
 * seller must be approved and open (checkoutSeller). Errors say what the customer can do, without internal details.
 */
import type { Request, Response } from 'express';
import * as validate from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import { present, transaction, withPartner } from '../services/orders.js';
import Order from '../models/Order.js';
import {
  checkWaitingLimit, checkoutFingerprint, checkoutSeller, customerAddress, placeSellerOrder, publicSellerQuote,
  quoteSeller, replayedOrder, sellerCart,
} from '../services/checkout.js';
import { oneCheckoutFingerprint, placeAll, presentOneCheckout, publicOneQuote, quoteAll, replayedCheckout } from '../services/oneCheckout.js';
import type { SaleMode } from '../services/preorders.js';

/** Which of the seller's lines are being checked out. @throws 400 for anything but "now" or "preorder". */
function saleMode(value: unknown): SaleMode {
  if (value === undefined || value === '' || value === 'now') return 'now';
  if (value !== 'preorder') throw new HttpError(400, 'Choose what to check out from your basket');
  return value;
}

/** The body of a place-order request: address, instructions and the reviewed total. Nothing else is read. */
function orderRequest(body: unknown) {
  validate.bodyObject(body);
  const addressId = validate.id(body.addressId, 'Delivery address');
  const deliveryInstructions = validate.text(body, 'deliveryInstructions', { max: 500 });
  const expectedTotal = body.expectedTotal;
  if (typeof expectedTotal !== 'number' || !Number.isFinite(expectedTotal) || expectedTotal < 0)
    throw new HttpError(400, "We couldn't check your order total. Please refresh the page and try again.");
  const mode = saleMode(body.mode);
  if (mode === 'now') return { mode, addressId, deliveryInstructions, expectedTotal };
  if (body.acceptedTerms !== true) throw new HttpError(400, 'Tick that you understand the date is an estimate before you place your pre-order');
  return { mode, addressId, deliveryInstructions, expectedTotal, expectedTerms: validate.text(body, 'expectedTerms', { required: true, max: 60 }) };
}

/**
 * The body of a one-checkout request: address, instructions, the reviewed total and, when the basket has pre-orders,
 * the dates key the customer was shown (`expectedTerms`) with `acceptedTerms` true. Nothing else is read.
 */
function oneRequest(body: unknown) {
  validate.bodyObject(body);
  const addressId = validate.id(body.addressId, 'Delivery address');
  const deliveryInstructions = validate.text(body, 'deliveryInstructions', { max: 500 });
  const expectedTotal = body.expectedTotal;
  if (typeof expectedTotal !== 'number' || !Number.isFinite(expectedTotal) || expectedTotal < 0)
    throw new HttpError(400, "We couldn't check your order total. Please refresh the page and try again.");
  const expectedTerms = body.expectedTerms === undefined || body.expectedTerms === null || body.expectedTerms === '' ? null
    : validate.text(body, 'expectedTerms', { required: true, max: 60 });
  if (expectedTerms && body.acceptedTerms !== true) throw new HttpError(400, 'Tick that you understand the pre-order dates are estimates before you place your order');
  return { addressId, deliveryInstructions, expectedTotal, expectedTerms };
}

export const checkoutController = {
  /**
   * GET /api/checkout/quote?addressId= : everything in the customer's basket, every seller, priced from the database:
   * each seller's part, how the parts are delivered (together or on their own), the fees to the chosen address (the
   * default fee, and `delivery: null`, without one) and the totals. Nothing is reserved.
   * @returns 200 { quote } (services/oneCheckout.ts publicOneQuote). 404 for an address that isn't the customer's.
   */
  quoteAll: async (req: Request, res: Response) => {
    const addressId = req.query.addressId === undefined || req.query.addressId === '' ? null : validate.id(req.query.addressId, 'Delivery address');
    const address = addressId ? await customerAddress(req.user._id, addressId) : null;
    res.json({ quote: publicOneQuote(await quoteAll(req.user._id, address?.region ?? null)) });
  },
  /**
   * POST /api/checkout/orders : places everything in the basket with one press: one order per seller (and per seller's
   * pre-orders), under one receipt (two with pre-orders). Needs the Idempotency-Key header.
   * Same key and request again: 200 with the first checkout. Same key, different request: 422.
   * @returns 201 { message, checkout, now, preorder } (the receipts as the customer sees them).
   * Errors: 400 bad input or a missing key; 404 address; 409 problems (stock, availability, an undelivered route, a
   * changed total or pre-order date with the new `quote`, a changed basket, an empty basket, too many orders waiting).
   */
  placeAll: async (req: Request, res: Response) => {
    const checkoutKey = validate.checkoutKey(req.get('Idempotency-Key'));
    if (!checkoutKey) throw new HttpError(400, "We couldn't place this order. Please refresh the page and try again.");
    const input = oneRequest(req.body);
    const user = req.user;
    const fingerprint = oneCheckoutFingerprint(input.addressId, input.deliveryInstructions, input.expectedTotal, input.expectedTerms);
    // The same checkout sent again (a double click, a retry after a lost answer) gets the first one back.
    const earlier = await replayedCheckout(user._id, checkoutKey, fingerprint);
    const placed = earlier ?? await transaction((session) => placeAll({ user, ...input, checkoutKey, fingerprint }, session)).catch(async (error: unknown) => {
      // Two sends at once and the other won: its receipt holds the key. The loser may fail on that key, on stock the
      // winner took or on the emptied basket, so any failure looks for the winner first.
      const winner = await replayedCheckout(user._id, checkoutKey, fingerprint);
      if (winner) return winner;
      throw error;
    });
    const shown = await presentOneCheckout(user._id, placed._id);
    res.status(earlier ? 200 : 201).json({ message: 'Order placed', ...shown });
  },
  /**
   * GET /api/checkout/:vendorSlug/quote?addressId= : this seller's items from the customer's cart, priced from the
   * database, with the delivery fee to the chosen address (the default fee, and `delivery: null`, without one).
   * Informational only: nothing is reserved, and prices are checked again when the order is placed.
   * @returns 200 { quote } (services/checkout.ts publicSellerQuote). 404 an unknown or closed seller, or an
   * address that isn't the customer's.
   */
  quote: async (req: Request, res: Response) => {
    const mode = saleMode(req.query.mode);
    const seller = await checkoutSeller(req.params.vendorSlug);
    const addressId = req.query.addressId === undefined || req.query.addressId === '' ? null : validate.id(req.query.addressId, 'Delivery address');
    const [address, { lines }] = await Promise.all([
      addressId ? customerAddress(req.user._id, addressId) : null,
      sellerCart(req.user._id, seller._id, mode),
    ]);
    res.json({ quote: publicSellerQuote(await quoteSeller(seller, lines, address?.region ?? null, null, mode === 'preorder' ? req.user._id : null)) });
  },
  /**
   * POST /api/checkout/:vendorSlug/orders : places this seller's order from the customer's cart.
   * Same Idempotency-Key and request again: 200 with the first order. Same key, different request: 422.
   * @returns 201 { message, order } (the customer's view, services/orders.ts present).
   * Errors: 400 bad input or a missing key; 404 seller or address; 409 problems (stock, availability, delivery
   * route, a changed total with the new `quote`, a changed basket, or too many orders waiting for confirmation).
   */
  place: async (req: Request, res: Response) => {
    const checkoutKey = validate.checkoutKey(req.get('Idempotency-Key'));
    if (!checkoutKey) throw new HttpError(400, "We couldn't place this order. Please refresh the page and try again.");
    const input = orderRequest(req.body);
    const seller = await checkoutSeller(req.params.vendorSlug);
    const user = req.user;
    const fingerprint = checkoutFingerprint(seller._id, input.addressId, input.deliveryInstructions, input.expectedTotal, input.expectedTerms);
    // The same checkout sent again (a double click, a retry after a lost answer) gets the first order back.
    const earlier = await replayedOrder(user._id, checkoutKey, fingerprint);
    const message = input.mode === 'preorder' ? 'Pre-order placed' : 'Order placed';
    if (earlier) return void res.json({ message, order: present(earlier, 'customer') });
    const placed = await transaction(async (session) => {
      // Pre-orders have their own limit (services/preorders.ts), so they never block everyday shopping.
      if (input.mode === 'now') await checkWaitingLimit(user._id, session);
      const { region, shippingAddress } = await customerAddress(user._id, input.addressId, session);
      const { cart, lines } = await sellerCart(user._id, seller._id, input.mode, session);
      return placeSellerOrder({
        user, seller, lines, toRegion: region, shippingAddress, cart,
        deliveryInstructions: input.deliveryInstructions, expectedTotal: input.expectedTotal, expectedTerms: input.expectedTerms, checkoutKey, fingerprint,
      }, session);
    }).catch(async (error: unknown) => {
      // Two sends at once and the other won: its order holds the key (unique per customer). The loser may fail on
      // that key, on stock the winner took, or on the emptied basket, so any failure checks for the winner first.
      const winner = await replayedOrder(user._id, checkoutKey, fingerprint);
      if (winner) return winner;
      throw error;
    });
    const order = await withPartner(Order.findOne({ _id: placed._id, user: user._id }).select('+deliveryOtp'));
    res.status(201).json({ message, order: present(order ?? placed, 'customer') });
  },
};
