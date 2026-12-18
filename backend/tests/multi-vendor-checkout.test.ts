/**
 * Phase 11 step 1: the multi-vendor cart, quote and checkout, through HTTP against a temporary in-memory replica set.
 *
 * Covers: listings from several sellers in one cart, grouped by the seller stored on each product; per-seller pricing
 * (delivery fee and tax per seller order) with totals that are exactly the sum of the parts; one CustomerOrder
 * receipt with one child order per seller; prices, totals and vendor IDs sent by the client being ignored; all or
 * nothing when any seller's part has a problem; a closed seller; replaying a checkout; the waiting limit counting
 * checkouts; per-seller notices and one customer receipt email; cancelling one seller's part; the customer's own rider
 * for GreenFarm orders only; independent sellers' exact stock staying private; the switch turned off; checking out
 * one seller only; the customer's checkout page and cancelling what is left of it; and where riders and the admin
 * collect an independent seller's order.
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
const password = 'Test-password-123';
const address = { label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' };
const listing = { description: 'Fresh from the farm', image: 'https://example.com/item.png', unit: '1kg', category: 'fruits-vegetables' };
let database: MongoMemoryReplSet;
let lakeId: mongoose.Types.ObjectId;
let hillId: mongoose.Types.ObjectId;
let yam: string; // GreenFarm, 150 each
let avocado: string; // Lake Farm, 20 each, 30 in stock
let honey: string; // Lake Farm, 35 each, 4 in stock
let pepper: string; // Hill Farm, 10 each, 3 in stock
let amaAddress: string;
let kofiAddress: string;

/** An independent seller's published, approved listing, created straight in the database. */
async function sellerListing(vendorId: mongoose.Types.ObjectId, name: string, price: number, stock: number) {
  const product = await Product.create({ ...listing, vendorId, name, price, stock, publicationStatus: 'published', moderationStatus: 'approved' });
  return String(product._id);
}
const stockOf = async (id: string) => (await Product.findById(id).select('stock').lean())?.stock;
const lines = (...pairs: [string, number][]) => pairs.map(([productId, quantity]) => ({ productId, quantity }));
const checkout = (agent: typeof ama, addressId: string, items: unknown[], key?: string) => {
  const call = agent.post('/api/orders').set(header);
  if (key) call.set('Idempotency-Key', key);
  return call.send({ addressId, paymentMethod: 'cash', items });
};
async function emails(count: number) {
  const until = Date.now() + 3000;
  while (outbox.length < count && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 20));
}

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_multi_vendor_checkout'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  yam = (await admin.post('/api/products').set(header).send({ ...listing, name: 'Yam', price: 150, stock: 10, isOrganic: false }).expect(201)).body.product._id;
  lakeId = (await Vendor.create({ name: 'Lake Farm Produce', slug: 'lake-farm', status: 'approved' }))._id;
  hillId = (await Vendor.create({ name: 'Hill Farm', slug: 'hill-farm', status: 'approved' }))._id;
  avocado = await sellerListing(lakeId, 'Avocado', 20, 30);
  honey = await sellerListing(lakeId, 'Honey', 35, 4);
  pepper = await sellerListing(hillId, 'Pepper', 10, 3);
  await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.com', phone: '0241234567', password }).expect(201);
  amaAddress = (await ama.post('/api/addresses').set(header).send(address).expect(201)).body.addresses[0]._id;
  await kofi.post('/api/auth/register').set(header).send({ fullName: 'Kofi Mensah', email: 'kofi@example.com', password }).expect(201);
  kofiAddress = (await kofi.post('/api/addresses').set(header).send({ ...address, fullName: 'Kofi Mensah' }).expect(201)).body.addresses[0]._id;
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('independent listings can be bought, and their exact stock stays private in public reads', async () => {
  const { product } = (await visitor.get(`/api/products/${avocado}`).expect(200)).body;
  assert.equal(product.checkoutAvailable, true);
  assert.equal(product.stock, 1, 'the public figure for an independent seller is still masked');
  assert.equal(product.vendorId, undefined);
  assert.equal((await visitor.get(`/api/products/${yam}`).expect(200)).body.product.stock, 10, "GreenFarm's own stock is public as before");
});

