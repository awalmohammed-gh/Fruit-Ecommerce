/**
 * One seller's order, with customer and fulfilment snapshots for authorized workflows.
 *
 * Vendor checkout: every checkout creates one Order owned by one seller (vendorId), carrying the storefront's
 * Idempotency-Key (checkoutKey, unique per customer) and a fingerprint of the request (checkoutFingerprint), so a
 * repeated send returns this order and a reused key with a different request is refused (services/checkout.ts).
 * Orders written under a CustomerOrder receipt (parentOrderId) by Phase 11's combined checkout stay valid. Orders from
 * before Phase 11 have neither.
 * One checkout (since 2026-12-22, services/oneCheckout.ts) writes one seller order per seller under a receipt again.
 * Sellers whose goods are collected in the same region form one trip (`trip`): one rider collects every part, the
 * customer gives one code (the parts share deliveryOtp) and pays once for all of them (services/trips.ts). Each part
 * stays its seller's own order: its items, amounts, commission, payment record and payout.
 *
 * As a checkout order is saved (new, with a seller, inside a transaction) it re-checks that its seller is open
 * (independent sellers through the registry write lock) and that every line is an available listing that seller
 * owns, and records the seller's name and slug (vendorSnapshot). A receipt's order must also be the same customer's.
 * Writes outside a transaction (test fixtures, platform imports) are trusted platform writes and skip the check.
 *
 * Phase 12 (order integrity):
 * - One Order is both the customer's purchase and the seller's order: it holds the customer, reference (number),
 *   seller, items, amounts, delivery address and progress, payment method and payment status. Phase 11 receipts
 *   (CustomerOrder) are the only parents; their overall status is worked out from their orders (services/orders.ts).
 * - ORDER_TRANSITIONS is the one list of allowed status changes and who may make each. services/orders.ts setStatus
 *   checks it on every change, whoever makes it (customer, seller, platform staff, rider, automatic cancel).
 * - Pre-orders are orders too: they start as "Pre-ordered", which nothing but recorded goods (services/
 *   preorderFulfilment.ts, actor "system") can move to Confirmed. `preorder` has the dates the customer agreed to, what
 *   changed since, and which lines' goods have come. Such an order is no sale yet: figures use NOT_SALES.
 * - payment says how a GreenFarm rider was paid at the door: cash (held by the rider until the office counts it) or
 *   mobile money (checked by the office). Written with the Delivered status, never before (services/riderPayments.ts).
 *   Orders delivered before this, and those collected at the store, have isPaid and paidAt only.
 * - commission, riderShare, payout and refunded are for GreenFarm's and the seller's money (services/commission.ts,
 *   sellerEarnings.ts, refunds.ts). They never change what the customer was charged.
 * - cancelCode says who cancelled; cancelReason is the sentence people read.
 * - Items and amounts are fixed once the order is created (immutable), so prices stay as they were at checkout.
 * Module: orders. Used by every order controller and services/orders.ts, checkout.ts and delivery.ts.
 *
 * Phase 16: indexes are chosen from measured queries (backend/DATABASE_INDEXES.md); each says what it serves.
 * The single-field user and status indexes were dropped from the schema: compound indexes start with those fields.
 */
import mongoose, { type HydratedDocument, type InferSchemaType } from 'mongoose';
import { GREENFARM_VENDOR_ID, ownedByVendor, vendorOwnerField } from '../config/vendorOwnership.js';
import CustomerOrder from './CustomerOrder.js';
import { activeOption } from './productOptions.js';
import Product, { listingAvailability } from './Product.js';
import Vendor, { availableVendorStatus, lockSellingVendor } from './Vendor.js';
import { DELIVERY_STATUSES } from './DeliveryAssignment.js';

