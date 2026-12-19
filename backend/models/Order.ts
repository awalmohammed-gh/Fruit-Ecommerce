/**
 * One seller's order, with customer and fulfilment snapshots for authorized workflows.
 *
 * Vendor checkout: every checkout creates one Order owned by one seller (vendorId), carrying the storefront's
 * Idempotency-Key (checkoutKey, unique per customer) and a fingerprint of the request (checkoutFingerprint), so a
 * repeated send returns this order and a reused key with a different request is refused (services/checkout.ts).
 * Orders written under a CustomerOrder receipt (parentOrderId) by Phase 11's combined checkout stay valid; no new ones
 * are created. Orders from before Phase 11 have neither.
 *
 * As a checkout order is saved (new, with a seller, inside a transaction) it re-checks that its seller is open
 * (independent sellers through the registry write lock) and that every line is an available listing that seller
 * owns, and records the seller's name and slug (vendorSnapshot). A receipt's order must also be the same customer's.
 * Writes outside a transaction (test fixtures, platform imports) are trusted platform writes and skip the check.
 */
import mongoose, { type HydratedDocument, type InferSchemaType } from 'mongoose';
import { GREENFARM_VENDOR_ID, ownedByVendor, vendorOwnerField } from '../config/vendorOwnership.js';
import CustomerOrder from './CustomerOrder.js';
import Product, { listingAvailability } from './Product.js';
import Vendor, { availableVendorStatus, lockSellingVendor } from './Vendor.js';
import { DELIVERY_STATUSES } from './DeliveryAssignment.js';

// Packed means ready for delivery; Assigned onwards follows the delivery partner's progress.
export const ORDER_STATUSES = ['Order Placed', 'Confirmed', 'Packed', 'Assigned', 'Out for Delivery', 'Delivered', 'Cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const FINAL_STATUSES: OrderStatus[] = ['Delivered', 'Cancelled'];
// The customer only sees the delivery code once a partner is on the way to them.
export const OTP_VISIBLE_STATUSES: OrderStatus[] = ['Assigned', 'Out for Delivery'];
// Management can assign a partner once the order is confirmed.
export const READY_FOR_DELIVERY: OrderStatus[] = ['Confirmed', 'Packed', 'Assigned', 'Out for Delivery'];
// Until a GreenFarm rider has it, the customer can choose to send their own rider to collect the order instead.
export const BEFORE_RIDER: OrderStatus[] = ['Order Placed', 'Confirmed', 'Packed'];
// A customer's own rider can collect once GreenFarm has confirmed the order.
export const READY_FOR_COLLECTION: OrderStatus[] = ['Confirmed', 'Packed'];
export const FULFILMENTS = ['delivery', 'pickup'] as const;

const money = { type: Number, required: true, min: 0 };

// Items and address are copied onto the order so later product or address edits don't rewrite history.
const item = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  name: { type: String, required: true },
  image: { type: String, required: true },
  unit: { type: String, required: true },
  price: money,
  quantity: { type: Number, required: true, min: 1 },
}, { _id: false });