test('the cart takes several sellers, groups them by seller and prices each group on the server', async () => {
  await ama.post('/api/cart').set(header).send({ productId: yam, quantity: 2 }).expect(200);
  await ama.post('/api/cart').set(header).send({ productId: avocado, quantity: 20 }).expect(200);
  await ama.post('/api/cart').set(header).send({ productId: avocado, quantity: 5 }).expect(200);
  await ama.post('/api/cart').set(header).send({ productId: pepper, quantity: 5 }).expect(200);
  const cart = (await ama.post('/api/cart').set(header).send({ productId: honey, quantity: 1 }).expect(200)).body;
  const line = (id: string) => cart.items.find((item: { product: { _id: string } }) => item.product._id === id);
  assert.equal(line(avocado).quantity, 20, 'capped at the most one customer may buy');
  assert.equal(line(avocado).maxQuantity, 20, "an independent seller's stock above the cap isn't revealed");
  assert.equal(line(pepper).quantity, 3, 'capped at the real stock, not the masked public figure');
  assert.equal(line(pepper).maxQuantity, 3);
  assert.equal(line(avocado).product.stock, 1, 'the product keeps the public projection');
  assert.deepEqual(cart.groups.map((group: { seller: { slug: string } }) => group.seller.slug), ['greenfarm', 'lake-farm', 'hill-farm']);
  const [greenFarm, lake, hill] = cart.groups;
  assert.deepEqual(greenFarm.productIds, [yam]);
  assert.deepEqual(lake.productIds.sort(), [avocado, honey].sort());
  assert.deepEqual({ ...greenFarm, seller: undefined, productIds: undefined }, { seller: undefined, productIds: undefined, subtotal: 300, deliveryFee: 0, tax: 30, total: 330 });
  assert.deepEqual([lake.subtotal, lake.deliveryFee, lake.tax, lake.total], [435, 0, 43.5, 478.5]);
  assert.deepEqual([hill.subtotal, hill.deliveryFee, hill.tax, hill.total], [30, 23, 3, 56], 'each seller order has its own delivery fee');
  assert.deepEqual(cart.totals, { subtotal: 765, deliveryFee: 23, tax: 76.5, total: 864.5 });
  assert.equal(JSON.stringify(cart).includes(String(lakeId)), false, 'no vendor IDs in the cart');
});

test('quotes group by the stored seller and ignore client prices and vendor IDs', async () => {
  const { quote } = (await visitor.post('/api/orders/quote').set(header).send({ items: [
    { productId: avocado, quantity: 2, price: 0.01, vendorId: String(hillId) },
    { productId: pepper, quantity: 1, total: 0 },
    { productId: String(new mongoose.Types.ObjectId()), quantity: 1 },
  ] }).expect(200)).body;
  assert.deepEqual(quote.groups.map((group: { seller: { name: string } }) => group.seller.name), ['Lake Farm Produce', 'Hill Farm']);
  assert.equal(quote.groups[0].items[0].price, 20);
  assert.equal(quote.groups[0].items[0].stock, 20, "an independent seller's stock is shown no higher than the per-product limit");
  assert.deepEqual([quote.groups[0].total, quote.groups[1].total], [67, 34]);
  assert.deepEqual([quote.subtotal, quote.deliveryFee, quote.tax, quote.total], [50, 46, 5, 101]);
  assert.equal(quote.items.length, 2, 'the flat list still holds every line that can be bought');
  assert.deepEqual(quote.problems.map((problem: { reason: string }) => problem.reason), ['unavailable'], 'an unknown product is a problem, not a group');
  assert.equal(JSON.stringify(quote).includes(String(lakeId)), false);
});