// Packed means ready for delivery; Assigned onwards follows the delivery partner's progress.
// Pre-ordered waits for goods that haven't come; every other order starts at Order Placed.
export const ORDER_STATUSES = ['Pre-ordered', 'Order Placed', 'Confirmed', 'Packed', 'Assigned', 'Out for Delivery', 'Delivered', 'Cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
/** The stages the admin pages group orders by. */
export const STAGES: Record<string, OrderStatus[]> = {
  preorders: ["Pre-ordered"],
  pending: ["Order Placed", "Confirmed"],
  processing: ["Packed", "Assigned", "Out for Delivery"],
  completed: ["Delivered"],
  cancelled: ["Cancelled"],
};
export const FINAL_STATUSES: OrderStatus[] = ['Delivered', 'Cancelled'];
/** Orders no sales figure counts: cancelled ones, and pre-orders whose goods haven't come. */
export const NOT_SALES: OrderStatus[] = ['Pre-ordered', 'Cancelled'];
// The customer only sees the delivery code once a partner is on the way to them.
export const OTP_VISIBLE_STATUSES: OrderStatus[] = ['Assigned', 'Out for Delivery'];
// Management can assign a partner once the order is confirmed.
export const READY_FOR_DELIVERY: OrderStatus[] = ['Confirmed', 'Packed', 'Assigned', 'Out for Delivery'];
// Until a GreenFarm rider has it, the customer can choose to send their own rider to collect the order instead.
export const BEFORE_RIDER: OrderStatus[] = ['Order Placed', 'Confirmed', 'Packed'];
// A customer's own rider can collect once GreenFarm has confirmed the order.
export const READY_FOR_COLLECTION: OrderStatus[] = ['Confirmed', 'Packed'];
export const FULFILMENTS = ['delivery', 'pickup'] as const;

/** Who changes an order's status: the customer, the seller's team, platform staff, a GreenFarm rider, or the system. */
export type OrderActor = 'customer' | 'seller' | 'admin' | 'rider' | 'system';
/**
 * The allowed status changes and who may make each. Anything not listed is refused, so an order never moves
 * backwards except where a delivery goes back to platform staff, and Delivered and Cancelled are final.
 * - Pre-ordered → Confirmed by the system only: every line's goods were recorded as arrived and set aside for it.
 * - Order Placed → Cancelled by the system: not confirmed in time (services/orders.ts cancelUnconfirmedOrders).
 * - Confirmed or Packed → Delivered by staff: handed to the customer's own rider after checking the pickup code.
 * - Out for Delivery → Delivered by staff: only when the customer can't give the code, after phoning them
 *   (controllers/riderPaymentController.ts complete, with a reason). The order status menu never offers it.
 * - Confirmed or Packed → Assigned, and Out for Delivery → Assigned: staff assign or reassign a rider.
 * - Assigned or Out for Delivery → Packed by a rider: the rider declined or the delivery failed; staff assign again.
 * - Seller cancels are further limited to orders without an active rider (controllers/vendorOrdersController.ts).
 */
export const ORDER_TRANSITIONS: Record<OrderStatus, Partial<Record<OrderStatus, readonly OrderActor[]>>> = {
  'Pre-ordered': { Confirmed: ['system'], Cancelled: ['customer', 'seller', 'admin'] },
  'Order Placed': { Confirmed: ['seller', 'admin'], Cancelled: ['customer', 'seller', 'admin', 'system'] },
  Confirmed: { Packed: ['seller', 'admin'], Assigned: ['admin'], Delivered: ['admin'], Cancelled: ['customer', 'seller', 'admin'] },
  Packed: { Assigned: ['admin'], Delivered: ['admin'], Cancelled: ['seller', 'admin'] },
  Assigned: { 'Out for Delivery': ['rider'], Packed: ['rider'], Cancelled: ['admin'] },
  'Out for Delivery': { Delivered: ['rider', 'admin'], Packed: ['rider'], Assigned: ['admin'], Cancelled: ['admin'] },
  Delivered: {},
  Cancelled: {},
};

/** Whether `actor` may move an order from `from` to `to` (ORDER_TRANSITIONS). */
export const canTransition = (from: string, to: OrderStatus, actor: OrderActor) =>
  !!ORDER_TRANSITIONS[from as OrderStatus]?.[to]?.includes(actor);

/** The statuses from which `actor` may move an order to `to`, e.g. what a customer can still cancel. */
export const statusesAllowing = (to: OrderStatus, actor: OrderActor) =>
  ORDER_STATUSES.filter(from => canTransition(from, to, actor));

/** unpaid, paid (money collected), or void: cancelled before any money was taken. Worked out, never stored. */
export type PaymentStatus = 'unpaid' | 'paid' | 'void';
export const paymentStatus = (order: { isPaid?: boolean | null; status?: string | null }): PaymentStatus =>
  order.isPaid ? 'paid' : order.status === 'Cancelled' ? 'void' : 'unpaid';

// Amounts are fixed at checkout: no later change (admin screen, price edit or bug) can rewrite what was charged.
const money = { type: Number, required: true, min: 0, immutable: true };

// Items and address are copied onto the order so later product or address edits don't rewrite history. Each item
// field is fixed too, so an update to one line (items.0.price) is ignored like an update to the whole list.
const fixed = { required: true, immutable: true } as const;
const item = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', ...fixed },
  name: { type: String, ...fixed },
  image: { type: String, ...fixed },
  // The selling option's label at checkout ("5kg bag"): what every order page and email shows.
  unit: { type: String, ...fixed },
  price: money,
  // How many of the option, so two 5kg bags are 2.
  quantity: { type: Number, min: 1, ...fixed },
  // The option bought, so a cancelled order restocks exactly it. Orders from before options existed have none of these.
  variant: { type: mongoose.Schema.Types.ObjectId, immutable: true },
  sellingUnit: { type: String, immutable: true, maxlength: 40 },
  packageQuantity: { type: Number, immutable: true },
  measurementUnit: { type: String, immutable: true, maxlength: 10 },
  approximate: { type: Boolean, immutable: true },
  // A pack's contents (12 bottles; packageQuantity is then the size of each) and "small", "medium" or "large".
  itemCount: { type: Number, immutable: true },
  itemUnit: { type: String, immutable: true, maxlength: 40 },
  sizeName: { type: String, immutable: true, maxlength: 10 },
  sku: { type: String, immutable: true, maxlength: 40 },
  // GreenFarm's percentage of this line and what it came to, decided at checkout (services/commission.ts). 0 is a real
  // percentage; orders from before percentages existed have neither.
  commissionRate: { type: Number, min: 0, immutable: true },
  commission: { type: Number, min: 0, immutable: true },
  // Which rule gave that percentage: the place it was set (RateSource), the price range in pesewas if one decided it, and
  // the product's category that day. Missing before the start date, on GreenFarm's own goods and on older orders.
  commissionRule: { type: new mongoose.Schema({
    from: { type: String, enum: ['size', 'product', 'category', 'normal', 'none'], ...fixed },
    category: { type: String, maxlength: 60, immutable: true },
    band: { type: new mongoose.Schema({ from: { type: Number, ...fixed }, below: { type: Number, default: null, immutable: true } }, { _id: false }), immutable: true },
  }, { _id: false }), immutable: true },
}, { _id: false });

