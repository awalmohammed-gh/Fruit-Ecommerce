/**
 * Suspending a seller (audit 2026-12-26, GF-19): a reason is required, staff choose what happens to the orders still
 * at the shop, cancelled ones go back on sale and the customer is told, and the admin hears what is still open.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Notification from '../models/Notification.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({
  jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin,
  origins: ['https://shop.greenfarm.test'], verifySignUps: false, marketplaceCheckout: true,
});
const admin = browser(app);
const address = { label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' };
const listing = { description: 'Fresh from the farm', image: 'https://example.com/item.png', unit: '1kg', category: 'fruits-vegetables' };
let database: MongoMemoryReplSet;
let people = 0;
type Agent = ReturnType<typeof browser>;

async function customer() {
  const agent = browser(app);
  people += 1;
  await agent.post('/api/auth/register').set(header).send({ fullName: `Customer ${people}`, email: `buyer${people}@example.com`, password: 'Test-password-123' }).expect(201);
  const home = (await agent.post('/api/addresses').set(header).send(address).expect(201)).body.addresses[0]._id as string;
  return { agent, home };
}

/** A new approved seller with one product of 20 in stock. */
async function seller(name: string) {
  const slug = `${name.toLowerCase().replace(/\W+/g, '-')}-${people}`;
  const vendor = await Vendor.create({ name, slug, status: 'approved', administration: { region: 'Greater Accra' } });
  const product = await Product.create({ ...listing, vendorId: vendor._id, name: `${name} mangoes`, price: 20, stock: 20, publicationStatus: 'published', moderationStatus: 'approved' });
  return { id: String(vendor._id), slug, product: String(product._id) };
}

/** A customer orders one unit from the seller through the real checkout. Returns the order's ID and its customer. */
async function order(shop: { slug: string; product: string }, buyer?: { agent: Agent; home: string }) {
  const who = buyer ?? await customer();
  await who.agent.post('/api/cart').set(header).send({ productId: shop.product, quantity: 1 }).expect(200);
  const quote = (await who.agent.get(`/api/checkout/${shop.slug}/quote?addressId=${who.home}`).expect(200)).body.quote;
  const placed = await who.agent.post(`/api/checkout/${shop.slug}/orders`).set(header).set('Idempotency-Key', `suspension-${randomBytes(12).toString('hex')}`)
    .send({ addressId: who.home, expectedTotal: quote.total }).expect(201);
  return { id: String(placed.body.order._id), buyer: who };
}

const stockOf = async (product: string) => (await Product.findById(product).lean())?.stock;
const suspend = (vendorId: string, body: Record<string, unknown>) => admin.patch(`/api/admin/vendors/${vendorId}/status`).set(header).send({ status: 'suspended', ...body });

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_seller_suspension'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('a suspension needs a reason, and a choice for orders still at the shop', async () => {
  const shop = await seller('Lake Farm');
  await order(shop);
  const silent = await suspend(shop.id, {}).expect(400);
  assert.match(silent.body.message, /reason/i);
  await suspend(shop.id, { reason: 'Checking documents.', openOrders: 'later' }).expect(400);
  const unasked = await suspend(shop.id, { reason: 'Checking documents.' }).expect(409);
  assert.match(unasked.body.message, /1 open order still at their shop/);
  assert.equal((await Vendor.findById(shop.id).lean())?.status, 'approved', 'nothing changed');
  // The Profile tab shows the same count before staff decide.
  const detail = (await admin.get(`/api/admin/vendors/${shop.id}`).expect(200)).body;
  assert.deepEqual(detail.openOrders, { atSeller: 1, open: 1 });
});

test('"cancel" cancels the orders at the shop, puts the stock back and tells each customer; the rest stay and the admin hears', async () => {
  const shop = await seller('Hill Farm');
  const placed = await order(shop);
  const confirmed = await order(shop);
  const paid = await order(shop);
  const onTheWay = await order(shop);
  await Order.updateOne({ _id: confirmed.id }, { $set: { status: 'Confirmed' } });
  // Paid before delivery: it needs a refund first, so it can't be cancelled here.
  await Order.updateOne({ _id: paid.id }, { $set: { status: 'Confirmed', isPaid: true, paidAt: new Date() } });
  await Order.updateOne({ _id: onTheWay.id }, { $set: { status: 'Out for Delivery' } });
  assert.equal(await stockOf(shop.product), 16);

  const answer = (await suspend(shop.id, { reason: 'Checking documents.', openOrders: 'cancel' }).expect(200)).body;
  assert.equal(answer.vendor.status, 'suspended');
  assert.deepEqual(answer.openOrders, { cancelled: 2, open: 2 });

  for (const { id } of [placed, confirmed]) {
    const saved = await Order.findById(id).lean();
    assert.equal(saved?.status, 'Cancelled');
    assert.equal(saved?.cancelCode, 'greenfarm');
    assert.equal(saved?.cancelReason, "Cancelled by GreenFarm: the seller can't fulfil orders right now");
  }
  assert.equal((await Order.findById(paid.id).lean())?.status, 'Confirmed');
  assert.equal((await Order.findById(onTheWay.id).lean())?.status, 'Out for Delivery');
  assert.equal(await stockOf(shop.product), 18, 'the two cancelled units are back on sale');

  // The customer reads why, and never the staff's reason (that is for the seller).
  const notice = (await placed.buyer.agent.get('/api/notifications').expect(200)).body.notifications
    .find((item: { title: string }) => item.title === 'Order cancelled');
  assert.match(notice.message, /GreenFarm had to cancel your order #\w+ because the seller can't fulfil orders right now/);
  assert.doesNotMatch(notice.message, /Checking documents/);

  const alert = await Notification.findOne({ recipientAccount: 'admin', title: 'Hill Farm suspended' }).lean();
  assert.equal(alert?.message, "2 orders cancelled and the customers told. 2 orders still open (out for delivery, paid or kept): finish them on the seller's Orders tab.");
  assert.equal(alert?.link, `/admin/vendors/${shop.id}?tab=orders`);
});

test('"keep" leaves the orders for GreenFarm staff, who are told how many are open', async () => {
  const shop = await seller('River Farm');
  const kept = await order(shop);
  const answer = (await suspend(shop.id, { reason: 'Checking documents.', openOrders: 'keep' }).expect(200)).body;
  assert.deepEqual(answer.openOrders, { cancelled: 0, open: 1 });
  assert.equal((await Order.findById(kept.id).lean())?.status, 'Order Placed');
  const alert = await Notification.findOne({ recipientAccount: 'admin', title: 'River Farm suspended' }).lean();
  assert.equal(alert?.message, "1 order still open (out for delivery, paid or kept): finish them on the seller's Orders tab.");
  // Staff can still finish it from the Orders page.
  await admin.patch(`/api/admin/orders/${kept.id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
});

test('a seller with no open orders is suspended without a choice, and no notice is sent', async () => {
  const shop = await seller('Quiet Farm');
  const answer = (await suspend(shop.id, { reason: 'Checking documents.' }).expect(200)).body;
  assert.deepEqual(answer.openOrders, { cancelled: 0, open: 0 });
  assert.equal(await Notification.countDocuments({ recipientAccount: 'admin', title: 'Quiet Farm suspended' }), 0);
  // Reinstating needs no reason and asks nothing about orders.
  const back = (await admin.patch(`/api/admin/vendors/${shop.id}/status`).set(header).send({ status: 'approved' }).expect(200)).body;
  assert.equal(back.vendor.status, 'approved');
  assert.equal(back.openOrders, undefined);
});