test('one checkout places a receipt and one order per seller, notifies each seller about its own order only, and replays', async () => {
  outbox.length = 0;
  const key = 'checkout-ama-0000000001';
  const sent = lines([yam, 2], [avocado, 3], [pepper, 1]).map((line) => ({ ...line, price: 0.01, vendorId: String(GREENFARM_VENDOR_ID) }));
  const placed = (await checkout(ama, amaAddress, sent, key).expect(201)).body;
  assert.equal(placed.checkout.orders.length, 3);
  assert.equal(placed.order._id, placed.checkout.orders[0]._id, '`order` is the first seller order, for storefronts that expect one');
  const [greenFarm, lake, hill] = placed.checkout.orders;
  assert.deepEqual([greenFarm.vendorSnapshot.name, lake.vendorSnapshot.name, hill.vendorSnapshot.name], ['GreenFarm', 'Lake Farm Produce', 'Hill Farm']);
  assert.deepEqual([greenFarm.total, lake.total, hill.total], [330, 89, 34]);
  assert.equal(lake.items[0].price, 20, 'the client price was ignored');
  assert.deepEqual([placed.checkout.subtotal, placed.checkout.deliveryFee, placed.checkout.tax, placed.checkout.total], [370, 46, 37, 453]);
  assert.equal(placed.checkout.number, String(placed.checkout._id).slice(-8).toUpperCase());
  assert.ok(placed.checkout.orders.every((order: { deliveryOtp?: string; status: string }) => order.deliveryOtp === undefined && order.status === 'Order Placed'));

  const stored = await Order.find({ parentOrderId: placed.checkout._id }).select('vendorId parentOrderId +checkoutKey').lean();
  assert.deepEqual(stored.map((order) => String(order.vendorId)).sort(), [String(GREENFARM_VENDOR_ID), String(lakeId), String(hillId)].sort());
  assert.ok(stored.every((order) => order.checkoutKey === undefined), 'the replay key lives on the receipt only');
  assert.deepEqual([await stockOf(yam), await stockOf(avocado), await stockOf(pepper)], [8, 27, 2]);
  assert.deepEqual((await ama.get('/api/cart').expect(200)).body.items.map((item: { product: { _id: string } }) => item.product._id), [honey],
    'the bought lines leave the cart with the checkout; honey was in the cart but not in this checkout');

  const lakeNotices = await Notification.find({ audience: 'vendor', vendorId: lakeId, type: 'vendor-order' }).lean();
  assert.equal(lakeNotices.length, 1);
  assert.match(lakeNotices[0]!.message, new RegExp(lake.number));
  assert.equal(lakeNotices[0]!.message.includes(hill.number) || lakeNotices[0]!.message.includes('Ama'), false, "a seller hears about its own order only, with no customer details");
  assert.equal(await Notification.countDocuments({ audience: 'vendor', vendorId: GREENFARM_VENDOR_ID }), 0, "GreenFarm's part goes to the admin");
  assert.equal(await Notification.countDocuments({ title: 'New customer order' }), 3, 'the admin hears about each seller order, since riders go per order');
  const customer = await Notification.find({ recipient: placed.order.user, type: 'order' }).lean();
  assert.equal(customer.length, 1, 'the customer gets one notification for the checkout');
  assert.match(customer[0]!.message, /3 sellers/);

  await emails(1);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(outbox.length, 1, 'one receipt email for the whole checkout');
  assert.match(outbox[0]!.subject, new RegExp(placed.checkout.number));
  for (const part of ['GreenFarm', 'Lake Farm Produce', 'Hill Farm', 'pay each rider', 'Total: GH₵453.00']) assert.ok(outbox[0]!.text.includes(part), part);

  const again = (await checkout(ama, amaAddress, sent, key).expect(200)).body;
  assert.equal(again.checkout._id, placed.checkout._id);
  assert.deepEqual(again.checkout.orders.map((order: { _id: string }) => order._id), placed.checkout.orders.map((order: { _id: string }) => order._id));
  assert.equal(await CustomerOrder.countDocuments({ user: placed.order.user }), 1);
  assert.equal(await stockOf(pepper), 2, 'a replay reserves nothing');
});

test("a problem in any seller's part stops the whole checkout before stock moves", async () => {
  const before = await CustomerOrder.countDocuments();
  const failed = (await checkout(kofi, kofiAddress, lines([avocado, 2], [pepper, 3])).expect(409)).body;
  assert.match(failed.message, /Only 2 of Pepper left/);
  assert.deepEqual(failed.problems, [{ productId: pepper, name: 'Pepper', reason: 'insufficient_stock', available: 2 }]);
  assert.equal(await stockOf(avocado), 27, "the other seller's stock didn't move");
  assert.equal(await CustomerOrder.countDocuments(), before);
});

test('a closed seller drops out of quotes and stops checkouts that include it', async () => {
  await Vendor.updateOne({ _id: hillId }, { operationalStatus: 'paused' });
  try {
    const { quote } = (await visitor.post('/api/orders/quote').set(header).send({ items: lines([avocado, 1], [pepper, 1]) }).expect(200)).body;
    assert.deepEqual(quote.groups.map((group: { seller: { slug: string } }) => group.seller.slug), ['lake-farm']);
    assert.deepEqual(quote.problems, [{ productId: pepper, reason: 'unavailable', available: 0 }]);
    assert.equal(quote.total, 45, 'a seller with nothing to buy adds no delivery fee');
    await checkout(kofi, kofiAddress, lines([avocado, 1], [pepper, 1])).expect(409);
    assert.equal(await stockOf(avocado), 27);
  } finally {
    await Vendor.updateOne({ _id: hillId }, { operationalStatus: 'active' });
  }
});