/** Who cancelled an order. Orders cancelled before this existed have only the cancelReason text. */
export const CANCEL_CODES = ['customer', 'seller', 'greenfarm', 'automatic'] as const;
export type CancelCode = typeof CANCEL_CODES[number];

// A pre-order's promise. Each line is fixed except for its date and whether its goods have come.
const preorderLine = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ...fixed },
  variant: { type: mongoose.Schema.Types.ObjectId, ...fixed },
  // The opening the place was taken in (models/preorderOptions.ts), so a later one's numbers are never touched.
  round: { type: mongoose.Schema.Types.ObjectId, ...fixed },
  quantity: { type: Number, min: 1, ...fixed },
  expectedFrom: { type: Date, required: true },
  expectedTo: Date,
  // The option's date revision this customer was last told about.
  revision: { type: Number, required: true },
  // When this line's goods were set aside.
  readyAt: { type: Date, default: null },
}, { _id: false });
const preorder = new mongoose.Schema({
  // What the customer agreed to at checkout, and what is expected now: the latest of the lines, since they come together.
  agreedFrom: { type: Date, ...fixed }, agreedTo: { type: Date, immutable: true },
  expectedFrom: { type: Date, required: true }, expectedTo: Date,
  acceptedAt: { type: Date, ...fixed },
  termsVersion: { type: String, maxlength: 20, ...fixed },
  lines: { type: [preorderLine], required: true },
  changes: { type: [new mongoose.Schema({
    at: { type: Date, required: true }, name: { type: String, required: true },
    from: { type: Date, required: true }, to: Date, reason: { type: String, maxlength: 300 },
  }, { _id: false })], default: [] },
  // When every line's goods were set aside and the order was confirmed.
  readyAt: { type: Date, default: null },
}, { _id: false });

