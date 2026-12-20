/**
 * The Pre-orders pages: what customers are waiting for, recording goods that came, and changing the expected date.
 *
 * Module: pre-orders. Routes: routes/vendorRoutes.ts (/api/vendors/:vendorSlug/preorders, the seller's team) and
 * routes/adminRoutes.ts (/api/admin/preorders). The work is done by services/preorderFulfilment.ts; placing a pre-order is
 * services/checkout.ts, and cancelling one is the ordinary order cancel.
 *
 * Security and vendor isolation:
 * - The seller comes from vendorAuth (a verified membership); the platform's changes are for GreenFarm's own products
 *   only. Every product and order is found inside that scope, so another seller's ID is a 404.
 * - A seller sees a waiting customer's first name and delivery area, as on every order page, never contact details.
 * - The platform list names sellers but no customers. Suspending a seller needs vendors:manage and a reason, is written
 *   to the seller's activity and the moderation log, and stops new pre-orders only.
 */
import type { Request, Response } from 'express';
import mongoose, { Types } from 'mongoose';
import { preorderPolicy } from '../config/preorderPolicy.js';
import { roundMoney } from '../config/pricing.js';
import { GREENFARM_VENDOR_ID, vendorData } from '../config/vendorOwnership.js';
import { HttpError } from '../middleware/errors.js';
import { pageOffset } from '../middleware/pagination.js';
import * as validate from '../middleware/validate.js';
import { authorizedVendor } from '../middleware/vendorAuth.js';
import Order from '../models/Order.js';
import { recordOperation } from '../models/PlatformOperation.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import { optionsOf, type ProductOption } from '../models/productOptions.js';
import { isOverdue, placesLeft, preorderOf, preorderState, priceNow, stillWaiting } from '../models/preorderOptions.js';
import { notifyVendor } from '../services/notifications.js';
import { changeExpectedDate, recordArrival, type PreorderChange, type PreorderTarget } from '../services/preorderFulfilment.js';

/** Waiting orders one answer carries. They are served oldest first, so the rest come up as these are supplied. */
const ORDERS_SHOWN = 100;
/** Products on pre-order the platform page reads in one go. */
const PRODUCTS_READ = 1000;
const PAGE = 25;

type ListedProduct = { _id: Types.ObjectId; name: string; slug?: string | null; image: string; unit: string; price: number; stock: number; variants?: ArrayLike<unknown> | null };
/** One row per option on pre-order, with its counts. `value` is what the goods still waited for are worth. */
function rowsOf(product: ListedProduct) {
  return optionsOf(product).flatMap((option: ProductOption) => {
    const preorder = preorderOf(option);
    if (!preorder) return [];
    const { expectedFrom, expectedTo, opensAt, closesAt, limit, perCustomer, note, paused, reserved, allocated, held } = preorder;
    return [{
      productId: product._id, variantId: option._id, name: product.name, label: option.label, slug: product.slug, image: product.image, price: priceNow(option),
      state: preorderState(preorder), overdue: isOverdue(preorder), expectedFrom, expectedTo, opensAt, closesAt, limit, perCustomer, note, paused: !!paused,
      reserved, allocated, held, waiting: stillWaiting(preorder), placesLeft: placesLeft(preorder), value: roundMoney(stillWaiting(preorder) * priceNow(option)),
    }];
  });
}
type Row = ReturnType<typeof rowsOf>[number];
/** Late ones first, then by expected date. */
const byDate = (a: Row, b: Row) => Number(b.overdue) - Number(a.overdue) || a.expectedFrom.getTime() - b.expectedFrom.getTime();
const listFields = 'name slug image unit price stock variants vendorId';

/** The options on pre-order and the orders waiting for them, inside one seller's scope. */
async function sellerAnswer(vendorId: Types.ObjectId) {
  const data = vendorData(vendorId);
  const waiting = data.where({ status: 'Pre-ordered' as const }, true);
  const [products, orders, [totals], vendor] = await Promise.all([
    Product.find(data.where({ 'variants.availability': 'pre-order' }, true)).select(listFields).lean(),
    Order.find(waiting).sort({ createdAt: 1, _id: 1 }).limit(ORDERS_SHOWN)
      .select('number items subtotal createdAt preorder customer.name shippingAddress.city shippingAddress.region').lean(),
    Order.aggregate<{ orders: number; value: number }>([{ $match: waiting }, { $group: { _id: null, orders: { $sum: 1 }, value: { $sum: '$subtotal' } } }]),
    Vendor.findById(vendorId).select('preordersSuspended').lean(),
  ]);
  return {
    options: products.flatMap(rowsOf).sort(byDate),
    orders: orders.map((order) => ({
      _id: order._id, number: order.number, createdAt: order.createdAt, subtotal: order.subtotal,
      expectedFrom: order.preorder?.expectedFrom, expectedTo: order.preorder?.expectedTo,
      customer: { firstName: (order.customer?.name ?? '').trim().split(/\s+/)[0] ?? '' },
      deliveryArea: [order.shippingAddress?.city, order.shippingAddress?.region].filter(Boolean).join(', '),
      items: order.items.map((item) => ({
        variant: item.variant, name: item.name, unit: item.unit, quantity: item.quantity,
        ready: !!order.preorder?.lines.find((line) => item.variant && line.variant.equals(item.variant))?.readyAt,
      })),
    })),
    totals: { orders: totals?.orders ?? 0, value: roundMoney(totals?.value ?? 0) },
    suspended: vendor?.preordersSuspended ? { reason: vendor.preordersSuspended.reason, at: vendor.preordersSuspended.at } : null,
  };
}

