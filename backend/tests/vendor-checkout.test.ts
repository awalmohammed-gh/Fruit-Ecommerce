/**
 * Vendor checkout: one seller per checkout, one order per seller, through HTTP against a temporary in-memory replica
 * set (real MongoDB transactions).
 *
 * Covers: the cart grouped by the seller stored on each product, with server prices; the public cart quote; delivery
 * rates managed by platform staff (validation, audit history, inactive routes); the seller's checkout quote (only its
 * own lines, the delivery fee to the chosen address, the customer's own address only, closed or unknown sellers);
 * placing one seller's order from the server cart (client prices and vendor IDs ignored, stock reserved, only the
 * bought lines leave the cart, the seller notified, the receipt email naming the seller); duplicate prevention (replay,
 * a reused key with a different request, two sends at once, two customers racing for the last unit); a changed total
 * stopping the order; undeliverable routes; stock problems keeping the cart; the waiting limit; seller isolation and
 * fulfilment actions; where riders collect a seller's order; the older POST /api/orders (one seller only); receipts
 * from the earlier combined checkout staying readable and cancellable; and the marketplace switch turned off.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { useMarketplaceCheckout } from '../config/marketplaceCheckout.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import CustomerOrder from '../models/CustomerOrder.js';
import Notification from '../models/Notification.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import type { OutgoingEmail } from '../services/smtp.js';
import { browser } from './agent.js';
import { becomePartner, header } from './partners.js';

const outbox: OutgoingEmail[] = [];
const email = { from: 'GreenFarm <orders@greenfarm.test>', transport: { name: 'memory', send: async (message: OutgoingEmail) => { outbox.push(message); } } };
const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({
  jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin,
  origins: ['https://shop.greenfarm.test'], verifySignUps: false, email, marketplaceCheckout: true,
});
const admin = browser(app);
const ama = browser(app);
const kofi = browser(app);
const visitor = browser(app);
const reader = browser(app); // platform staff with delivery:read only
const password = 'Test-password-123';
const address = { label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' };
const listing = { description: 'Fresh from the farm', image: 'https://example.com/item.png', unit: '1kg', category: 'fruits-vegetables' };
let database: MongoMemoryReplSet;
let lakeId: mongoose.Types.ObjectId;
let hillId: mongoose.Types.ObjectId;
let yam: string; // GreenFarm, 150 each
let avocado: string; // Lake Farm (Eastern region), 20 each, 30 in stock
let honey: string; // Lake Farm, 35 each, 4 in stock
let pepper: string; // Hill Farm (no region given), 10 each, 3 in stock
let amaAddress: string;
let kofiAddress: string;
let kofiVolta: string;
let lakeOrder: string;

type Agent = typeof ama;
/** An independent seller's published, approved listing, created straight in the database. */
async function sellerListing(vendorId: mongoose.Types.ObjectId, name: string, price: number, stock: number) {
  const product = await Product.create({ ...listing, vendorId, name, price, stock, publicationStatus: 'published', moderationStatus: 'approved' });
  return String(product._id);
}
const stockOf = async (id: string) => (await Product.findById(id).select('stock').lean())?.stock;
const lines = (...pairs: [string, number][]) => pairs.map(([productId, quantity]) => ({ productId, quantity }));
const newKey = () => `checkout-${randomBytes(8).toString('hex')}`;
const cartIds = async (agent: Agent) => (await agent.get('/api/cart').expect(200)).body.items.map((item: { product: { _id: string } }) => item.product._id).sort();
const addToCart = (agent: Agent, productId: string, quantity: number) => agent.post('/api/cart').set(header).send({ productId, quantity }).expect(200);
/** The seller's checkout quote for the customer's cart and address. */
const quoteFor = async (agent: Agent, slug: string, addressId?: string) =>
  (await agent.get(`/api/checkout/${slug}/quote${addressId ? `?addressId=${addressId}` : ''}`).expect(200)).body.quote;
/**
 * Places the seller's order; `expectedTotal` defaults to what the quote says now. Awaiting it gives the response;
 * `.expect(status)` also checks the status, like supertest.
 */
