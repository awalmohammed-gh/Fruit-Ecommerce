/**
 * Phase 12: order management and inventory integrity, through HTTP and the order services against a temporary
 * in-memory replica set (real MongoDB transactions).
 *
 * Covers: the table of allowed status changes (ORDER_TRANSITIONS) for every actor, and setStatus refusing anything
 * else; platform staff moving orders forward one step at a time and never backwards, with the allowed next steps sent
 * to the screen; sellers unable to skip or reverse a step or touch another seller's order; cancels racing each other
 * putting stock back exactly once; a checkout that fails part-way leaving stock untouched; order prices and amounts
 * staying as they were at checkout; the payment status (unpaid, void, paid); and a receipt's overall status worked out
 * from its seller orders.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import Order, { ORDER_STATUSES, ORDER_TRANSITIONS, canTransition, statusesAllowing, type OrderActor, type OrderStatus } from '../models/Order.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import { HttpError } from '../middleware/errors.js';
import { receiptStatus, reserveStock, restoreStock, setStatus, transaction } from '../services/orders.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({
  jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin,
  origins: ['https://shop.greenfarm.test'], verifySignUps: false, marketplaceCheckout: true,
});
const admin = browser(app);
const password = 'Test-password-123';
const address = { label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' };
const listing = { description: 'Fresh from the farm', image: 'https://example.com/item.png', unit: '1kg', category: 'fruits-vegetables' };
let database: MongoMemoryReplSet;
let lakeId: mongoose.Types.ObjectId;
let yam: string; // GreenFarm, 50 each
let avocado: string; // Lake Farm, 20 each
let lakeStaff: Agent;
let hillStaff: Agent;
let people = 0;

type Agent = ReturnType<typeof browser>;
const stockOf = async (id: string) => (await Product.findById(id).select('stock').lean())!.stock;

/** A new customer with one saved address (a fresh one per purchase keeps the waiting limit out of the way). */
async function customer() {
  const agent = browser(app);
  people += 1;
  const fullName = `Customer ${people}`;
  await agent.post('/api/auth/register').set(header).send({ fullName, email: `customer${people}@example.com`, password }).expect(201);
  const home = (await agent.post('/api/addresses').set(header).send({ ...address, fullName }).expect(201)).body.addresses[0]._id as string;
  return { agent, home };
}

/** Buys `quantity` of one product through the vendor checkout and returns the new order with its customer. */
async function buy(slug: string, productId: string, quantity = 1) {
  const buyer = await customer();
  await buyer.agent.post('/api/cart').set(header).send({ productId, quantity }).expect(200);
  const quote = (await buyer.agent.get(`/api/checkout/${slug}/quote?addressId=${buyer.home}`).expect(200)).body.quote;
  const order = (await buyer.agent.post(`/api/checkout/${slug}/orders`).set(header).set('Idempotency-Key', `order-${randomBytes(8).toString('hex')}`)
    .send({ addressId: buyer.home, expectedTotal: quote.total }).expect(201)).body.order;
  return { ...buyer, order };
}

/** A seller team member with order permissions, signed in. */
async function sellerStaff(vendorId: mongoose.Types.ObjectId) {
  const { agent } = await customer();
  const userId = (await agent.get('/api/auth/me').expect(200)).body.user._id;
  await admin.put(`/api/admin/vendors/${vendorId}/members/${userId}`).set(header)
    .send({ active: true, role: 'manager', permissions: ['orders:read', 'orders:write'] }).expect(200);
  return agent;
}