/** How a customer can pay the rider. Not paymentMethod: that stays "cash", meaning pay on delivery. */
export const PAYMENT_WAYS = ['cash', 'mobile-money'] as const;
export type PaymentWay = typeof PAYMENT_WAYS[number];
/** What the office found for a mobile money payment: not looked at yet, on GreenFarm's statement, or not found. */
export const MOMO_CHECKS = ['pending', 'confirmed', 'problem'] as const;
export type MomoCheck = typeof MOMO_CHECKS[number];
const doorPayment = new mongoose.Schema({
  method: { type: String, enum: PAYMENT_WAYS, required: true },
  // "paystack": the customer paid mobile money on their order page and Paystack confirmed it (services/paystack.ts).
  // Left out when the rider recorded the payment.
  provider: { type: String, enum: ['paystack'] },
  amount: { type: Number, required: true, min: 0 },
  // The mobile money transaction ID. Left out for cash.
  // Up to 40 characters as typed; a trip's other parts add "-2", "-3"... (services/trips.ts), so 44.
  reference: { type: String, maxlength: 44 },
  at: { type: Date, required: true },
  // The rider who carried the order, and so holds the cash (for Paystack: the rider who had it when it was paid).
  partner: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryPartner', required: true },
  itemsChecked: { type: Boolean, required: true },
  // Staff completed the delivery because the customer couldn't give the code.
  withoutCode: { type: new mongoose.Schema({
    reason: { type: String, required: true, maxlength: 300 }, by: { type: String, required: true, maxlength: 254 },
  }, { _id: false }), default: undefined },
  check: { type: new mongoose.Schema({
    state: { type: String, enum: MOMO_CHECKS, required: true }, note: { type: String, maxlength: 360, default: '' },
    by: { type: String, maxlength: 254 }, at: Date,
  }, { _id: false }), default: undefined },
  // The hand-in that counted this cash (models/RiderHandIn.ts). Null: the rider still holds it.
  handIn: { type: mongoose.Schema.Types.ObjectId, ref: 'RiderHandIn', default: null },
}, { _id: false });

const schema = new mongoose.Schema({
  vendorId: vendorOwnerField(),
  // Only on orders placed as pre-orders, and kept after they are confirmed.
  preorder: { type: preorder, default: undefined },
  // The checkout receipt this order belongs to (Phase 11). Orders placed before then have none.
  parentOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'CustomerOrder', immutable: true },
  // The trip this order travels in with other sellers' parts of the same checkout (services/trips.ts); left out when it
  // travels alone. Set at checkout, and taken off when the customer sends their own rider (controllers/orderController.ts).
  trip: mongoose.Schema.Types.ObjectId,
  vendorSnapshot: { type: new mongoose.Schema({
    name: { type: String, required: true, maxlength: 120 },
    slug: { type: String, required: true, maxlength: 60 },
  }, { _id: false }), immutable: true },
  // Short reference shown to people ("#D67DAC12") and searchable by admins.
  number: { type: String, index: true },
  // No single-field index: { user, createdAt, _id } and { user, checkoutKey } both start with user (Phase 16).
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  customer: { name: { type: String, required: true }, email: { type: String, required: true }, phone: { type: String, default: '' } },
  items: { type: [item], immutable: true, validate: { validator: (items: unknown[]) => items.length > 0, message: 'An order needs at least one item' } },
  shippingAddress: {
    label: String, fullName: String, phone: String, addressLine1: String, addressLine2: String,
    city: String, region: String, digitalAddress: String, landmark: String, country: String,
  },
  deliveryInstructions: { type: String, trim: true, maxlength: 500, default: '' },
  paymentMethod: { type: String, enum: ['cash'], required: true, immutable: true },
  isPaid: { type: Boolean, default: false },
  paidAt: { type: Date, default: null },
  payment: { type: doorPayment, default: undefined },
  subtotal: money, deliveryFee: money, tax: money, total: money,
  // Finance, fixed at checkout like the amounts above and left out on older orders: the tax percentage charged,
  // GreenFarm's part of the goods, and the part of the delivery fee that belongs to the rider. Never sent to customers
  // or riders (services/orders.ts present).
  taxRate: { type: Number, min: 0, immutable: true },
  commission: { type: Number, min: 0, immutable: true },
  riderShare: { type: Number, min: 0, immutable: true },
  // The payment to the seller that covers this order (models/SellerPayout.ts). Null: not paid to them yet.
  payout: { type: mongoose.Schema.Types.ObjectId, ref: 'SellerPayout', default: null },
  // What the customer got back so far, and whether that included the delivery fee (models/Refund.ts has the details).
  refunded: { type: Number, min: 0 },
  refundedDelivery: { type: Boolean },
  // No single-field index: { status, createdAt, vendorId, total } starts with status (Phase 16).
  status: { type: String, enum: ORDER_STATUSES, default: 'Order Placed' },
  statusHistory: [{ _id: false, status: { type: String, enum: ORDER_STATUSES, required: true }, note: { type: String, default: '' }, timestamp: { type: Date, default: Date.now } }],
  cancelReason: { type: String, default: '' },
  cancelCode: { type: String, enum: CANCEL_CODES },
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
  // When the current rider said they are at the customer's address. The customer can then pay by mobile money on their
  // order page (services/paystack.ts). Cleared when the order goes to another rider or back to GreenFarm.
  riderArrivedAt: { type: Date, default: null },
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
  const owned = await Product.find({
    _id: { $in: productIds }, ...ownedByVendor(this.vendorId), ...listingAvailability(this.vendorId),
  }).select('unit price stock variants').session(session).lean();
  const ownedById = new Map(owned.map(product => [String(product._id), product]));
  if (!this.items.every(line => {
    const product = ownedById.get(String(line.product));
    return product && activeOption(product, line.variant ?? line.product);
  })) {
    this.invalidate('items', 'Every line must be a selling option of a published, approved listing owned by the order vendor');
    return;
  }
  this.vendorSnapshot = { name: vendor.name, slug: vendor.slug };
});