function place(agent: Agent, slug: string, addressId: string, { key = newKey(), expectedTotal, deliveryInstructions = '', extra = {} }:
  { key?: string | null; expectedTotal?: number; deliveryInstructions?: string; extra?: object } = {}) {
  const sent = (async () => {
    const total = expectedTotal ?? (await quoteFor(agent, slug, addressId)).total;
    const call = agent.post(`/api/checkout/${slug}/orders`).set(header);
    if (key) call.set('Idempotency-Key', key);
    return call.send({ addressId, deliveryInstructions, expectedTotal: total, ...extra });
  })();
  return {
    then: sent.then.bind(sent),
    expect: async (status: number) => {
      const response = await sent;
      assert.equal(response.status, status, JSON.stringify(response.body));
      return response;
    },
  };
}
const oldCheckout = (agent: Agent, addressId: string, items: unknown[], key?: string) => {
  const call = agent.post('/api/orders').set(header);
  if (key) call.set('Idempotency-Key', key);
  return call.send({ addressId, paymentMethod: 'cash', items });
};
async function emails(count: number) {
  const until = Date.now() + 3000;
  while (outbox.length < count && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 20));
}
async function customer(name: string, mail: string) {
  const agent = browser(app);
  const userId = (await agent.post('/api/auth/register').set(header).send({ fullName: name, email: mail, password }).expect(201)).body.user._id as string;
  const home = (await agent.post('/api/addresses').set(header).send({ ...address, fullName: name }).expect(201)).body.addresses[0]._id as string;
  return { agent, userId, home };
}

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_vendor_checkout'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  yam = (await admin.post('/api/products').set(header).send({ ...listing, name: 'Yam', price: 150, stock: 10, isOrganic: false }).expect(201)).body.product._id;
  lakeId = (await Vendor.create({ name: 'Lake Farm Produce', slug: 'lake-farm', status: 'approved', administration: {
    phone: '0201234567', address: '12 Lake Road', city: 'Koforidua', region: 'Eastern', digitalAddress: 'EN-123-4567', pickupNotes: 'Blue gate by the pharmacy',
  } }))._id;
  hillId = (await Vendor.create({ name: 'Hill Farm', slug: 'hill-farm', status: 'approved' }))._id;
  avocado = await sellerListing(lakeId, 'Avocado', 20, 30);
  honey = await sellerListing(lakeId, 'Honey', 35, 4);
  pepper = await sellerListing(hillId, 'Pepper', 10, 3);
  await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.com', phone: '0241234567', password }).expect(201);
  amaAddress = (await ama.post('/api/addresses').set(header).send(address).expect(201)).body.addresses[0]._id;
  await kofi.post('/api/auth/register').set(header).send({ fullName: 'Kofi Mensah', email: 'kofi@example.com', password }).expect(201);
  kofiAddress = (await kofi.post('/api/addresses').set(header).send({ ...address, fullName: 'Kofi Mensah' }).expect(201)).body.addresses[0]._id;
  const volta = (await kofi.post('/api/addresses').set(header).send({ ...address, label: 'Ho', fullName: 'Kofi Mensah', city: 'Ho', region: 'Volta' }).expect(201)).body.addresses;
  kofiVolta = volta.find((entry: { region: string }) => entry.region === 'Volta')._id;
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('independent listings can be bought, and their real stock is public (since 2026-12-22)', async () => {
  const { product } = (await visitor.get(`/api/products/${avocado}`).expect(200)).body;
  assert.equal(product.checkoutAvailable, true);
  assert.equal(product.stock, 30, "the seller's real stock");
  assert.equal(product.vendorId, undefined);
  assert.equal((await visitor.get(`/api/products/${yam}`).expect(200)).body.product.stock, 10, "GreenFarm's own stock is public as before");
});

