/**
 * System audit, step 4 (riders and delivery): each test is a fault that was found and fixed. Through HTTP against a
 * temporary in-memory replica set (real MongoDB transactions).
 *
 * Covers: guessing the delivery code (one counter per delivery however its ID is written, and one per trip); finishing
 * a trip without the code (every part the rider is out with, one payment); the rider's position (gone once a delivery
 * fails, moves to another rider or ends); what the customer's timeline says about a failed attempt; two staff deciding
 * one rider application at the same moment; and a rider taking another rider's phone number.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import Notification from '../models/Notification.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import { browser } from './agent.js';
import { application, becomePartner, header, paidCash, paidMomo, saveSettingsPage } from './partners.js';

const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin, verifySignUps: false, marketplaceCheckout: true });
const admin = browser(app), customer = browser(app), kwame = browser(app), esi = browser(app);
type Agent = typeof admin;
const listing = { description: 'Fresh from the farm', image: 'https://example.com/item.png', unit: '1kg', category: 'fruits-vegetables' };
const place = { phone: '0201234567', address: '12 Market Road', city: 'Accra', region: 'Greater Accra', digitalAddress: 'GA-123-4567' };
let database: MongoMemoryReplSet;
let kwameId: string, esiId: string, home: string, yam: string, tomato: string;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_audit_4'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  yam = (await admin.post('/api/products').set(header).send({ ...listing, name: 'Yam', price: 100, stock: 500, isOrganic: false }).expect(201)).body.product._id;
  const accra = await Vendor.create({ name: 'Accra Fresh', slug: 'accra-fresh', status: 'approved', administration: place });
  tomato = String((await Product.create({ ...listing, vendorId: accra._id, name: 'Tomato', price: 10, stock: 500, publicationStatus: 'published', moderationStatus: 'approved' }))._id);
  await customer.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.com', password: 'Test-password-123' }).expect(201);
  home = (await customer.post('/api/addresses').set(header).send({ label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' }).expect(201)).body.addresses[0]._id;
  kwameId = await becomePartner(admin, kwame, 'kwame@example.com', 'Kwame Rider');
  esiId = await becomePartner(admin, esi, 'esi@example.com', 'Esi Rider');
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

/** Ama buys these products in one checkout, every seller confirms, and Kwame has every part, `until` this step. */
async function onTheRoad(products: string[], until: 'On The Way' | 'first part collected' = 'On The Way') {
  for (const productId of products) await customer.post('/api/cart').set(header).send({ productId, quantity: 1 }).expect(200);
  const { quote } = (await customer.get(`/api/checkout/quote?addressId=${home}`).expect(200)).body;
  const placed = await customer.post('/api/checkout/orders').set(header).set('Idempotency-Key', `audit-${randomBytes(8).toString('hex')}`).send({ addressId: home, expectedTotal: quote.total });
  assert.equal(placed.status, 201, JSON.stringify(placed.body));
  const orders = await Order.find({ parentOrderId: placed.body.checkout._id }).select('+deliveryOtp').sort({ _id: 1 });
  assert.equal(orders.length, products.length);
  await Order.updateMany({ parentOrderId: placed.body.checkout._id }, { status: 'Confirmed' });
  await admin.patch(`/api/admin/orders/${orders[0]!._id}/partner`).set(header).send({ partnerId: kwameId }).expect(200);
  const deliveries = await Promise.all(orders.map(async (order) => String((await DeliveryAssignment.findOne({ order: order._id, active: true }).lean())!._id)));
  await step(kwame, deliveries[0]!, 'Accepted');
  for (const delivery of until === 'On The Way' ? deliveries : deliveries.slice(0, 1)) await step(kwame, delivery, 'Picked Up');
  if (until === 'On The Way') await step(kwame, deliveries[0]!, 'On The Way');
  const code = orders[0]!.deliveryOtp;
  return { orders: orders.map((order) => String(order._id)), totals: orders.map((order) => order.total), deliveries, code, wrong: code === '111111' ? '222222' : '111111' };
}
async function step(rider: Agent, delivery: string, status: string) {
  const answer = await rider.patch(`/api/delivery/deliveries/${delivery}/status`).set(header).send({ status });
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
}
const tryCode = (delivery: string, otp: string) => kwame.post(`/api/delivery/deliveries/${delivery}/code`).set(header).send({ itemsChecked: true, otp });
const seen = async (order: string) => (await customer.get(`/api/orders/${order}`).expect(200)).body.order;

test("writing the delivery's ID in capitals doesn't give a rider more guesses at the code", async () => {
  const { deliveries: [delivery], wrong } = await onTheRoad([yam]);
  const capitals = delivery!.toUpperCase();
  assert.notEqual(capitals, delivery, 'the ID has a letter to write differently');
  for (let guess = 0; guess < 5; guess++) assert.equal((await tryCode(delivery!, wrong)).status, 400);
  assert.equal((await tryCode(delivery!, wrong)).status, 429);
  assert.equal((await tryCode(capitals, wrong)).status, 429, 'the same delivery stays locked');
});

test('a trip has one code, so five wrong guesses lock every part of it', async () => {
  const { deliveries, wrong, code } = await onTheRoad([yam, tomato]);
  for (let guess = 0; guess < 5; guess++) assert.equal((await tryCode(deliveries[0]!, wrong)).status, 400);
  assert.equal((await tryCode(deliveries[1]!, code)).status, 429, "the other part doesn't open five more guesses");
});

