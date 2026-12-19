/**
 * Vendor checkout API (/api/checkout/:vendorSlug): one seller's quote and placing one seller's order.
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

/** The body of a place-order request: address, instructions and the reviewed total. Nothing else is read. */
function orderRequest(body: unknown) {
  validate.bodyObject(body);
  const addressId = validate.id(body.addressId, 'Delivery address');
  const deliveryInstructions = validate.text(body, 'deliveryInstructions', { max: 500 });
  const expectedTotal = body.expectedTotal;
  if (typeof expectedTotal !== 'number' || !Number.isFinite(expectedTotal) || expectedTotal < 0)
    throw new HttpError(400, "We couldn't check your order total. Please refresh the page and try again.");
  return { addressId, deliveryInstructions, expectedTotal };
}

export const checkoutController = {
  /**
   * GET /api/checkout/:vendorSlug/quote?addressId= : this seller's items from the customer's cart, priced from the
   * database, with the delivery fee to the chosen address (the default fee, and `delivery: null`, without one).
   * Informational only: nothing is reserved, and prices are checked again when the order is placed.
   * @returns 200 { quote } (services/checkout.ts publicSellerQuote). 404 an unknown or closed seller, or an
   * address that isn't the customer's.
   */
  quote: async (req: Request, res: Response) => {
    const seller = await checkoutSeller(req.params.vendorSlug);
    const addressId = req.query.addressId === undefined || req.query.addressId === '' ? null : validate.id(req.query.addressId, 'Delivery address');
    const [address, { lines }] = await Promise.all([
      addressId ? customerAddress(req.user._id, addressId) : null,
      sellerCart(req.user._id, seller._id),
    ]);
    res.json({ quote: publicSellerQuote(await quoteSeller(seller, lines, address?.region ?? null)) });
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
    const fingerprint = checkoutFingerprint(seller._id, input.addressId, input.deliveryInstructions, input.expectedTotal);
    // The same checkout sent again (a double click, a retry after a lost answer) gets the first order back.
    const earlier = await replayedOrder(user._id, checkoutKey, fingerprint);
    if (earlier) return void res.json({ message: 'Order placed', order: present(earlier, 'customer') });
    const placed = await transaction(async (session) => {
      await checkWaitingLimit(user._id, session);
      const { region, shippingAddress } = await customerAddress(user._id, input.addressId, session);
      const { cart, lines } = await sellerCart(user._id, seller._id, session);
      return placeSellerOrder({
        user, seller, lines, toRegion: region, shippingAddress, cart,
        deliveryInstructions: input.deliveryInstructions, expectedTotal: input.expectedTotal, checkoutKey, fingerprint,
      }, session);
    }).catch(async (error: unknown) => {
      // Two sends at once and the other won: its order holds the key (unique per customer). The loser may fail on
      // that key, on stock the winner took, or on the emptied basket, so any failure checks for the winner first.
      const winner = await replayedOrder(user._id, checkoutKey, fingerprint);
      if (winner) return winner;
      throw error;
    });
    const order = await withPartner(Order.findOne({ _id: placed._id, user: user._id }).select('+deliveryOtp'));
    res.status(201).json({ message: 'Order placed', order: present(order ?? placed, 'customer') });
  },
};