test('the cart takes several sellers, groups them by seller and prices each group on the server', async () => {
  await addToCart(ama, yam, 2);
  await addToCart(ama, avocado, 20);
  await addToCart(ama, avocado, 5);
  await addToCart(ama, pepper, 5);
  const cart = (await addToCart(ama, honey, 1)).body;
  const line = (id: string) => cart.items.find((item: { product: { _id: string } }) => item.product._id === id);
  assert.equal(line(avocado).quantity, 20, 'capped at the most one customer may buy');
  assert.equal(line(avocado).maxQuantity, 20, "an independent seller's stock above the cap isn't revealed");
  assert.equal(line(pepper).quantity, 3, 'capped at the real stock, not the masked public figure');
  assert.deepEqual(cart.groups.map((group: { seller: { slug: string } }) => group.seller.slug), ['greenfarm', 'lake-farm', 'hill-farm']);
  const [greenFarm, lake, hill] = cart.groups;
  assert.deepEqual(greenFarm.productIds, [yam]);
  assert.deepEqual(lake.productIds.sort(), [avocado, honey].sort());
  assert.deepEqual([lake.subtotal, lake.deliveryFee, lake.tax, lake.total], [435, 0, 43.5, 478.5]);
  assert.deepEqual([hill.subtotal, hill.deliveryFee, hill.tax, hill.total], [30, 23, 3, 56], 'the cart estimates the default fee per seller');
  assert.deepEqual(cart.totals, { subtotal: 765, deliveryFee: 23, tax: 76.5, total: 864.5 });
  assert.equal(JSON.stringify(cart).includes(String(lakeId)), false, 'no vendor IDs in the cart');
});

test('the public cart quote groups by the stored seller and ignores client prices and vendor IDs', async () => {
  const { quote } = (await visitor.post('/api/orders/quote').set(header).send({ items: [
    { productId: avocado, quantity: 2, price: 0.01, vendorId: String(hillId) },
    { productId: pepper, quantity: 1, total: 0 },
    { productId: String(new mongoose.Types.ObjectId()), quantity: 1 },
  ] }).expect(200)).body;
  assert.deepEqual(quote.groups.map((group: { seller: { name: string } }) => group.seller.name), ['Lake Farm Produce', 'Hill Farm']);
  assert.equal(quote.groups[0].items[0].price, 20);
  assert.deepEqual(quote.problems.map((problem: { reason: string }) => problem.reason), ['unavailable']);
  assert.equal(JSON.stringify(quote).includes(String(lakeId)), false);
});

test('platform staff set delivery rates by route; every change is validated and recorded', async () => {
  await ama.get('/api/admin/delivery/rates').expect(401);
  const empty = (await admin.get('/api/admin/delivery/rates').expect(200)).body;
  assert.deepEqual(empty.rates, []);
  assert.deepEqual(empty.defaults, { deliveryFee: 23, freeDeliveryOver: 250, storeRegion: 'Greater Accra', currency: 'GHS' });
  assert.equal(empty.regions.length, 16);
  const save = (body: object) => admin.put('/api/admin/delivery/rates').set(header).send(body);
  const added = (await save({ fromRegion: 'Eastern', toRegion: 'Greater Accra', fee: 30 }).expect(200)).body;
  assert.equal(added.message, 'Delivery rate added');
  assert.equal(added.rate.active, true);
  assert.deepEqual(added.rate.history.map((entry: { fee: number; by: string }) => [entry.fee, entry.by]), [[30, 'owner@greenfarm.test']]);
  assert.equal((await save({ fromRegion: 'Eastern', toRegion: 'Greater Accra', fee: 30, active: true }).expect(200)).body.message, 'Nothing changed');
  await save({ fromRegion: 'Eastern', toRegion: 'Volta', fee: 40, active: false }).expect(200);
  const changed = (await save({ fromRegion: 'Greater Accra', toRegion: 'Ashanti', fee: 45 }).expect(200)).body;
  const again = (await save({ fromRegion: 'Greater Accra', toRegion: 'Ashanti', fee: 50.5 }).expect(200)).body;
  assert.equal(again.message, 'Delivery rate updated');
  assert.equal(again.rate._id, changed.rate._id);
  assert.deepEqual(again.rate.history.map((entry: { fee: number }) => entry.fee), [50.5, 45], 'history, newest first');
  await save({ fromRegion: 'Accra', toRegion: 'Volta', fee: 10 }).expect(400);
  await save({ fromRegion: 'Eastern', toRegion: 'Volta', fee: 10.555 }).expect(400);
  await save({ fromRegion: 'Eastern', toRegion: 'Volta', fee: -1 }).expect(400);
  await save({ fromRegion: 'Eastern', toRegion: 'Volta', fee: 10, vendorId: String(lakeId) }).expect(400);
  assert.equal((await admin.get('/api/admin/delivery/rates').expect(200)).body.rates.length, 3);

  // Reading rates doesn't allow changing them: delivery:write is checked by the server, and customers get nothing.
  await ama.put('/api/admin/delivery/rates').set(header).send({ fromRegion: 'Eastern', toRegion: 'Volta', fee: 1 }).expect(401);
  const login = { email: 'rates.reader@example.test', password: 'Temporary-reader-123' };
  await admin.post('/api/admin/administrators').set(header)
    .send({ fullName: 'Rates Reader', email: login.email, temporaryPassword: login.password, permissions: ['delivery:read'] }).expect(201);
  await reader.post('/api/auth/admin/login').set(header).send(login).expect(200);
  const chosen = 'Chosen-reader-password-123';
  await reader.patch('/api/admin/account/password').set(header)
    .send({ currentPassword: login.password, newPassword: chosen, confirmPassword: chosen }).expect(200);
  assert.equal((await reader.get('/api/admin/delivery/rates').expect(200)).body.rates.length, 3);
  await reader.put('/api/admin/delivery/rates').set(header).send({ fromRegion: 'Eastern', toRegion: 'Volta', fee: 1 }).expect(403);
  const volta = (await admin.get('/api/admin/delivery/rates').expect(200)).body.rates.find((rate: { toRegion: string }) => rate.toRegion === 'Volta');
  assert.equal(volta.fee, 40, 'the refused change saved nothing');
});