const adminStatus = (id: string, status: string) => admin.patch(`/api/admin/orders/${id}/status`).set(header).send({ status });
const options = async (id: string) => (await admin.get(`/api/admin/orders/${id}`).expect(200)).body.order.statusOptions;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_order_integrity'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  yam = (await admin.post('/api/products').set(header).send({ ...listing, name: 'Yam', price: 50, stock: 20, isOrganic: false }).expect(201)).body.product._id;
  lakeId = (await Vendor.create({ name: 'Lake Farm Produce', slug: 'lake-farm', status: 'approved', administration: { region: 'Greater Accra' } }))._id;
  const hillId = (await Vendor.create({ name: 'Hill Farm', slug: 'hill-farm', status: 'approved' }))._id;
  avocado = String((await Product.create({ ...listing, vendorId: lakeId, name: 'Avocado', price: 20, stock: 20, publicationStatus: 'published', moderationStatus: 'approved' }))._id);
  lakeStaff = await sellerStaff(lakeId);
  hillStaff = await sellerStaff(hillId);
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('the status table allows each actor only its own steps, and nothing leaves Delivered or Cancelled', () => {
  const actors: OrderActor[] = ['customer', 'seller', 'admin', 'rider', 'system'];
  for (const final of ['Delivered', 'Cancelled'] as const)
    assert.deepEqual(ORDER_TRANSITIONS[final], {}, `${final} is final`);
  // Moving backwards is allowed only where a delivery goes back to staff.
  const backwards = ORDER_STATUSES.flatMap(from => ORDER_STATUSES.filter(to => to !== 'Cancelled' && ORDER_STATUSES.indexOf(to) < ORDER_STATUSES.indexOf(from))
    .flatMap(to => actors.filter(actor => canTransition(from, to, actor)).map(actor => `${from} → ${to} (${actor})`)));
  assert.deepEqual(backwards.sort(), ['Assigned → Packed (rider)', 'Out for Delivery → Assigned (admin)', 'Out for Delivery → Packed (rider)']);
  assert.deepEqual(statusesAllowing('Cancelled', 'customer'), ['Pre-ordered', 'Order Placed', 'Confirmed']);
  assert.deepEqual(statusesAllowing('Cancelled', 'seller'), ['Pre-ordered', 'Order Placed', 'Confirmed', 'Packed']);
  assert.deepEqual(statusesAllowing('Cancelled', 'system'), ['Order Placed'], 'pre-orders are never cancelled automatically');
  assert.deepEqual(statusesAllowing('Cancelled', 'admin'), ['Pre-ordered', 'Order Placed', 'Confirmed', 'Packed', 'Assigned', 'Out for Delivery']);
  assert.deepEqual(statusesAllowing('Delivered', 'rider'), ['Out for Delivery']);
  assert.deepEqual(statusesAllowing('Delivered', 'admin'), ['Confirmed', 'Packed', 'Out for Delivery'], "staff hand over to the customer's own rider, or complete a delivery without the code");
  for (const to of ['Assigned', 'Out for Delivery', 'Delivered'] as OrderStatus[]) {
    assert.deepEqual(statusesAllowing(to, 'seller'), [], `a seller never sets ${to}`);
    assert.deepEqual(statusesAllowing(to, 'customer'), [], `a customer never sets ${to}`);
  }
  assert.equal(canTransition('Order Placed', 'Packed', 'admin'), false, 'one step at a time');
  assert.equal(canTransition('Collected', 'Delivered', 'admin'), false, 'an unknown status allows nothing');

  const order = new Order({ status: 'Packed', statusHistory: [] });
  assert.throws(() => setStatus(order, 'Order Placed', '', 'admin'), (error: unknown) => error instanceof HttpError && error.status === 409);
  assert.equal(order.status, 'Packed');
  setStatus(order, 'Cancelled', 'Cancelled by GreenFarm', 'admin');
  assert.equal(order.status, 'Cancelled');
});