test('the waiting limit counts checkouts, not seller orders', async () => {
  await checkout(kofi, kofiAddress, lines([yam, 1], [avocado, 1], [pepper, 1])).expect(201);
  await checkout(kofi, kofiAddress, lines([avocado, 1], [honey, 1])).expect(201);
  await checkout(kofi, kofiAddress, lines([yam, 1])).expect(201);
  const blocked = (await checkout(kofi, kofiAddress, lines([avocado, 1])).expect(409)).body;
  assert.match(blocked.message, /3 orders waiting to be confirmed/);
});

test("cancelling one seller's part restores only its stock; only GreenFarm orders can be collected by the customer's rider", async () => {
  const { orders } = (await ama.get('/api/orders').expect(200)).body;
  const lake = orders.find((order: { vendorSnapshot?: { slug: string } }) => order.vendorSnapshot?.slug === 'lake-farm');
  const greenFarm = orders.find((order: { vendorSnapshot?: { slug: string } }) => order.vendorSnapshot?.slug === 'greenfarm');
  const yamBefore = await stockOf(yam);
  const avocadoBefore = await stockOf(avocado);
  await ama.put(`/api/orders/${lake._id}/pickup`).set(header).send({ riderName: 'Kwame', riderPhone: '0241112222' }).expect(409);
  await ama.put(`/api/orders/${greenFarm._id}/pickup`).set(header).send({ riderName: 'Kwame', riderPhone: '0241112222' }).expect(200);
  await ama.post(`/api/orders/${lake._id}/cancel`).set(header).expect(200);
  assert.equal(await stockOf(avocado), avocadoBefore! + 3);
  assert.equal(await stockOf(yam), yamBefore, "GreenFarm's part is untouched");
  assert.equal((await Order.findById(greenFarm._id).lean())?.status, 'Order Placed');
  assert.equal(await Notification.countDocuments({ audience: 'vendor', vendorId: lakeId, title: 'Order cancelled' }), 1);
});

test('with the switch off, only GreenFarm listings can be bought, as before Phase 11', async () => {
  useMarketplaceCheckout(false);
  try {
    assert.equal((await visitor.get(`/api/products/${avocado}`).expect(200)).body.product.checkoutAvailable, false);
    await kofi.post('/api/cart').set(header).send({ productId: avocado, quantity: 1 }).expect(404);
    const { quote } = (await visitor.post('/api/orders/quote').set(header).send({ items: lines([yam, 1], [avocado, 1]) }).expect(200)).body;
    assert.deepEqual(quote.groups.map((group: { seller: { slug: string } }) => group.seller.slug), ['greenfarm']);
    assert.deepEqual(quote.problems.map((problem: { productId: string }) => problem.productId), [avocado]);
    const fresh = browser(app);
    await fresh.post('/api/auth/register').set(header).send({ fullName: 'Efua Boateng', email: 'efua@example.com', password }).expect(201);
    const home = (await fresh.post('/api/addresses').set(header).send({ ...address, fullName: 'Efua Boateng' }).expect(201)).body.addresses[0]._id;
    await checkout(fresh, home, lines([avocado, 1])).expect(409);
    const placed = (await checkout(fresh, home, lines([yam, 1])).expect(201)).body;
    assert.equal(placed.checkout.orders.length, 1, 'a GreenFarm checkout still gets a receipt');
    assert.equal(placed.order.vendorSnapshot.slug, 'greenfarm');
  } finally {
    useMarketplaceCheckout(true);
  }
});

test('order requests still need a signed-in customer and cash', async () => {
  await request(app).post('/api/orders').set(header).send({ addressId: amaAddress, paymentMethod: 'cash', items: lines([avocado, 1]) }).expect(401);
  // Ama is under the waiting limit (Kofi is at it), so these reach the address and payment checks.
  await checkout(ama, kofiAddress, lines([avocado, 1])).expect(404);
  await ama.post('/api/orders').set(header).send({ addressId: amaAddress, paymentMethod: 'card', items: lines([avocado, 1]) }).expect(400);
});