test("a seller's checkout quote shows only its own cart lines, with the delivery fee to the customer's own address", async () => {
  await ama.patch(`/api/cart/${avocado}`).set(header).send({ quantity: 3 }).expect(200);
  const lake = await quoteFor(ama, 'lake-farm', amaAddress);
  assert.deepEqual(lake.seller, { name: 'Lake Farm Produce', slug: 'lake-farm', logo: '' });
  assert.deepEqual(lake.items.map((item: { name: string }) => item.name).sort(), ['Avocado', 'Honey']);
  const avocadoLine = lake.items.find((item: { name: string }) => item.name === 'Avocado');
  assert.deepEqual([avocadoLine.quantity, avocadoLine.price, avocadoLine.lineTotal, avocadoLine.stock], [3, 20, 60, 20]);
  assert.deepEqual([lake.subtotal, lake.deliveryFee, lake.tax, lake.total], [95, 60, 9.5, 164.5], 'the Eastern to Greater Accra rate of 30, for each of the two products');
  assert.deepEqual([lake.currency, lake.paymentMethod, lake.delivery], ['GHS', 'cash', { available: true, region: 'Greater Accra' }]);
  assert.equal(JSON.stringify(lake).includes(String(lakeId)) || JSON.stringify(lake).includes('Eastern'), false, "no vendor ID or the seller's private region");

  const noAddress = await quoteFor(ama, 'lake-farm');
  assert.deepEqual([noAddress.deliveryFee, noAddress.total, noAddress.delivery], [46, 150.5, null], 'the default fee for each product until an address is chosen');
  const hill = await quoteFor(ama, 'hill-farm', amaAddress);
  assert.deepEqual([hill.subtotal, hill.deliveryFee, hill.total], [30, 23, 56], 'a seller without a region pays the default fee');
  const greenFarm = await quoteFor(ama, 'greenfarm', amaAddress);
  assert.deepEqual([greenFarm.subtotal, greenFarm.deliveryFee, greenFarm.total], [300, 0, 330], 'free delivery over GH₵250 still applies');

  await ama.get(`/api/checkout/lake-farm/quote?addressId=${kofiAddress}`).expect(404);
  await ama.get('/api/checkout/no-such-farm/quote').expect(404);
  await ama.get('/api/checkout/Bad%20Slug!/quote').expect(404);
  await ama.get('/api/checkout/lake-farm/quote?addressId=nope').expect(400);
  await request(app).get('/api/checkout/lake-farm/quote').expect(401);
  await Vendor.updateOne({ _id: hillId }, { operationalStatus: 'paused' });
  try {
    await ama.get('/api/checkout/hill-farm/quote').expect(404);
  } finally {
    await Vendor.updateOne({ _id: hillId }, { operationalStatus: 'active' });
  }
});