const schema = new mongoose.Schema({
  vendorId: vendorOwnerField(),
  // The checkout receipt this order belongs to (Phase 11). Orders placed before then have none.
  parentOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'CustomerOrder', immutable: true },
  vendorSnapshot: { type: new mongoose.Schema({
    name: { type: String, required: true, maxlength: 120 },
    slug: { type: String, required: true, maxlength: 60 },
  }, { _id: false }), immutable: true },
  // Short reference shown to people ("#D67DAC12") and searchable by admins.
  number: { type: String, index: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  customer: { name: { type: String, required: true }, email: { type: String, required: true }, phone: { type: String, default: '' } },
  items: { type: [item], validate: { validator: (items: unknown[]) => items.length > 0, message: 'An order needs at least one item' } },
  shippingAddress: {
    label: String, fullName: String, phone: String, addressLine1: String, addressLine2: String,
    city: String, region: String, digitalAddress: String, landmark: String, country: String,
  },
  deliveryInstructions: { type: String, trim: true, maxlength: 500, default: '' },
  paymentMethod: { type: String, enum: ['cash'], required: true },
  isPaid: { type: Boolean, default: false },
  paidAt: { type: Date, default: null },
  subtotal: money, deliveryFee: money, tax: money, total: money,
  status: { type: String, enum: ORDER_STATUSES, default: 'Order Placed', index: true },
  statusHistory: [{ _id: false, status: { type: String, enum: ORDER_STATUSES, required: true }, note: { type: String, default: '' }, timestamp: { type: Date, default: Date.now } }],
  cancelReason: { type: String, default: '' },
  // The current partner and assignment. Past assignments stay in the DeliveryAssignment collection.
  deliveryPartner: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryPartner', default: null, index: true },
  assignment: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryAssignment', default: null },
  // Mirrors the latest assignment; kept separate from payment (isPaid) and from the order status.
  deliveryStatus: { type: String, enum: [...DELIVERY_STATUSES, null], default: null },
  // "pickup": the customer sends their own rider, who gives the order number and the code (deliveryOtp) at the store.
  fulfilment: { type: String, enum: FULFILMENTS, default: 'delivery' },
  pickup: {
    type: new mongoose.Schema({
      riderName: { type: String, required: true, trim: true, maxlength: 80 },
      riderPhone: { type: String, required: true, trim: true, maxlength: 25 },
      requestedAt: { type: Date, default: Date.now },
    }, { _id: false }),
    default: null,
  },
  // GreenFarm told the customer no rider is free yet (with an optional note). Cleared once a rider is assigned.
  riderNotice: {
    type: new mongoose.Schema({ note: { type: String, trim: true, maxlength: 300, default: '' }, at: { type: Date, default: Date.now } }, { _id: false }),
    default: null,
  },
  // Never sent to admins or partners; the partner (or the customer's own rider) must get it from the customer.
  deliveryOtp: { type: String, required: true, select: false },
  liveLocation: { lat: Number, lng: Number, updatedAt: Date },
  // The storefront's ID for the checkout attempt that created this order, so sending it twice creates one order.
  checkoutKey: { type: String, select: false },
  // A hash of what that checkout asked for (seller, address, instructions, expected total), so the same key can't
  // stand for a different request.
  checkoutFingerprint: { type: String, select: false },
  // Set once stock has been put back, so a cancelled order can never restock twice.
  stockRestored: { type: Boolean, default: false, select: false },
}, { timestamps: true });

schema.pre('validate', async function () {
  if (!this.number) this.number = String(this._id).slice(-8).toUpperCase();
  if (!this.isNew || !this.vendorId || !this.user) return;
  const session = this.$session();
  if (this.parentOrderId) {
    if (!session?.inTransaction()) {
      this.invalidate('parentOrderId', 'Grouped orders must be created in a checkout transaction');
      return;
    }
    // Grouped checkout owns the replay key on the parent, and only groups this customer's orders.
    if (this.checkoutKey || !await CustomerOrder.exists({
      _id: this.parentOrderId, user: this.user, paymentMethod: this.paymentMethod,
    }).session(session)) {
      this.invalidate('parentOrderId', 'Choose a checkout for this customer and payment method without a separate child checkout key');
      return;
    }
  } else if (!session?.inTransaction()) return;
  // GreenFarm has no platform lifecycle changes to serialize with, so its checkouts don't all queue on one registry
  // row (the same rule as reserveStock); an independent seller is locked.
  const vendor = this.vendorId.equals(GREENFARM_VENDOR_ID)
    ? await Vendor.findOne({ _id: this.vendorId, ...availableVendorStatus }).select('name slug').session(session).lean()
    : await lockSellingVendor(this.vendorId, session);
  if (!vendor) {
    this.invalidate('vendorId', 'Choose an approved vendor that is accepting orders');
    return;
  }
  const productIds = [...new Set(this.items.map(line => String(line.product)))];
  const ownedProducts = await Product.countDocuments({
    _id: { $in: productIds }, ...ownedByVendor(this.vendorId), ...listingAvailability(this.vendorId),
  }).session(session);
  if (ownedProducts !== productIds.length) {
    this.invalidate('items', 'Every line must be a published, approved listing owned by the order vendor');
    return;
  }
  this.vendorSnapshot = { name: vendor.name, slug: vendor.slug };
});

schema.index({ createdAt: -1 });
schema.index({ user: 1, checkoutKey: 1 }, { unique: true, partialFilterExpression: { checkoutKey: { $type: 'string' } } });
schema.index({ status: 1, createdAt: 1 });
schema.index({ 'customer.email': 1 });
schema.index({ vendorId: 1, _id: -1 }); // bounded vendor order history by cursor
schema.index({ user: 1, createdAt: -1 }); // the customer's order history, newest first (My Orders)
schema.index({ vendorId: 1, status: 1, _id: -1 }); // a seller's orders at one stage (Seller Center filters)
schema.index({ parentOrderId: 1, vendorId: 1 }, { unique: true, partialFilterExpression: { parentOrderId: { $type: 'objectId' } } });

export type OrderDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export default mongoose.model('Order', schema);