/** A number of goods: whole, and at least one. */
function count(value: unknown) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > preorderPolicy.maxArrival)
    throw new HttpError(400, `Enter how many arrived, as a whole number from 1 to ${preorderPolicy.maxArrival.toLocaleString('en')}`);
  return value;
}

/** Who is making the change, for whom, and how it is logged. */
interface Scope { vendorId: Types.ObjectId; actor: string; log: (action: 'preorder-arrival' | 'preorder-date-changed') => PreorderChange['log'] }
const sellerScope = (req: Request): Scope => {
  const { id: vendorId, data } = authorizedVendor(req);
  const actor = String(req.user._id);
  return { vendorId, actor, log: (action) => (reason, product, session) =>
    VendorActivity.create([data.insert({ actor, action, targetProductId: product._id, reason })], { session }) };
};
const platformScope = (req: Request): Scope => ({
  vendorId: GREENFARM_VENDOR_ID, actor: req.admin.email,
  log: (action) => (reason, product, session) =>
    recordOperation(req.admin, action, { kind: 'product', id: String(product._id), label: `${product.name}: ${reason}` }, undefined, session),
});
const target = (req: Request, vendorId: Types.ObjectId): PreorderTarget => ({
  vendorId, productId: new Types.ObjectId(validate.id(req.params.productId, 'productId')), variantId: new Types.ObjectId(validate.id(req.params.variantId, 'Selling option')),
});

/** The handlers a seller's team and GreenFarm's own staff share, each within its own scope. */
function handlersFor(scopeOf: (req: Request) => Scope) {
  return {
    /** GET: options on pre-order, the first waiting orders (oldest first), totals, and whether GreenFarm stopped new ones. */
    list: async (req: Request, res: Response) => { res.json(await sellerAnswer(scopeOf(req).vendorId)); },
    /**
     * POST .../arrivals { quantity } with an Idempotency-Key: records goods that came and serves waiting customers.
     * @returns the refreshed page and a sentence saying what happened. 400, 404, 409 (not on pre-order), 422 (reused key).
     */
    arrival: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const scope = scopeOf(req);
      const key = validate.checkoutKey(req.get('Idempotency-Key'));
      if (!key) throw new HttpError(400, "We couldn't record this. Please refresh the page and try again.");
      const { confirmed, surplus, unfinished } = await recordArrival(target(req, scope.vendorId), count(req.body.quantity), key, { actor: scope.actor, log: scope.log('preorder-arrival') });
      const message = unfinished ? 'Recorded. Customers are still being told; reload this page in a minute.'
        : [confirmed ? `${confirmed} ${confirmed === 1 ? 'order is' : 'orders are'} confirmed and ready to pack.` : 'Recorded.',
          surplus ? 'What was left is on sale now.' : confirmed ? '' : 'The goods are set aside for the customers waiting.'].filter(Boolean).join(' ');
      res.json({ message, ...await sellerAnswer(scope.vendorId) });
    },
    /** PATCH .../date { expectedFrom, expectedTo, reason }: a new expected date, told to every waiting customer. */
    date: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const scope = scopeOf(req);
      const expectedFrom = validate.day(req.body.expectedFrom, 'the new expected date');
      if (!expectedFrom) throw new HttpError(400, 'Enter the new expected date');
      const expectedTo = validate.day(req.body.expectedTo, 'the end of the expected period');
      const reason = validate.text(req.body, 'reason', { required: true, max: preorderPolicy.maxNote });
      const waiting = await changeExpectedDate(target(req, scope.vendorId), { expectedFrom, expectedTo }, reason, { actor: scope.actor, log: scope.log('preorder-date-changed') });
      res.json({ message: waiting ? 'Date changed. The customers waiting have been told.' : 'Date changed.', ...await sellerAnswer(scope.vendorId) });
    },
  };
}

export const sellerPreorders = handlersFor(sellerScope);