test("placing a seller's order creates one order for that seller only, from the server cart, and replays safely", async () => {
  outbox.length = 0;
  const key = 'vendor-checkout-ama-000001';
  const extra = { items: lines([avocado, 20], [pepper, 1]), price: 0.01, total: 1, deliveryFee: 0, vendorId: String(hillId) };
  const placed = (await place(ama, 'lake-farm', amaAddress, { key, deliveryInstructions: 'Call at the gate', extra }).expect(201)).body;
  const order = placed.order;
  lakeOrder = order._id;
  assert.equal(order.vendorSnapshot.slug, 'lake-farm');
  assert.deepEqual([order.subtotal, order.deliveryFee, order.tax, order.total], [95, 60, 9.5, 164.5], 'client prices, fees and vendor IDs are ignored');
  assert.deepEqual(order.items.map((item: { name: string; quantity: number }) => [item.name, item.quantity]).sort(), [['Avocado', 3], ['Honey', 1]]);
  assert.deepEqual([order.status, order.paymentMethod, order.isPaid, order.deliveryOtp, order.parentOrderId], ['Order Placed', 'cash', false, undefined, undefined]);
  assert.equal(order.shippingAddress.addressLine1, '4 Oxford Street');
  assert.equal(order.checkoutFingerprint, undefined);

  const stored = await Order.findById(order._id).select('+checkoutKey +checkoutFingerprint').lean();
  assert.ok(stored?.vendorId?.equals(lakeId));
  assert.equal(stored?.checkoutKey, key);
  assert.ok(stored?.checkoutFingerprint);
  assert.equal(await CustomerOrder.countDocuments(), 0, 'no combined receipt');
  assert.deepEqual([await stockOf(avocado), await stockOf(honey), await stockOf(pepper)], [27, 3, 3]);
  assert.deepEqual(await cartIds(ama), [yam, pepper].sort(), "only this seller's lines left the cart");

  const lakeNotices = await Notification.find({ audience: 'vendor', vendorId: lakeId, type: 'vendor-order' }).lean();
  assert.equal(lakeNotices.length, 1);
  assert.match(lakeNotices[0]!.message, new RegExp(order.number));
  assert.equal(lakeNotices[0]!.message.includes('Ama'), false, 'no customer details for the seller');
  assert.equal(await Notification.countDocuments({ audience: 'vendor', vendorId: hillId }), 0);
  await emails(1);
  assert.equal(outbox.length, 1);
  assert.match(outbox[0]!.subject, new RegExp(order.number));
  for (const part of ['from Lake Farm Produce', 'Total: GH₵164.50']) assert.ok(outbox[0]!.text.includes(part), part);

  const again = (await place(ama, 'lake-farm', amaAddress, { key, expectedTotal: 164.5, deliveryInstructions: 'Call at the gate' }).expect(200)).body;
  assert.equal(again.order._id, order._id, 'the same request again returns the first order');
  assert.equal(await stockOf(avocado), 27, 'a replay reserves nothing');
  const reused = (await place(ama, 'lake-farm', amaAddress, { key, expectedTotal: 164.5, deliveryInstructions: 'Leave it with the neighbour' }).expect(422)).body;
  assert.equal(reused.code, 'checkout_key_reused');
  await place(ama, 'hill-farm', amaAddress, { key, expectedTotal: 56 }).expect(422);
  await place(ama, 'lake-farm', amaAddress, { key: null, expectedTotal: 164.5 }).expect(400);
  await ama.post('/api/checkout/lake-farm/orders').set(header).set('Idempotency-Key', newKey()).send({ addressId: amaAddress }).expect(400);
  const empty = (await place(ama, 'lake-farm', amaAddress, { expectedTotal: 0 }).expect(409)).body;
  assert.equal(empty.code, 'empty');
  await ama.put(`/api/orders/${order._id}/pickup`).set(header).send({ riderName: 'Kwame', riderPhone: '0241112222' }).expect(409);
  assert.equal(await Order.countDocuments({ user: order.user }), 1);
});

test('a total that changed since the customer reviewed it stops the order and keeps the cart', async () => {
  await addToCart(kofi, pepper, 1);
  const reviewed = await quoteFor(kofi, 'hill-farm', kofiAddress);
  assert.equal(reviewed.total, 34);
  await Product.updateOne({ _id: pepper }, { price: 12 });
  try {
    const changed = (await place(kofi, 'hill-farm', kofiAddress, { expectedTotal: reviewed.total }).expect(409)).body;
    assert.equal(changed.code, 'total_changed');
    assert.match(changed.message, /GH₵36\.20/);
    assert.equal(changed.quote.total, 36.2);
    assert.equal(await stockOf(pepper), 3);
    assert.deepEqual(await cartIds(kofi), [pepper]);
    await place(kofi, 'hill-farm', kofiAddress, { expectedTotal: 36.2 }).expect(201);
    assert.equal(await stockOf(pepper), 2);
  } finally {
    await Product.updateOne({ _id: pepper }, { price: 10 });
  }
});

