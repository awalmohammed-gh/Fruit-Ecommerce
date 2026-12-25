/**
 * What the system audit left for the owner to decide (approved 2026-12-25): each test is a fault that was fixed.
 * Through HTTP against a temporary in-memory replica set (real MongoDB transactions).
 *
 * Covers: a suspended rider's orders go back to the office; the delivery code changes once a rider who was out with the
 * order no longer has it; and shared links (WhatsApp, Facebook) that show the product's name and picture.
 * Cancelling a team invitation is in audit-step-5.test.ts, beside the other invitation rules.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import Notification from '../models/Notification.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import { browser } from './agent.js';
import { becomePartner, header, paidCash, partnerPassword } from './partners.js';

const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' }, siteUrl = 'https://shop.greenfarm.test';
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin, verifySignUps: false, marketplaceCheckout: true, siteUrl });
const admin = browser(app), customer = browser(app), kwame = browser(app), esi = browser(app);
type Agent = typeof admin;
const picture = 'https://res.cloudinary.com/greenfarm/image/upload/v1/products/yam.png';
const listing = { description: 'Fresh from the farm', image: picture, unit: '1kg', category: 'fruits-vegetables' };
const place = { phone: '0201234567', address: '12 Market Road', city: 'Accra', region: 'Greater Accra', digitalAddress: 'GA-123-4567' };
let database: MongoMemoryReplSet;
let kwameId: string, esiId: string, home: string, yam: string, tomato: string;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_audit_leftovers'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  yam = (await admin.post('/api/products').set(header).send({ ...listing, name: 'Yam "Pona" <big>', price: 100, stock: 500, isOrganic: false }).expect(201)).body.product._id;
  const accra = await Vendor.create({ name: 'Accra Fresh', slug: 'accra-fresh', status: 'approved', administration: place });
  tomato = String((await Product.create({ ...listing, vendorId: accra._id, name: 'Tomato', price: 10, stock: 500, publicationStatus: 'published', moderationStatus: 'approved' }))._id);
  await customer.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.com', password: 'Test-password-123' }).expect(201);
  home = (await customer.post('/api/addresses').set(header).send({ label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' }).expect(201)).body.addresses[0]._id;
  kwameId = await becomePartner(admin, kwame, 'kwame@example.com', 'Kwame Rider');
  esiId = await becomePartner(admin, esi, 'esi@example.com', 'Esi Rider');
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

const STEPS = ['Accepted', 'Picked Up', 'On The Way'] as const;
/** Ama buys these products in one checkout, every seller confirms, and Kwame takes every part up to `until`. */
async function withKwame(products: string[], until: 'Assigned' | (typeof STEPS)[number]) {
  for (const productId of products) await customer.post('/api/cart').set(header).send({ productId, quantity: 1 }).expect(200);
  const { quote } = (await customer.get(`/api/checkout/quote?addressId=${home}`).expect(200)).body;
  const placed = (await customer.post('/api/checkout/orders').set(header).set('Idempotency-Key', `left-${randomBytes(8).toString('hex')}`).send({ addressId: home, expectedTotal: quote.total }).expect(201)).body;
  const orders = (await Order.find({ parentOrderId: placed.checkout._id }).sort({ _id: 1 }).lean()).map((order) => String(order._id));
  await Order.updateMany({ _id: { $in: orders } }, { status: 'Confirmed' });
  await give(orders[0]!, kwameId);
  await move(kwame, orders, until);
  return orders;
}
const give = (order: string, partnerId: string) => admin.patch(`/api/admin/orders/${order}/partner`).set(header).send({ partnerId }).expect(200);
const openDelivery = async (order: string) => String((await DeliveryAssignment.findOne({ order, active: true }).lean())!._id);
async function move(rider: Agent, orders: string[], until: string) {
  for (const step of STEPS.slice(0, STEPS.indexOf(until as never) + 1))
    for (const order of step === 'Picked Up' ? orders : orders.slice(0, 1))
      await rider.patch(`/api/delivery/deliveries/${await openDelivery(order)}/status`).set(header).send({ status: step }).expect(200);
}
const codeOf = async (order: string) => (await Order.findById(order).select('+deliveryOtp').lean())!.deliveryOtp;
/** The code the customer reads on their order page; nothing while no rider has the order. */
const shownCode = async (order: string) => (await customer.get(`/api/orders/${order}`).expect(200)).body.order.deliveryOtp as string | undefined;
const review = async (status: string) => (await admin.patch(`/api/admin/delivery/applications/${kwameId}/status`).set(header).send({ status, reason: status === 'Suspended' ? 'Private reason' : '' }).expect(200)).body;
async function backToWork() {
  await review('Approved');
  await kwame.post('/api/delivery/login').set(header).send({ email: 'kwame@example.com', password: partnerPassword }).expect(200);
}