test('the office finishes a whole trip at once when the customer has no code: one payment for every part', async () => {
  await saveSettingsPage(admin, 'delivery/payment-settings', { cashLimit: 5000, momoNetwork: 'mtn', momoNumber: '0244000111', momoName: 'GreenFarm Ltd' }).expect(200);
  const { orders, totals } = await onTheRoad([yam, tomato]);
  const shown = (await admin.get(`/api/admin/orders/${orders[0]}`).expect(200)).body.order;
  assert.equal(shown.tripSummary?.due, totals[0]! + totals[1]!, 'the office sees what the customer owes for the whole trip');
  const before = await Notification.countDocuments({ title: 'Payment recorded', recipientAccount: 'customer' });
  const done = await admin.post(`/api/admin/orders/${orders[0]}/complete`).set(header).send({ ...paidMomo('MOMO-778899'), reason: 'Phone is dead' });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  const parts = await Order.find({ _id: { $in: orders } }).sort({ _id: 1 }).lean();
  assert.deepEqual(parts.map((part) => [part.status, part.isPaid, part.payment?.reference, part.payment?.amount]),
    [['Delivered', true, 'MOMO-778899', totals[0]], ['Delivered', true, 'MOMO-778899-2', totals[1]]]);
  assert.equal(await DeliveryAssignment.countDocuments({ order: { $in: orders }, active: true }), 0, 'nothing stays with the rider');
  assert.equal(await Notification.countDocuments({ title: 'Payment recorded', recipientAccount: 'customer' }), before + 1, 'the customer hears once');
  // Sent again: nothing changes.
  await admin.post(`/api/admin/orders/${orders[0]}/complete`).set(header).send({ ...paidMomo('MOMO-778899'), reason: 'Phone is dead' }).expect(200);
});

test("the office can't finish a trip while a part is still at the seller", async () => {
  const { orders } = await onTheRoad([yam, tomato], 'first part collected');
  const refused = await admin.post(`/api/admin/orders/${orders[0]}/complete`).set(header).send({ ...paidCash, reason: 'Phone is dead' });
  assert.equal(refused.status, 409);
  assert.match(refused.body.message, /isn't out with the rider yet/);
  assert.equal(await Order.countDocuments({ _id: { $in: orders }, isPaid: true }), 0, 'nothing was saved');
});

test("the customer never sees an earlier rider's position", async () => {
  const { orders, deliveries: [delivery] } = await onTheRoad([yam]);
  const order = orders[0]!;
  const share = (rider: Agent, id: string, lat: number) => rider.patch(`/api/delivery/deliveries/${id}/location`).set(header).send({ lat, lng: -0.18 }).expect(200);
  await share(kwame, delivery!, 5.6);
  assert.equal((await seen(order!)).liveLocation.lat, 5.6);
  await kwame.post(`/api/delivery/deliveries/${delivery}/fail`).set(header).send({ reason: 'Customer unreachable' }).expect(200);
  assert.equal((await seen(order!)).liveLocation, undefined, 'the attempt is over');
  await admin.patch(`/api/admin/orders/${order}/partner`).set(header).send({ partnerId: kwameId }).expect(200);
  const second = String((await DeliveryAssignment.findOne({ order, active: true }).lean())!._id);
  await step(kwame, second, 'Accepted');
  await step(kwame, second, 'Picked Up');
  await share(kwame, second, 5.7);
  await admin.patch(`/api/admin/orders/${order}/partner`).set(header).send({ partnerId: esiId }).expect(200);
  const third = String((await DeliveryAssignment.findOne({ order, active: true }).lean())!._id);
  await step(esi, third, 'Accepted');
  await step(esi, third, 'Picked Up');
  assert.equal((await seen(order!)).liveLocation, undefined, "Esi hasn't shared anything yet");
  await share(esi, third, 5.8);
  await step(esi, third, 'On The Way');
  const { deliveryOtp } = await seen(order!);
  await esi.post(`/api/delivery/deliveries/${third}/deliver`).set(header).send({ ...paidCash, otp: deliveryOtp }).expect(200);
  assert.equal((await seen(order!)).liveLocation, undefined, 'and nothing once it is delivered');
});

test("what a rider types about a failed delivery is for the office, not on the customer's order", async () => {
  const { orders: [order], deliveries: [delivery] } = await onTheRoad([yam]);
  await kwame.post(`/api/delivery/deliveries/${delivery}/fail`).set(header).send({ reason: 'Customer refused delivery', note: 'She was shouting at me' }).expect(200);
  assert.doesNotMatch(JSON.stringify(await seen(order!)), /shouting/);
  assert.match(JSON.stringify((await admin.get(`/api/admin/orders/${order}`).expect(200)).body.order.assignments), /shouting/);
});

test('two staff deciding one application at the same moment: only one decision counts', async () => {
  for (let round = 0; round < 5; round++) {
    const { application: made } = (await browser(app).post('/api/delivery/application').set(header).send(application(`race${round}@example.com`, 'Race Rider')).expect(201)).body;
    const decide = (status: string) => admin.patch(`/api/admin/delivery/applications/${made._id}/status`).set(header).send({ status, reason: 'ID not clear' });
    const answers = await Promise.all([decide('Approved'), decide('Rejected')]);
    const partner = (await DeliveryPartner.findById(made._id).lean())!;
    assert.deepEqual(answers.map((answer) => answer.status).sort(), [200, 409], JSON.stringify(answers.map((answer) => answer.body.message)));
    assert.equal(partner.statusHistory.length, 2);
  }
});

test("a rider can't take another rider's phone number", async () => {
  const { phone } = (await DeliveryPartner.findById(esiId).lean())!;
  await kwame.patch('/api/delivery/profile').set(header).send({ phone }).expect(409);
  await esi.patch('/api/delivery/profile').set(header).send({ phone }).expect(200);
});