test('a route GreenFarm does not deliver stops the order; a route without a rate costs the default fee', async () => {
  await addToCart(kofi, avocado, 1);
  const quote = await quoteFor(kofi, 'lake-farm', kofiVolta);
  assert.deepEqual(quote.delivery, { available: false, region: 'Volta' });
  const refused = (await place(kofi, 'lake-farm', kofiVolta, { expectedTotal: quote.total }).expect(409)).body;
  assert.equal(refused.code, 'delivery_unavailable');
  assert.match(refused.message, /to Volta/);
  assert.equal(await stockOf(avocado), 27);
  assert.deepEqual(await cartIds(kofi), [avocado]);
  await addToCart(kofi, yam, 1);
  const greenFarm = await quoteFor(kofi, 'greenfarm', kofiVolta);
  assert.deepEqual([greenFarm.deliveryFee, greenFarm.delivery], [23, { available: true, region: 'Volta' }]);
});

test('stock problems stop the order before anything moves, and keep the cart', async () => {
  const failed = (await place(ama, 'hill-farm', amaAddress, { expectedTotal: 56 }).expect(409)).body;
  assert.match(failed.message, /Only 2 of Pepper left/);
  assert.deepEqual(failed.problems, [{ productId: pepper, variantId: pepper, name: 'Pepper', reason: 'insufficient_stock', available: 2 }]);
  assert.equal(await stockOf(pepper), 2);
  assert.deepEqual(await cartIds(ama), [yam, pepper].sort());
});

test("each seller sees and fulfils only its own orders, and can't mark them delivered or paid", async () => {
  const lakeMember = await customer('Lake Staff', 'lake.staff@example.com');
  const hillMember = await customer('Hill Staff', 'hill.staff@example.com');
  const grant = (vendorId: mongoose.Types.ObjectId, userId: string) => admin.put(`/api/admin/vendors/${vendorId}/members/${userId}`).set(header)
    .send({ active: true, role: 'manager', permissions: ['orders:read', 'orders:write'] }).expect(200);
  await grant(lakeId, lakeMember.userId);
  await grant(hillId, hillMember.userId);
  const lakeList = (await lakeMember.agent.get('/api/vendors/lake-farm/history').expect(200)).body.orders;
  assert.deepEqual(lakeList.map((entry: { _id: string }) => entry._id), [lakeOrder]);
  const hillList = (await hillMember.agent.get('/api/vendors/hill-farm/history').expect(200)).body.orders;
  assert.equal(hillList.some((entry: { _id: string }) => entry._id === lakeOrder), false);
  await hillMember.agent.get(`/api/vendors/hill-farm/history/${lakeOrder}`).expect(404);
  assert.ok([403, 404].includes((await hillMember.agent.get(`/api/vendors/lake-farm/history/${lakeOrder}`)).status), 'not a member of that seller');
  await hillMember.agent.patch(`/api/vendors/hill-farm/orders/${lakeOrder}/status`).set(header).send({ status: 'Confirmed' }).expect(404);
  const status = (value: string) => lakeMember.agent.patch(`/api/vendors/lake-farm/orders/${lakeOrder}/status`).set(header).send({ status: value });
  await status('Delivered').expect(400);
  await status('Confirmed').expect(200);
  await status('Packed').expect(200);
  const stored = await Order.findById(lakeOrder).lean();
  assert.deepEqual([stored?.status, stored?.isPaid], ['Packed', false]);
});