export const platformPreorders = {
  ...handlersFor(platformScope),
  /**
   * GET /api/admin/preorders?vendor=&state=&page= (orders:read): every seller's options on pre-order, late ones first.
   * @param req.query.state "waiting" (customers are waiting), "overdue", "open", or nothing for all.
   * @returns { options (with their seller), figures: { orders, value, delayed, overdue }, pagination }. No customer details.
   */
  all: async (req: Request, res: Response) => {
    const vendor = typeof req.query.vendor === 'string' && req.query.vendor ? new Types.ObjectId(validate.id(req.query.vendor, 'Vendor ID')) : null;
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const keep: Record<string, (row: Row) => boolean> = { '': () => true, waiting: (row) => row.waiting > 0, overdue: (row) => row.overdue, open: (row) => row.state === 'open' };
    if (!Object.hasOwn(keep, state)) throw new HttpError(400, 'Choose a valid pre-order filter');
    const page = Number(req.query.page ?? 1);
    if (!Number.isInteger(page) || page < 1) throw new HttpError(400, 'Page must be a whole number of 1 or more');
    const owner = vendor ? vendorData(vendor).where({}, true) : {};
    const [products, [totals]] = await Promise.all([
      Product.find({ 'variants.availability': 'pre-order', ...owner }).select(listFields).limit(PRODUCTS_READ).lean(),
      Order.aggregate<{ orders: number; value: number; delayed: number }>([
        { $match: { status: 'Pre-ordered', ...owner } },
        { $group: { _id: null, orders: { $sum: 1 }, value: { $sum: '$total' }, delayed: { $sum: { $cond: [{ $gt: ['$preorder.expectedFrom', '$preorder.agreedFrom'] }, 1, 0] } } } },
      ]),
    ]);
    const ownerOf = (product: { vendorId?: Types.ObjectId | null }) => String(product.vendorId ?? GREENFARM_VENDOR_ID);
    const sellers = await Vendor.find({ _id: { $in: [...new Set(products.map(ownerOf))] } }).select('name slug preordersSuspended.at').lean();
    const sellerOf = new Map(sellers.map((seller) => [String(seller._id), {
      _id: seller._id, name: seller.name, slug: seller.slug, suspended: !!seller.preordersSuspended, own: seller._id.equals(GREENFARM_VENDOR_ID),
    }]));
    const rows = products.flatMap((product) => rowsOf(product).map((row) => ({ ...row, seller: sellerOf.get(ownerOf(product)) ?? null })));
    const shown = rows.filter(keep[state]!).sort(byDate);
    const offset = pageOffset(page, PAGE);
    res.json({
      options: shown.slice(offset, offset + PAGE),
      figures: { orders: totals?.orders ?? 0, value: roundMoney(totals?.value ?? 0), delayed: totals?.delayed ?? 0, overdue: rows.filter((row) => row.overdue).length },
      pagination: { page, limit: PAGE, total: shown.length, totalPages: Math.max(1, Math.ceil(shown.length / PAGE)) },
    });
  },
  /**
   * PATCH /api/admin/vendors/:vendorId/preorders { suspended, reason } (vendors:manage): stops or allows a seller's new
   * pre-orders. Orders already placed go on, and the seller is told why. Not for GreenFarm's own store (404).
   */
  suspend: async (req: Request, res: Response) => {
    validate.bodyObject(req.body);
    const vendorId = new Types.ObjectId(validate.id(req.params.vendorId, 'Vendor ID'));
    const { suspended } = req.body;
    if (typeof suspended !== 'boolean') throw new HttpError(400, "Choose whether this seller's pre-orders are stopped");
    const reason = validate.text(req.body, 'reason', { required: true, max: 500 });
    if (vendorId.equals(GREENFARM_VENDOR_ID)) throw new HttpError(404, 'Vendor not found');
    const preordersSuspended = await mongoose.connection.transaction(async (session) => {
      const vendor = await Vendor.findById(vendorId).select('preordersSuspended').session(session).lean();
      if (!vendor) throw new HttpError(404, 'Vendor not found');
      // Pressed twice: nothing to change, log or tell.
      if (!!vendor.preordersSuspended === suspended) return vendor.preordersSuspended ?? null;
      const record = { reason, by: req.admin.email, at: new Date() };
      // commerceRevision: the same lock a checkout takes, so an order can't slip in while this is saved.
      await Vendor.updateOne({ _id: vendorId }, { ...(suspended ? { $set: { preordersSuspended: record } } : { $unset: { preordersSuspended: 1 } }), $inc: { commerceRevision: 1 } }, { session });
      await VendorActivity.create([{ vendorId, actor: req.admin.email, platformActorId: req.admin._id, action: suspended ? 'preorders-suspended' : 'preorders-allowed', reason }], { session });
      await notifyVendor(vendorId, {
        type: 'vendor-listing', permission: 'catalog:read', page: 'preorders', title: suspended ? 'New pre-orders stopped' : 'Pre-orders allowed again',
        message: suspended ? `GreenFarm stopped your new pre-orders: ${reason} Please still supply those already placed.` : 'You can take pre-orders again.',
      }, session);
      return suspended ? record : null;
    });
    res.json({ message: suspended ? "This seller's new pre-orders are stopped" : 'This seller can take pre-orders again', preordersSuspended });
  },
};