test('the same checkout sent twice at once places it once; two customers racing for a last unit get one sale', async () => {
  assert.equal(await stockOf(pepper), 1);
  const key = 'checkout-ama-race-000001';
  const [first, second] = await Promise.all([1, 2].map(() => checkout(ama, amaAddress, lines([avocado, 1], [pepper, 1]), key)));
  assert.ok([first!.status, second!.status].every((status) => status === 200 || status === 201), 'neither send fails, even when the loser runs out of stock');
  assert.equal(first!.body.checkout._id, second!.body.checkout._id);
  assert.equal(await stockOf(pepper), 0);
  assert.equal(await CustomerOrder.countDocuments({ user: first!.body.order.user, _id: first!.body.checkout._id }), 1);

  await Product.updateOne({ _id: honey }, { stock: 1 });
  const efua = browser(app);
  await efua.post('/api/auth/login').set(header).send({ email: 'efua@example.com', password }).expect(200);
  const efuaAddress = (await efua.get('/api/addresses').expect(200)).body.addresses[0]._id;
  const race = await Promise.all([checkout(ama, amaAddress, lines([honey, 1])), checkout(efua, efuaAddress, lines([honey, 1]))]);
  assert.deepEqual(race.map((response) => response.status).sort(), [201, 409]);
  assert.equal(await stockOf(honey), 0);
  assert.equal(await Order.countDocuments({ 'items.product': honey, status: 'Order Placed' }), 2, 'one earlier order (Kofi) and the race winner');
});

test("checking out one seller keeps the rest of the cart; a checkout page and its cancel are the customer's own", async () => {
  const yaa = browser(app);
  await yaa.post('/api/auth/register').set(header).send({ fullName: 'Yaa Asante', email: 'yaa@example.com', password }).expect(201);
  const home = (await yaa.post('/api/addresses').set(header).send({ ...address, fullName: 'Yaa Asante' }).expect(201)).body.addresses[0]._id;
  await yaa.post('/api/cart').set(header).send({ productId: yam, quantity: 1 }).expect(200);
  await yaa.post('/api/cart').set(header).send({ productId: avocado, quantity: 2 }).expect(200);
  const lakeOnly = (await checkout(yaa, home, lines([avocado, 2])).expect(201)).body;
  assert.equal(lakeOnly.checkout.orders.length, 1);
  assert.deepEqual((await yaa.get('/api/cart').expect(200)).body.items.map((item: { product: { _id: string } }) => item.product._id), [yam],
    "the other seller's items stay in the cart");

  const view = (await yaa.get(`/api/orders/checkouts/${lakeOnly.checkout._id}`).expect(200)).body.checkout;
  assert.equal(view.orders[0]._id, lakeOnly.order._id);
  await kofi.get(`/api/orders/checkouts/${lakeOnly.checkout._id}`).expect(404);
  await kofi.post(`/api/orders/checkouts/${lakeOnly.checkout._id}/cancel`).set(header).expect(404);
  await request(app).get(`/api/orders/checkouts/${lakeOnly.checkout._id}`).expect(401);

  const both = (await checkout(yaa, home, lines([yam, 1], [avocado, 1])).expect(201)).body.checkout;
  const [greenFarm, lake] = both.orders;
  await Vendor.updateOne({ _id: lakeId }, { administration: {
    phone: '0201234567', address: '12 Lake Road', city: 'Tema', region: 'Greater Accra', digitalAddress: 'GT-123-4567', pickupNotes: 'Blue gate by the pharmacy',
  } });
  const rider = browser(app);
  const riderId = await becomePartner(admin, rider, 'kojo@example.com', 'Kojo Rider');
  await admin.patch(`/api/admin/orders/${lake._id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
  await admin.patch(`/api/admin/orders/${lake._id}/partner`).set(header).send({ partnerId: riderId }).expect(200);
  const { deliveries } = (await rider.get('/api/delivery/deliveries').expect(200)).body;
  assert.equal(deliveries.length, 1);
  assert.deepEqual(deliveries[0].order.pickup, {
    name: 'Lake Farm Produce', phone: '0201234567', address: '12 Lake Road', city: 'Tema', region: 'Greater Accra',
    digitalAddress: 'GT-123-4567', directions: 'Blue gate by the pharmacy',
  }, 'the rider sees where to collect the seller order');
  const adminView = (await admin.get(`/api/admin/orders/${lake._id}`).expect(200)).body.order;
  assert.equal(adminView.pickupFrom.address, '12 Lake Road');
  assert.equal((await admin.get(`/api/admin/orders/${greenFarm._id}`).expect(200)).body.order.pickupFrom, null, "GreenFarm's own orders leave the store as before");

  const cancelled = (await yaa.post(`/api/orders/checkouts/${both._id}/cancel`).set(header).expect(200)).body;
  assert.equal(cancelled.message, '1 order cancelled');
  assert.deepEqual(cancelled.checkout.orders.map((order: { status: string }) => order.status), ['Cancelled', 'Assigned'], 'a part a rider already has is left alone');
  await yaa.post(`/api/orders/checkouts/${both._id}/cancel`).set(header).expect(409);
});