test("GreenFarm assigns a rider, who sees where to collect the seller's order; the admin sees it too", async () => {
  const rider = browser(app);
  const riderId = await becomePartner(admin, rider, 'kojo@example.com', 'Kojo Rider');
  await admin.patch(`/api/admin/orders/${lakeOrder}/partner`).set(header).send({ partnerId: riderId }).expect(200);
  const { deliveries } = (await rider.get('/api/delivery/deliveries').expect(200)).body;
  assert.equal(deliveries.length, 1);
  assert.deepEqual(deliveries[0].order.pickup, {
    name: 'Lake Farm Produce', logo: '', verified: false, phone: '0201234567', address: '12 Lake Road', city: 'Koforidua', region: 'Eastern',
    digitalAddress: 'EN-123-4567', directions: 'Blue gate by the pharmacy',
  });
  // The rider's prices are the customer's receipt: the lines, delivery fee and tax add up to the total, and nothing says who earns what.
  const { items, deliveryFee, tax, total } = deliveries[0].order;
  const cents = (value: number) => Math.round(value * 100);
  assert.ok(items.length && items.every((item: object) => Object.keys(item).sort().join() === 'image,name,price,quantity,unit'));
  assert.equal(items.reduce((sum: number, item: { price: number; quantity: number }) => sum + cents(item.price) * item.quantity, 0) + cents(deliveryFee) + cents(tax), cents(total));
  assert.equal(deliveries[0].order.commission ?? deliveries[0].order.riderShare, undefined);
  await Vendor.updateOne({ _id: lakeId }, { $set: { logo: 'https://example.com/lake.png', 'administration.verificationStatus': 'verified' } });
  const { pickup } = (await rider.get(`/api/delivery/deliveries/${deliveries[0]._id}`).expect(200)).body.delivery.order;
  assert.deepEqual([pickup.logo, pickup.verified], ['https://example.com/lake.png', true]);
  assert.equal(deliveries[0].order.deliveryOtp, undefined, 'riders never get the code');
  assert.equal((await admin.get(`/api/admin/orders/${lakeOrder}`).expect(200)).body.order.pickupFrom.address, '12 Lake Road');
});

test('the waiting limit counts orders waiting to be confirmed', async () => {
  // Kofi has one hill order waiting. Two more fill the limit.
  await place(kofi, 'greenfarm', kofiAddress).expect(201);
  await place(kofi, 'lake-farm', kofiAddress).expect(201);
  await addToCart(kofi, honey, 1);
  const blocked = (await place(kofi, 'lake-farm', kofiAddress).expect(409)).body;
  assert.match(blocked.message, /3 orders waiting to be confirmed/);
  assert.deepEqual(await cartIds(kofi), [honey]);
});

test('the same checkout sent twice at once places it once; two customers racing for a last unit get one sale', async () => {
  const yaa = await customer('Yaa Asante', 'yaa@example.com');
  await addToCart(yaa.agent, avocado, 1);
  const key = newKey();
  const before = await stockOf(avocado);
  const [first, second] = await Promise.all([1, 2].map(() => place(yaa.agent, 'lake-farm', yaa.home, { key, expectedTotal: 52 })));
  assert.ok([first!.status, second!.status].every((status) => status === 200 || status === 201), `${first!.status} ${second!.status}`);
  assert.equal(first!.body.order._id, second!.body.order._id);
  assert.equal(await stockOf(avocado), before! - 1);
  assert.equal(await Order.countDocuments({ user: yaa.userId }), 1);

  await Product.updateOne({ _id: honey }, { stock: 1 });
  const efua = await customer('Efua Boateng', 'efua@example.com');
  await addToCart(ama, honey, 1);
  await addToCart(efua.agent, honey, 1);
  const race = await Promise.all([place(ama, 'lake-farm', amaAddress, { expectedTotal: 68.5 }), place(efua.agent, 'lake-farm', efua.home, { expectedTotal: 68.5 })]);
  assert.deepEqual(race.map((response) => response.status).sort(), [201, 409]);
  assert.equal(await stockOf(honey), 0);
});

test('the older POST /api/orders places one seller at a time', async () => {
  const esi = await customer('Esi Ofori', 'esi@example.com');
  const several = (await oldCheckout(esi.agent, esi.home, lines([yam, 1], [avocado, 1])).expect(409)).body;
  assert.match(several.message, /checked out separately/);
  const key = newKey();
  const placed = (await oldCheckout(esi.agent, esi.home, lines([avocado, 1]), key).expect(201)).body;
  assert.equal(placed.checkout, null);
  assert.equal(placed.order.vendorSnapshot.slug, 'lake-farm');
  assert.equal(placed.order.deliveryFee, 30, 'the same delivery rate as the vendor checkout');
  assert.equal((await oldCheckout(esi.agent, esi.home, lines([avocado, 1]), key).expect(200)).body.order._id, placed.order._id);
  assert.equal(await CustomerOrder.countDocuments(), 0);
  await request(app).post('/api/orders').set(header).send({ addressId: esi.home, paymentMethod: 'cash', items: lines([avocado, 1]) }).expect(401);
  await esi.agent.post('/api/orders').set(header).send({ addressId: esi.home, paymentMethod: 'card', items: lines([avocado, 1]) }).expect(400);
  await oldCheckout(esi.agent, amaAddress, lines([avocado, 1])).expect(404);
});

