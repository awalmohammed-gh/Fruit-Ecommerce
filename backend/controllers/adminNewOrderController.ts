/**
 * Placing an order for a customer who phones or visits GreenFarm ("Create Order" on the admin Orders page).
 * Module: orders (platform side). Routes: routes/adminRoutes.ts, all behind orders:write.
 *
 * It is the customer's own order, placed through the same checkout as theirs (services/checkout.ts placeSellerOrder):
 * prices, stock, the delivery fee, tax and GreenFarm's percentage come from the database, the customer gets the usual
 * notice and email, sees it in My Orders and can cancel it, and pays at the door. Staff choose only the customer, the
 * seller, the goods and the address. One order is one seller's, like everywhere else.
 *
 * What is different: the goods come from the request instead of the customer's basket, which is left alone, and the
 * order's history says GreenFarm placed it. Who did it is in the audit log.
 *
 * Privacy: an account is found only by its whole email or phone number, so staff can't browse customers; each account
 * shown is recorded ("customer-viewed") and the search is limited per person (routes/adminRoutes.ts).
 */
import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import { regions } from '../config/regions.js';
import * as validate from '../middleware/validate.js';
import { HttpError } from '../middleware/errors.js';
import Address from '../models/Address.js';
import { recordOperation } from '../models/PlatformOperation.js';
import User from '../models/User.js';
import { auditPlatformOrder } from '../models/VendorActivity.js';
import { checkoutFingerprint, checkoutSeller, checkWaitingLimit, customerAddress, placeSellerOrder, publicSellerQuote, quoteSeller, replayedOrder } from '../services/checkout.js';
import { phonePattern } from '../services/orderList.js';
import { transaction } from '../services/orders.js';
import { forStaff } from '../services/staffOrders.js';
import { adminOrderView } from './adminOrderController.js';

const MATCHES = 5;

/** Where the order goes: one of the customer's saved addresses, or one they gave on the phone (used for this order only). */
function deliveryPlace(body: Record<string, unknown>) {
  if (body.addressId !== undefined) return { addressId: validate.id(body.addressId, 'Delivery address') };
  const { fields } = validate.address(body.address);
  return { address: fields };
}

export const adminNewOrderController = {
  /**
   * GET /api/admin/orders/new/customer?contact= : the account with exactly this email or phone number, with its saved
   * addresses. A phone number can be on more than one account. @returns { customers } (empty when there is none).
   */
  customer: async (req: Request, res: Response) => {
    const contact = typeof req.query.contact === 'string' ? req.query.contact.trim().slice(0, 254) : '';
    const phone = phonePattern(contact, true);
    if (!phone && !contact.includes('@')) throw new HttpError(400, "Enter the customer's whole phone number or email address");
    const users = await User.find({ ...(phone ? { phone } : { email: contact.toLowerCase() }), isActive: { $ne: false } })
      .select('fullName email phone defaultAddress').limit(MATCHES).lean();
    const addresses = await Address.find({ user: { $in: users.map((user) => user._id) } }).sort({ createdAt: -1 }).select('-createdAt -updatedAt -__v').lean();
    await Promise.all(users.map((user) => recordOperation(req.admin, 'customer-viewed', { kind: 'customer', id: String(user._id) })));
    res.json({ customers: users.map(({ defaultAddress, ...user }) => ({
      ...user,
      addresses: addresses.filter((address) => address.user.equals(user._id))
        .map(({ user: _owner, ...address }) => ({ ...address, isDefault: String(address._id) === String(defaultAddress) })),
    })) });
  },

  /**
   * POST /api/admin/orders/new/quote { seller, items, region?, city? } : one seller's goods priced by the server, with the
   * delivery fee to that place (the usual fee without a region). Nothing is reserved. @returns { quote }, like a checkout's.
   */
  quote: async (req: Request, res: Response) => {
    const lines = validate.cartItems(req.body);
    const region = validate.text(req.body, 'region');
    if (region && !regions.includes(region)) throw new HttpError(400, 'Select a valid Ghana region');
    res.json({ quote: publicSellerQuote(await quoteSeller(await checkoutSeller(req.body.seller), lines, region ? { region, city: validate.text(req.body, 'city', { max: 100 }) } : null)) });
  },

  /**
   * POST /api/admin/orders { customer, seller, items, addressId | address, deliveryInstructions, expectedTotal } with an
   * Idempotency-Key: places the order. The same key and request again returns the first order (200).
   * @returns 201 { message, order }. Errors: 400 bad input; 404 customer, seller or address; 409 stock, a route
   * GreenFarm doesn't deliver, a changed total, or a customer with too many orders waiting.
   */
  place: async (req: Request, res: Response) => {
    const checkoutKey = validate.checkoutKey(req.get('Idempotency-Key'));
    if (!checkoutKey) throw new HttpError(400, "We couldn't place this order. Please refresh the page and try again.");
    const lines = validate.cartItems(req.body);
    const customerId = new Types.ObjectId(validate.id(req.body.customer, 'Customer'));
    const place = deliveryPlace(req.body);
    const deliveryInstructions = validate.text(req.body, 'deliveryInstructions', { max: 500 });
    const { expectedTotal } = req.body;
    if (typeof expectedTotal !== 'number' || !Number.isFinite(expectedTotal) || expectedTotal < 0)
      throw new HttpError(400, "We couldn't check the order total. Please refresh the page and try again.");
    const seller = await checkoutSeller(req.body.seller);
    const user = await User.findOne({ _id: customerId, isActive: { $ne: false } }).select('fullName email phone').lean();
    if (!user) throw new HttpError(404, "We couldn't find that customer, or their account is switched off");
    const fingerprint = checkoutFingerprint(seller._id, JSON.stringify([place, lines]), deliveryInstructions, expectedTotal);
    const earlier = await replayedOrder(user._id, checkoutKey, fingerprint);
    const order = earlier ?? await transaction(async (session) => {
      await checkWaitingLimit(user._id, session, (waiting) => `This customer already has ${waiting} orders waiting to be confirmed. Confirm one of them first.`);
      const { place: to, shippingAddress } = place.addressId ? await customerAddress(user._id, place.addressId, session)
        : { place: { region: place.address!.region!, city: place.address!.city }, shippingAddress: place.address! };
      const placed = await placeSellerOrder({
        user, seller, lines, place: to, shippingAddress, deliveryInstructions, checkoutKey, fingerprint, expectedTotal, byStaff: true,
      }, session);
      await auditPlatformOrder(placed, req.admin, 'platform-order-created', session);
      return placed;
    }).catch(async (error: unknown) => {
      // Pressed twice at once: the other request placed it.
      const winner = await replayedOrder(user._id, checkoutKey, fingerprint);
      if (winner) return winner;
      throw error;
    });
    res.status(earlier ? 200 : 201).json({ message: `Order #${order.number} placed for ${user.fullName}`, order: forStaff(await adminOrderView(order), req.admin) });
  },
};