test('a suspended rider keeps no order: what they had not collected waits for a rider, what they carried is an issue to solve', async () => {
  const [waiting] = await withKwame([yam], 'Accepted');
  const [carried] = await withKwame([yam], 'On The Way');
  const [codeWaiting, codeCarried] = [await codeOf(waiting!), await codeOf(carried!)];

  const answer = await review('Suspended');
  assert.deepEqual(answer.returned, { waiting: 1, carried: 1 });
  assert.equal(answer.openDeliveries, 0);
  assert.equal(await DeliveryAssignment.countDocuments({ deliveryPartner: kwameId, active: true }), 0);

  const states = await Promise.all([waiting, carried].map(async (id) => { const order = (await Order.findById(id).lean())!; return [order.status, order.deliveryStatus, order.deliveryPartner, order.assignment]; }));
  assert.deepEqual(states, [['Packed', null, null, null], ['Packed', 'Failed Delivery', null, null]]);
  const { counts } = (await admin.get('/api/admin/delivery/orders').expect(200)).body;
  assert.deepEqual([counts.waiting, counts.issues], [2, 1], 'both need a rider, one of them is an issue');
  const { orders: [issue] } = (await admin.get('/api/admin/delivery/orders?issues=true').expect(200)).body;
  assert.match(issue.lastAttempt.reason, /suspended.*Get the goods back/i, 'the office reads what to do first');

  assert.equal(await codeOf(waiting!), codeWaiting, 'this rider was never out with it');
  assert.notEqual(await codeOf(carried!), codeCarried, 'the code the rider may have heard no longer works');
  for (const id of [waiting, carried]) assert.doesNotMatch(JSON.stringify((await customer.get(`/api/orders/${id}`).expect(200)).body), /suspend|Private reason/i, 'the customer is not told why');

  // Both can go to another rider straight away.
  for (const id of [waiting!, carried!]) await give(id, esiId);
  await backToWork();
  assert.equal((await kwame.get('/api/delivery/deliveries').expect(200)).body.deliveries.length, 0, 'coming back brings no old order with it');
  // Finished work stays as it was.
  assert.deepEqual((await review('Suspended')).returned, { waiting: 0, carried: 0 });
  await backToWork();
});

test("a suspended rider's trip comes back whole, with one new code, and the customer hears once", async () => {
  const orders = await withKwame([yam, tomato], 'Accepted');
  await kwame.patch(`/api/delivery/deliveries/${await openDelivery(orders[0]!)}/status`).set(header).send({ status: 'Picked Up' }).expect(200);
  const before = await codeOf(orders[0]!), told = () => Notification.countDocuments({ title: 'Delivery needs attention', recipientAccount: 'customer' });
  const heard = await told();
  assert.deepEqual((await review('Suspended')).returned, { waiting: 0, carried: 2 }, 'one part was collected, so the whole trip has to be sorted out');
  const codes = await Promise.all(orders.map(codeOf));
  assert.equal(new Set(codes).size, 1, 'the parts still share one code');
  assert.notEqual(codes[0], before);
  assert.equal(await told(), heard + 1);
  await backToWork();
});

test('after a failed attempt the customer gets a new code, and only the new one finishes the delivery', async () => {
  const orders = await withKwame([yam, tomato], 'On The Way');
  const old = await codeOf(orders[0]!);
  await kwame.post(`/api/delivery/deliveries/${await openDelivery(orders[0]!)}/fail`).set(header).send({ reason: 'Customer unreachable' }).expect(200);
  const codes = await Promise.all(orders.map(codeOf));
  assert.equal(new Set(codes).size, 1, 'a trip still has one code');
  assert.notEqual(codes[0], old);
  const notice = await Notification.findOne({ title: 'Delivery needs attention', recipientAccount: 'customer' }).sort({ _id: -1 }).lean();
  assert.match(notice!.message, /old delivery code no longer works/, 'the customer knows');
  assert.equal(await shownCode(orders[0]!), undefined);

  await give(orders[0]!, esiId);
  await move(esi, orders, 'On The Way');
  assert.equal(await shownCode(orders[0]!), codes[0], 'the page shows the new one');
  const finish = async (otp: string) => (await esi.post(`/api/delivery/deliveries/${await openDelivery(orders[0]!)}/deliver`).set(header).send({ ...paidCash, otp })).status;
  assert.equal(await finish(old), 400);
  assert.equal(await finish(codes[0]!), 200);
});

test('an order taken from a rider who was out with it gets a new code; before that it keeps its code', async () => {
  const [early] = await withKwame([yam], 'Accepted'), [late] = await withKwame([yam], 'On The Way');
  const [codeEarly, codeLate] = [await codeOf(early!), await codeOf(late!)];
  for (const id of [early!, late!]) await give(id, esiId);
  assert.equal(await codeOf(early!), codeEarly);
  assert.notEqual(await codeOf(late!), codeLate);
});

test("a shared link shows the page's own name and picture to WhatsApp and Facebook", async () => {
  const { slug } = (await Product.findById(yam).lean())!;
  const page = await request(app).get(`/products/${slug}?fbclid=abc`).set('User-Agent', 'WhatsApp/2.24.1 A').expect(200).expect('Content-Type', /html/);
  assert.match(page.text, /<title>Yam &quot;Pona&quot; &lt;big&gt; \| GreenFarm<\/title>/, 'the name is shown as text, never as page code');
  assert.match(page.text, /property="og:image" content="https:\/\/res\.cloudinary\.com\/greenfarm\/image\/upload\/b_white,c_limit,f_jpg,h_1200,q_auto,w_1200\/v1\/products\/yam\.png"/, 'a light JPEG: WhatsApp skips heavy pictures');
  assert.match(page.text, new RegExp(`property="og:url" content="${siteUrl}/products/${slug}"`));
  assert.match(page.text, new RegExp(`<a href="${siteUrl}/products/${slug}">`), 'a person who lands here can still go on');
  assert.equal(page.headers['cache-control'], 'no-store', 'never kept and shown to a shopper instead of the shop');
  assert.doesNotMatch(page.headers['set-cookie']?.toString() ?? '', /./);

  for (const [path, words] of [['/', /GreenFarm/], ['/vendors/accra-fresh', /Accra Fresh \| GreenFarm/], ['/deals', /Deals/]] as const)
    assert.match((await request(app).get(path).expect(200)).text, words, path);
  await request(app).get('/products/nothing-here').expect(404).expect('Content-Type', /html/);
  await request(app).get('/admin/orders').expect(404).expect('Content-Type', /json/);
});