test('receipts from the earlier combined checkout stay readable and cancellable by their customer only', async () => {
  const abena = await customer('Abena Darko', 'abena@example.com');
  const key = newKey();
  const user = new mongoose.Types.ObjectId(abena.userId);
  const item = (product: string, name: string, price: number) => ({ product, name, image: listing.image, unit: '1kg', price, quantity: 1 });
  const receipt = await mongoose.connection.transaction(async (session) => {
    const [parent] = await CustomerOrder.create([{ user, checkoutKey: key, paymentMethod: 'cash', subtotal: 170, deliveryFee: 23, tax: 17, total: 210 }], { session });
    for (const [vendorId, line, totals] of [
      [GREENFARM_VENDOR_ID, item(yam, 'Yam', 150), { subtotal: 150, deliveryFee: 0, tax: 15, total: 165 }],
      [lakeId, item(avocado, 'Avocado', 20), { subtotal: 20, deliveryFee: 23, tax: 2, total: 45 }],
    ] as const) {
      await new Order({ vendorId, parentOrderId: parent!._id, user, customer: { name: 'Abena Darko', email: 'abena@example.com' }, items: [line],
        shippingAddress: address, paymentMethod: 'cash', ...totals, deliveryOtp: '123456', statusHistory: [{ status: 'Order Placed' }] }).save({ session });
    }
    return parent!;
  });
  const view = (await abena.agent.get(`/api/orders/checkouts/${receipt._id}`).expect(200)).body.checkout;
  assert.deepEqual(view.orders.map((order: { vendorSnapshot: { slug: string } }) => order.vendorSnapshot.slug), ['greenfarm', 'lake-farm']);
  await kofi.get(`/api/orders/checkouts/${receipt._id}`).expect(404);
  await kofi.post(`/api/orders/checkouts/${receipt._id}/cancel`).set(header).expect(404);
  await place(abena.agent, 'lake-farm', abena.home, { key, expectedTotal: 0 }).expect(422);
  assert.equal((await oldCheckout(abena.agent, abena.home, lines([yam, 1]), key).expect(200)).body.checkout._id, String(receipt._id));
  const cancelled = (await abena.agent.post(`/api/orders/checkouts/${receipt._id}/cancel`).set(header).expect(200)).body;
  assert.equal(cancelled.message, '2 orders cancelled');
  assert.deepEqual([cancelled.checkout.status, cancelled.checkout.paymentStatus], ['cancelled', 'void']);
  // Phase 12: cancelling again changes nothing and isn't an error.
  assert.equal((await abena.agent.post(`/api/orders/checkouts/${receipt._id}/cancel`).set(header).expect(200)).body.message, 'This order is already cancelled');
});

test('with the switch off, only GreenFarm can be checked out, without a receipt', async () => {
  useMarketplaceCheckout(false);
  try {
    assert.equal((await visitor.get(`/api/products/${avocado}`).expect(200)).body.product.checkoutAvailable, false);
    const kwesi = await customer('Kwesi Appiah', 'kwesi@example.com');
    await kwesi.agent.post('/api/cart').set(header).send({ productId: avocado, quantity: 1 }).expect(404);
    await kwesi.agent.get('/api/checkout/lake-farm/quote').expect(404);
    await addToCart(kwesi.agent, yam, 1);
    const quote = await quoteFor(kwesi.agent, 'greenfarm', kwesi.home);
    assert.deepEqual([quote.subtotal, quote.deliveryFee, quote.total], [150, 23, 188]);
    const placed = (await place(kwesi.agent, 'greenfarm', kwesi.home, { expectedTotal: quote.total }).expect(201)).body;
    assert.equal(placed.order.vendorSnapshot.slug, 'greenfarm');
    assert.equal(placed.order.parentOrderId, undefined);
    assert.deepEqual(await cartIds(kwesi.agent), []);
  } finally {
    useMarketplaceCheckout(true);
  }
});