test('staff move an order forward one step at a time, never backwards, and the screen gets only the allowed steps', async () => {
  const { order } = await buy('greenfarm', yam);
  assert.deepEqual(await options(order._id), ['Order Placed', 'Confirmed', 'Cancelled']);
  assert.match((await adminStatus(order._id, 'Packed').expect(409)).body.message, /one step at a time: from Order Placed it can go to Confirmed or Cancelled/);
  await adminStatus(order._id, 'Confirmed').expect(200);
  assert.deepEqual(await options(order._id), ['Confirmed', 'Packed', 'Cancelled']);
  assert.match((await adminStatus(order._id, 'Order Placed').expect(409)).body.message, /already Confirmed and can't go back to Order Placed/);
  await adminStatus(order._id, 'Packed').expect(200);
  await adminStatus(order._id, 'Packed').expect(200); // the same status again changes nothing
  await adminStatus(order._id, 'Confirmed').expect(409);
  assert.deepEqual(await options(order._id), ['Packed', 'Cancelled']);
  await adminStatus(order._id, 'Cancelled').expect(200);
  assert.deepEqual(await options(order._id), ['Cancelled']);
  await adminStatus(order._id, 'Packed').expect(409);
  const stored = await Order.findById(order._id).lean();
  assert.deepEqual(stored!.statusHistory.map(entry => entry.status), ['Order Placed', 'Confirmed', 'Packed', 'Cancelled']);
});

test("a seller can't skip or reverse a step, or change another seller's order", async () => {
  const { order } = await buy('lake-farm', avocado);
  const status = (agent: Agent, slug: string, value: string) => agent.patch(`/api/vendors/${slug}/orders/${order._id}/status`).set(header).send({ status: value });
  await status(hillStaff, 'hill-farm', 'Confirmed').expect(404);
  assert.ok([403, 404].includes((await status(hillStaff, 'lake-farm', 'Confirmed')).status), 'not a member of that seller');
  await status(lakeStaff, 'lake-farm', 'Packed').expect(409);
  await status(lakeStaff, 'lake-farm', 'Confirmed').expect(200);
  await status(lakeStaff, 'lake-farm', 'Confirmed').expect(200);
  await status(lakeStaff, 'lake-farm', 'Order Placed').expect(400);
  await status(lakeStaff, 'lake-farm', 'Packed').expect(200);
  await status(lakeStaff, 'lake-farm', 'Confirmed').expect(409);
  const detail = (await lakeStaff.get(`/api/vendors/lake-farm/history/${order._id}`).expect(200)).body.order;
  assert.deepEqual([detail.status, detail.paymentStatus, detail.canUpdate], ['Packed', 'unpaid', true]);
  assert.deepEqual((await Order.findById(order._id).lean())!.statusHistory.map(entry => entry.status), ['Order Placed', 'Confirmed', 'Packed']);
  await status(lakeStaff, 'lake-farm', 'Cancelled').expect(200);
  const cancelled = (await lakeStaff.get(`/api/vendors/lake-farm/history/${order._id}`).expect(200)).body.order;
  assert.deepEqual([cancelled.paymentStatus, cancelled.canUpdate], ['void', false]);
});

test('cancels racing each other put the stock back exactly once', async () => {
  const before = await stockOf(yam);
  const greenFarm = await buy('greenfarm', yam, 2);
  assert.equal(await stockOf(yam), before - 2);
  const results = await Promise.all([
    greenFarm.agent.post(`/api/orders/${greenFarm.order._id}/cancel`).set(header),
    adminStatus(greenFarm.order._id, 'Cancelled'),
    greenFarm.agent.post(`/api/orders/${greenFarm.order._id}/cancel`).set(header),
  ]);
  assert.deepEqual(results.map(result => result.status), [200, 200, 200]);
  assert.equal(await stockOf(yam), before, 'restocked once');
  const stored = await Order.findById(greenFarm.order._id).select('+stockRestored').lean();
  assert.equal(stored!.statusHistory.filter(entry => entry.status === 'Cancelled').length, 1);
  assert.equal(stored!.stockRestored, true);

  const sellerBefore = await stockOf(avocado);
  const lake = await buy('lake-farm', avocado, 3);
  const raced = await Promise.all([
    lakeStaff.patch(`/api/vendors/lake-farm/orders/${lake.order._id}/status`).set(header).send({ status: 'Cancelled' }),
    lake.agent.post(`/api/orders/${lake.order._id}/cancel`).set(header),
  ]);
  assert.deepEqual(raced.map(result => result.status), [200, 200]);
  assert.equal(await stockOf(avocado), sellerBefore);

  // Restoring again by hand (a retry, a bug) finds nothing to claim.
  const document = await Order.findById(greenFarm.order._id);
  assert.equal(await transaction(session => restoreStock(document!, session)), false);
  assert.equal(await stockOf(yam), before);
});

test('a checkout that fails part-way leaves stock untouched, and stock never goes below zero', async () => {
  const yamBefore = await stockOf(yam);
  const failure = new Error('failed after reserving');
  await assert.rejects(transaction(async session => {
    await reserveStock(GREENFARM_VENDOR_ID, [{ productId: yam, variantId: yam, quantity: 4 }], session);
    throw failure;
  }), failure);
  assert.equal(await stockOf(yam), yamBefore, 'the reservation was rolled back');

  // Two lines: the second can't be reserved, so the first is put back too.
  const scarce = String((await Product.create({ ...listing, vendorId: GREENFARM_VENDOR_ID, name: 'Honey', price: 30, stock: 1 }))._id);
  await assert.rejects(transaction(session => reserveStock(GREENFARM_VENDOR_ID, [{ productId: yam, variantId: yam, quantity: 1 }, { productId: scarce, variantId: scarce, quantity: 2 }], session)),
    (error: unknown) => error instanceof HttpError && error.status === 409 && /Only 1 of Honey left/.test(error.message));
  assert.deepEqual([await stockOf(yam), await stockOf(scarce)], [yamBefore, 1]);

  // Five checkouts race for the last unit: one order, and stock stops at zero.
  const buyers = await Promise.all(Array.from({ length: 5 }, async () => {
    const buyer = await customer();
    await buyer.agent.post('/api/cart').set(header).send({ productId: scarce, quantity: 1 }).expect(200);
    const quote = (await buyer.agent.get(`/api/checkout/greenfarm/quote?addressId=${buyer.home}`).expect(200)).body.quote;
    return { ...buyer, total: quote.total };
  }));
  const placed = await Promise.all(buyers.map(buyer => buyer.agent.post('/api/checkout/greenfarm/orders').set(header)
    .set('Idempotency-Key', `race-${randomBytes(8).toString('hex')}`).send({ addressId: buyer.home, expectedTotal: buyer.total })));
  assert.equal(placed.filter(response => response.status === 201).length, 1);
  assert.ok(placed.every(response => [201, 409].includes(response.status)), JSON.stringify(placed.map(response => response.status)));
  assert.equal(await stockOf(scarce), 0);
  assert.equal(await Order.countDocuments({ 'items.product': scarce }), 1);
});

test('order prices and amounts stay as they were at checkout', async () => {
  const { agent, order } = await buy('greenfarm', yam, 2);
  await Product.updateOne({ _id: yam }, { price: 99 });
  const mine = (await agent.get(`/api/orders/${order._id}`).expect(200)).body.order;
  assert.deepEqual([mine.items[0].price, mine.subtotal, mine.total], [50, 100, order.total]);

  // Direct writes can't rewrite what was charged either.
  await Order.updateOne({ _id: order._id }, { $set: { total: 1, subtotal: 1, 'items.0.price': 1, 'items.0.quantity': 9, paymentMethod: 'cash' } });
  const document = await Order.findById(order._id);
  document!.set('tax', 0);
  document!.set('items', []);
  await document!.save();
  const stored = await Order.findById(order._id).lean();
  assert.deepEqual([stored!.items.length, stored!.items[0]!.price, stored!.items[0]!.quantity, stored!.subtotal, stored!.tax, stored!.total],
    [1, 50, 2, 100, order.tax, order.total]);
  await Product.updateOne({ _id: yam }, { price: 50 });
});

test('payment status: unpaid when placed, void when cancelled, paid once the cash is collected', async () => {
  const { agent, order } = await buy('greenfarm', yam);
  const read = async () => (await agent.get(`/api/orders/${order._id}`).expect(200)).body.order;
  assert.equal(order.paymentStatus, 'unpaid');
  assert.equal((await admin.get(`/api/admin/orders/${order._id}`).expect(200)).body.order.paymentStatus, 'unpaid');
  // The customer's own rider collects it; staff hand it over with the customer's code.
  await agent.put(`/api/orders/${order._id}/pickup`).set(header).send({ riderName: 'Kwame Boateng', riderPhone: '0207654321' }).expect(200);
  const code = (await read()).deliveryOtp;
  await adminStatus(order._id, 'Confirmed').expect(200);
  const handed = (await admin.post(`/api/admin/orders/${order._id}/handover`).set(header).send({ code }).expect(200)).body.order;
  assert.deepEqual([handed.status, handed.isPaid, handed.paymentStatus], ['Delivered', true, 'paid']);
  assert.equal((await read()).paymentStatus, 'paid');
  await agent.post(`/api/orders/${order._id}/cancel`).set(header).expect(409);

  const other = await buy('greenfarm', yam);
  const cancelled = (await other.agent.post(`/api/orders/${other.order._id}/cancel`).set(header).expect(200)).body.order;
  assert.deepEqual([cancelled.status, cancelled.paymentStatus], ['Cancelled', 'void']);
});

test("a receipt's overall status is worked out from its seller orders", () => {
  const of = (...statuses: [string, boolean?][]) => receiptStatus(statuses.map(([status, isPaid = false]) => ({ status, isPaid })));
  assert.deepEqual(of(['Order Placed'], ['Confirmed']),
    { status: 'in_progress', paymentStatus: 'unpaid', progress: { total: 2, delivered: 0, cancelled: 0, open: 2 } });
  assert.deepEqual(of(['Delivered', true], ['Out for Delivery']),
    { status: 'in_progress', paymentStatus: 'partly_paid', progress: { total: 2, delivered: 1, cancelled: 0, open: 1 } });
  assert.deepEqual(of(['Delivered', true], ['Delivered', true]).status, 'completed');
  assert.deepEqual(of(['Delivered', true], ['Delivered', true]).paymentStatus, 'paid');
  assert.deepEqual(of(['Delivered', true], ['Cancelled']),
    { status: 'partly_completed', paymentStatus: 'paid', progress: { total: 2, delivered: 1, cancelled: 1, open: 0 } });
  assert.deepEqual(of(['Cancelled'], ['Cancelled']),
    { status: 'cancelled', paymentStatus: 'void', progress: { total: 2, delivered: 0, cancelled: 2, open: 0 } });
  assert.equal(of(['Cancelled'], ['Packed']).status, 'in_progress', 'one seller cancelled while another is still preparing');
});