// Phase 16: each index names the requests it serves; backend/DATABASE_INDEXES.md has the measurements behind them.
// All orders newest first (admin Orders page). _id breaks ties, so the index gives the page's whole sort order.
schema.index({ createdAt: -1, _id: -1 });
schema.index({ user: 1, checkoutKey: 1 }, { unique: true, partialFilterExpression: { checkoutKey: { $type: 'string' } } });
// Revenue figures (admin order summary, revenue chart, platform overview sales): status first for the equality or
// $ne, then the date range; vendorId and total are only carried so those sums are read from the index alone.
schema.index({ status: 1, createdAt: 1, vendorId: 1, total: 1 });
schema.index({ 'customer.email': 1 });
schema.index({ vendorId: 1, _id: -1 }); // bounded vendor order history by cursor
// The customer's order history, newest first (My Orders), paged by (createdAt, _id).
schema.index({ user: 1, createdAt: -1, _id: -1 });
schema.index({ vendorId: 1, status: 1, _id: -1 }); // a seller's orders at one stage (Seller Center filters)
schema.index({ vendorId: 1, createdAt: -1 }); // a seller's orders in a date range (Seller Center analytics)
schema.index({ parentOrderId: 1, vendorId: 1 }, { unique: true, partialFilterExpression: { parentOrderId: { $type: 'objectId' } } });
// The parts of one trip (services/trips.ts): every rider step, the code check and the payment read them together.
schema.index({ trip: 1 }, { partialFilterExpression: { trip: { $type: 'objectId' } } });

// Payment at the door. Cash a rider still holds (Rider cash page, partner list, rider dashboard); mobile money to check;
// and one transaction ID pays for one order. Each covers only the orders it is about.
schema.index({ 'payment.handIn': 1, 'payment.partner': 1 }, { partialFilterExpression: { 'payment.method': 'cash' } });
schema.index({ 'payment.check.state': 1, 'payment.at': 1 }, { partialFilterExpression: { 'payment.method': 'mobile-money' } });
schema.index({ 'payment.reference': 1 }, { unique: true, partialFilterExpression: { 'payment.reference': { $type: 'string' } } });

// Finance. Sellers' delivered orders not paid to them yet (Finance, Seller Center Earnings); delivered orders by when they
// were paid for (Finance overview); and GreenFarm's percentage, added up from the index alone (dashboard).
schema.index({ payout: 1, vendorId: 1, paidAt: 1 }, { partialFilterExpression: { status: 'Delivered' } });
schema.index({ paidAt: 1 }, { partialFilterExpression: { status: 'Delivered' } });
schema.index({ commission: 1, createdAt: 1, status: 1 }, { partialFilterExpression: { commission: { $gt: 0 } } });

// Live changes (services/liveChanges.ts): the time of the newest change to any order (admins) or to one seller's orders,
// so open screens can tell that something changed and load it again. Each check is read from the index alone.
schema.index({ updatedAt: -1 });
schema.index({ vendorId: 1, updatedAt: -1 });

export type OrderDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export default mongoose.model('Order', schema);
