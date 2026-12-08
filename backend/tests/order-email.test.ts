import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Order from '../models/Order.js';
import type { OutgoingEmail } from '../services/smtp.js';
import { browser } from './agent.js';
import { header } from './partners.js';

// A test transport: emails are kept in memory. `failNext` makes the next send fail, like an SMTP outage.
const outbox: OutgoingEmail[] = [];
let failNext = false;
const email = { from: 'GreenFarm <orders@greenfarm.test>', transport: { name: 'memory', send: async (message: OutgoingEmail) => {
  if (failNext) { failNext = false; throw new Error('SMTP is down'); }
  outbox.push(message);
} } };
const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const base = { jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax' as const, admin: adminLogin,
  origins: ['https://shop.greenfarm.test'], verifySignUps: false };
const app = createApp({ ...base, email });
const admin = browser(app);
const ama = browser(app);
const product = { description: 'Fresh from the farm', image: 'https://example.com/item.png', unit: '1kg', category: 'fruits-vegetables', isOrganic: false };
const address = { label: 'Home', fullName: 'Ama <b>Owusu</b>', phone: '0241234567', addressLine1: '4 Oxford Street', landmark: 'Near the blue gate', city: 'Osu', region: 'Greater Accra' };
let database: MongoMemoryReplSet;
let mango: string;
let pepper: string;
let scarce: string;
let amaAddress: string;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_order_email_test'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  mango = (await admin.post('/api/products').set(header).send({ ...product, name: 'Mango & Co', price: 20, stock: 100 }).expect(201)).body.product._id;
  pepper = (await admin.post('/api/products').set(header).send({ ...product, name: 'Pepper', unit: '500g', price: 7.5, stock: 100 }).expect(201)).body.product._id;
  scarce = (await admin.post('/api/products').set(header).send({ ...product, name: 'Truffle', price: 90, stock: 1 }).expect(201)).body.product._id;
  await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.com', password: 'Test-password-123' }).expect(201);
  amaAddress = (await ama.post('/api/addresses').set(header).send(address).expect(201)).body.addresses[0]._id;
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });
beforeEach(async () => {
  outbox.length = 0; failNext = false;
  // Keeps the customer under the limit of orders waiting for confirmation.
  await Order.updateMany({ status: 'Order Placed' }, { $set: { status: 'Confirmed' } });
});

const place = (items: object[], key?: string) => {
  const call = ama.post('/api/orders').set(header);
  if (key) call.set('Idempotency-Key', key);
  return call.send({ addressId: amaAddress, paymentMethod: 'cash', items });
};
/** Waits for the background email (sent after the response). */
async function emails(count = 1, timeoutMs = 5000) {
  const until = Date.now() + timeoutMs;
  while (outbox.length < count && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 20));
  return outbox;
}
const quiet = () => new Promise((resolve) => setTimeout(resolve, 400));

test('placing an order emails the customer a receipt with the items, totals, payment and address', async () => {
  const { order } = (await place([{ productId: mango, quantity: 2 }, { productId: pepper, quantity: 3 }]).expect(201)).body;
  const [message] = await emails();
  assert.equal(outbox.length, 1);
  assert.equal(message!.to, 'ama@example.com');
  assert.equal(message!.from, email.from);
  assert.equal(message!.subject, `We received your GreenFarm order #${order.number}`);
  assert.match(message!.text, /^Hi Ama,/);
  assert.match(message!.text, /confirm it within 24 hours/);
  assert.match(message!.text, /2 x Mango & Co \(1kg\): GH₵40\.00/);
  assert.match(message!.text, /3 x Pepper \(500g\): GH₵22\.50/);
  assert.match(message!.text, /Subtotal: GH₵62\.50/);
  assert.match(message!.text, /Delivery: GH₵23\.00/);
  assert.match(message!.text, new RegExp(`Total: GH₵${order.total.toFixed(2)}`));
  assert.match(message!.text, /cash on delivery/);
  assert.match(message!.text, /4 Oxford Street\nNear the blue gate\nOsu\nGreater Accra/);
  assert.ok(message!.text.includes(`https://shop.greenfarm.test/my-orders/${order._id}`), 'links to the order on the configured storefront');
  assert.match(message!.html, /Track your order<\/a>/);
  // Text from products and addresses is escaped in the HTML version.
  assert.match(message!.html, /Mango &amp; Co/);
  assert.match(message!.html, /Ama &lt;b&gt;Owusu&lt;\/b&gt;/);
  assert.doesNotMatch(message!.html, /<b>Owusu/);
  assert.doesNotMatch(message!.text + message!.html, /—/);
});

test('free delivery shows as Free', async () => {
  await place([{ productId: mango, quantity: 13 }]).expect(201);
  const [message] = await emails();
  assert.match(message!.text, /Delivery: Free/);
});

test('the same checkout sent twice places one order and sends one email', async () => {
  const key = `checkout-${randomBytes(8).toString('hex')}`;
  const first = await place([{ productId: pepper, quantity: 1 }], key).expect(201);
  const again = await place([{ productId: pepper, quantity: 1 }], key);
  assert.equal(again.body.order._id, first.body.order._id);
  await emails();
  await quiet();
  assert.equal(outbox.length, 1);
});

test('a failed checkout sends no email', async () => {
  await place([{ productId: scarce, quantity: 2 }]).expect(409);
  await quiet();
  assert.equal(outbox.length, 0);
});

test('a mail server failure never fails the order', async () => {
  failNext = true;
  const { order } = (await place([{ productId: pepper, quantity: 1 }]).expect(201)).body;
  await quiet();
  assert.equal(outbox.length, 0);
  assert.ok(await Order.exists({ _id: order._id }), 'the order is saved');
});

test('without email set up, orders work as before and nothing is sent', async () => {
  const quietApp = createApp({ ...base, email: null });
  const shopper = browser(quietApp);
  await shopper.post('/api/auth/register').set(header).send({ fullName: 'Kofi Mensah', email: 'kofi@example.com', password: 'Test-password-123' }).expect(201);
  const addressId = (await shopper.post('/api/addresses').set(header).send(address).expect(201)).body.addresses[0]._id;
  await shopper.post('/api/orders').set(header).send({ addressId, paymentMethod: 'cash', items: [{ productId: pepper, quantity: 1 }] }).expect(201);
  await quiet();
  assert.equal(outbox.length, 0);
});
