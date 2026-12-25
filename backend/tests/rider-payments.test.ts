/**
 * Payment at the door and the cash riders carry (services/riderPayments.ts, controllers/riderPaymentController.ts).
 * Covers: a delivery needs checked items, a payment and the code together; mobile money only to GreenFarm's saved number,
 * with a transaction ID that pays for one order; what a rider holds; counting it once, with a reason for a difference;
 * who may do what; the office's mobile money checks; completing without the code; orders from before payments were recorded.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import Order from '../models/Order.js';
import PlatformOperation from '../models/PlatformOperation.js';
import RiderHandIn from '../models/RiderHandIn.js';
import { browser } from './agent.js';
import { becomePartner, header, paidCash, paidMomo, saveSettingsPage } from './partners.js';

const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin });
const admin = browser(app);
const ama = browser(app);
const yaw = browser(app);
const efua = browser(app);
const password = 'Test-password-123';
type Agent = typeof admin;
let database: MongoMemoryReplSet;
let product: string, addressId: string, yawId: string, efuaId: string;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_rider_payments_test'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  product = (await admin.post('/api/products').set(header).send({ description: 'Fresh', image: 'https://example.com/item.png', unit: '1kg',
    category: 'fruits-vegetables', isOrganic: false, name: 'Mango', price: 20, stock: 500 }).expect(201)).body.product._id;
  await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.com', phone: '0241234567', password }).expect(201);
  addressId = (await ama.post('/api/addresses').set(header).send({ label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' }).expect(201)).body.addresses[0]._id;
  yawId = await becomePartner(admin, yaw, 'yaw@example.com', 'Yaw Rider');
  efuaId = await becomePartner(admin, efua, 'efua@example.com', 'Efua Rider');
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

/** A placed order on its way with a rider: its ID, number, total, the delivery and the customer's code. */
async function onTheWay(rider: Agent, riderId: string, steps = ['Accepted', 'Picked Up', 'On The Way']) {
  const { order } = (await ama.post('/api/orders').set(header).send({ addressId, paymentMethod: 'cash', items: [{ productId: product, quantity: 1 }] }).expect(201)).body;
  await admin.patch(`/api/admin/orders/${order._id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
  const assigned = (await admin.patch(`/api/admin/orders/${order._id}/partner`).set(header).send({ partnerId: riderId }).expect(200)).body.order;
  for (const status of steps) await rider.patch(`/api/delivery/deliveries/${assigned.assignment}/status`).set(header).send({ status }).expect(200);
  const otp = (await ama.get(`/api/orders/${order._id}`).expect(200)).body.order.deliveryOtp as string;
  return { id: order._id as string, number: order.number as string, total: order.total as number, delivery: assigned.assignment as string, otp };
}
const deliver = (rider: Agent, delivery: string, body: object) => rider.post(`/api/delivery/deliveries/${delivery}/deliver`).set(header).send(body);
/** The customer's newest notice about a payment. */
const lastPaymentNotice = async () => (await ama.get('/api/notifications').expect(200)).body.notifications.find((row: { type: string }) => row.type === 'payment') as { title: string; message: string; link: string };
const held = async (rider: Agent) => (await rider.get('/api/delivery/summary').expect(200)).body.summary.cash.held as number;
const momo = { cashLimit: 1000, momoNetwork: 'mtn', momoNumber: '0244000111', momoName: 'GreenFarm Ltd' };
const saveSettings = (body: object, agent: Agent = admin) => saveSettingsPage(agent, 'delivery/payment-settings', body);
async function operator(email: string, permissions: string[]) {
  const agent = browser(app);
  const temporaryPassword = 'Temporary-pass-123';
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Office Staff', email, temporaryPassword, permissions }).expect(201);
  await agent.post('/api/auth/admin/login').set(header).send({ email, password: temporaryPassword }).expect(200);
  await agent.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: 'Permanent-pass-456', confirmPassword: 'Permanent-pass-456' }).expect(200);
  return agent;
}

test('a delivery is completed only with the items checked, a payment and the code, all together', async () => {
  const order = await onTheWay(yaw, yawId);
  const refused = async (body: object, message: RegExp) => assert.match((await deliver(yaw, order.delivery, body).expect(400)).body.message, message);
  await refused({ otp: order.otp }, /Refresh this page/); // a page opened before this release
  await refused({ ...paidCash, otp: order.otp, itemsChecked: false }, /check the items/);
  await refused({ otp: order.otp, itemsChecked: true, payment: { method: 'card' } }, /cash or mobile money/);
  await refused({ otp: order.otp, itemsChecked: true, payment: 'cash' }, /./);
  await refused({ ...paidCash, otp: order.otp === '000000' ? '111111' : '000000' }, /code doesn't match/);
  const before = (await Order.findById(order.id))!;
  assert.deepEqual([before.status, before.isPaid, before.payment], ['Out for Delivery', false, undefined], 'nothing was written by a refused try');

  await Order.collection.updateOne({ _id: before._id }, { $set: { riderShare: 7.25 } });
  const { delivery } = (await deliver(yaw, order.delivery, { ...paidCash, otp: order.otp }).expect(200)).body;
  assert.deepEqual([delivery.status, delivery.order.isPaid, delivery.order.payment], ['Delivered', true, { method: 'cash', reference: '' }]);
  const saved = (await Order.findById(order.id))!;
  assert.deepEqual([saved.payment!.method, saved.payment!.amount, String(saved.payment!.partner), saved.payment!.itemsChecked, saved.payment!.handIn], ['cash', order.total, yawId, true, null]);
  assert.equal(await held(yaw), order.total);
  assert.deepEqual((await yaw.get("/api/delivery/summary").expect(200)).body.summary.earnings, { total: 7.25, orders: [{ number: order.number, amount: 7.25 }] });
  assert.deepEqual((await efua.get("/api/delivery/summary").expect(200)).body.summary.earnings, { total: 0, orders: [] });
  // A second tap changes nothing.
  await deliver(yaw, order.delivery, { ...paidCash, otp: order.otp }).expect(200);
  assert.equal(await held(yaw), order.total);
  const seen = (await ama.get(`/api/orders/${order.id}`).expect(200)).body.order;
  assert.deepEqual(Object.keys(seen.payment).sort(), ['amount', 'at', 'method', 'state'], 'the customer never sees who holds the cash');
  assert.deepEqual([seen.payment.state, seen.receipt], ['received', { number: `R-${order.number}`, paidBy: 'Cash' }], 'cash has a receipt at once');
  const notice = await lastPaymentNotice();
  assert.deepEqual([notice.title, notice.link], ['Payment received', `/my-orders/${order.id}/receipt`]);
});

test('mobile money goes only to the saved GreenFarm number, and one transaction ID pays for one order', async () => {
  const first = await onTheWay(yaw, yawId);
  assert.equal((await request(app).get('/api/orders/pricing').expect(200)).body.payments.mobileMoney, false);
  assert.match((await deliver(yaw, first.delivery, { ...paidMomo('12345678901'), otp: first.otp }).expect(400)).body.message, /only cash/);
  await saveSettings({ ...momo, momoNetwork: 'other' }).expect(400);
  await saveSettings({ ...momo, momoName: '' }).expect(400);
  await saveSettings({ ...momo, cashLimit: -1 }).expect(400);
  const saved = (await saveSettings(momo).expect(200)).body.settings;
  assert.deepEqual([saved.momoNumber, saved.cashLimit, saved.history.length, saved.updatedBy], ['0244000111', 1000, 1, adminLogin.email]);
  assert.equal((await saveSettings(momo).expect(200)).body.message, 'Nothing changed');
  assert.equal((await request(app).get('/api/orders/pricing').expect(200)).body.payments.mobileMoney, true);

  const payTo = { network: 'MTN MoMo', number: '0244000111', name: 'GreenFarm Ltd' };
  assert.deepEqual((await ama.get(`/api/orders/${first.id}`).expect(200)).body.order.payTo, payTo, 'the customer sees where to pay');
  assert.deepEqual((await yaw.get(`/api/delivery/deliveries/${first.delivery}`).expect(200)).body.delivery.order.mobileMoney, payTo);

  for (const reference of ['', '123', 'ABCDEFGH', '<script>1', 'x'.repeat(41) + '1'])
    assert.match((await deliver(yaw, first.delivery, { ...paidMomo(reference), otp: first.otp }).expect(400)).body.message, /transaction ID|at most/);
  const before = await held(yaw);
  await deliver(yaw, first.delivery, { ...paidMomo(' 123 456 78901 '), otp: first.otp }).expect(200);
  assert.equal((await Order.findById(first.id))!.payment!.reference, '12345678901', 'spaces are removed');
  assert.equal(await held(yaw), before, 'mobile money is never cash the rider holds');
  const order = (await ama.get(`/api/orders/${first.id}`).expect(200)).body.order;
  assert.deepEqual([order.payTo, order.payment.reference], [undefined, '12345678901'], 'no longer asked to pay');

  const second = await onTheWay(efua, efuaId);
  assert.match((await deliver(efua, second.delivery, { ...paidMomo('12345678901'), otp: second.otp }).expect(409)).body.message, /already used/);
  assert.equal((await Order.findById(second.id))!.status, 'Out for Delivery');
  await deliver(efua, second.delivery, { ...paidMomo('CI2512.0930.A77'), otp: second.otp }).expect(200);
  // Two orders at the same moment: the unique index lets one of them have the ID.
  const [third, fourth] = [await onTheWay(yaw, yawId), await onTheWay(efua, efuaId)];
  const both = await Promise.all([deliver(yaw, third.delivery, { ...paidMomo('55555555'), otp: third.otp }), deliver(efua, fourth.delivery, { ...paidMomo('55555555'), otp: fourth.otp })]);
  assert.deepEqual(both.map((result) => result.status).sort(), [200, 409]);
});

test('the customer has no receipt for mobile money until it is confirmed, and is told when that changes', async () => {
  await saveSettings(momo).expect(200);
  const order = await onTheWay(yaw, yawId);
  await deliver(yaw, order.delivery, { ...paidMomo('700000001'), otp: order.otp }).expect(200);
  const mine = async () => (await ama.get(`/api/orders/${order.id}`).expect(200)).body.order;
  const check = (body: object) => admin.patch(`/api/admin/delivery/mobile-money/${order.id}`).set(header).send(body).expect(200);
  const state = async () => { const seen = await mine(); return [seen.payment.state, seen.receipt?.paidBy]; };
  assert.deepEqual(await state(), ['checking', undefined]);
  let notice = await lastPaymentNotice();
  assert.deepEqual([notice.title, notice.link], ['Payment recorded', `/my-orders/${order.id}`]);
  assert.match(notice.message, /We are checking .+700000001/);

  await check({ result: 'problem', note: 'Not on the statement' });
  assert.deepEqual(await state(), ['checking', undefined], 'the customer is not told it is missing: staff call them');
  assert.doesNotMatch(JSON.stringify(await mine()), /Not on the statement/);
  assert.equal((await lastPaymentNotice()).title, 'Payment recorded');

  await check({ result: 'confirmed' });
  assert.deepEqual(await state(), ['confirmed', 'Mobile money']);
  notice = await lastPaymentNotice();
  assert.deepEqual([notice.title, notice.link], ['Payment confirmed', `/my-orders/${order.id}/receipt`]);

  await check({ result: 'problem', note: 'Confirmed the wrong one' });
  assert.deepEqual([await state(), (await lastPaymentNotice()).title], [['checking', undefined], 'Checking your payment again']);
  await check({ result: 'cash', note: 'The rider took cash' });
  assert.deepEqual([await state(), (await lastPaymentNotice()).title], [['received', 'Cash'], 'Payment recorded as cash']);
  assert.equal((await mine()).payment.reference, undefined);
  // The receipt is for the customer: the rider isn't sent it.
  assert.equal((await yaw.get(`/api/delivery/deliveries/${order.delivery}`).expect(200)).body.delivery.order.receipt, undefined);
});

test('the office counts cash once, for the orders on screen, and a difference needs a reason', async () => {
  const before = await held(efua);
  const [one, two] = [await onTheWay(efua, efuaId), await onTheWay(efua, efuaId)];
  for (const order of [one, two]) await deliver(efua, order.delivery, { ...paidCash, otp: order.otp }).expect(200);
  const page = (await admin.get('/api/admin/delivery/cash').expect(200)).body;
  const row = page.riders.find((rider: { _id: string }) => rider._id === efuaId);
  assert.deepEqual([row.fullName, row.amount, row.orders], ['Efua Rider', before + one.total + two.total, 2]);
  assert.equal(page.total, page.riders.reduce((sum: number, rider: { amount: number }) => sum + rider.amount, 0));
  const detail = (await admin.get(`/api/admin/delivery/cash/${efuaId}`).expect(200)).body;
  const orders = detail.orders.map((order: { _id: string }) => order._id) as string[];
  assert.deepEqual(orders, [one.id, two.id], 'oldest first');
  const partners = (await admin.get('/api/admin/delivery/partners?available=true').expect(200)).body;
  assert.equal(partners.cashLimit, 1000);
  assert.equal(partners.partners.find((partner: { _id: string }) => partner._id === efuaId).cashHeld, one.total + two.total);

  // Delivered while the office was counting: stays with the rider.
  const late = await onTheWay(efua, efuaId);
  await deliver(efua, late.delivery, { ...paidCash, otp: late.otp }).expect(200);

  const handIn = (body: object, partner = efuaId, agent: Agent = admin) => agent.post(`/api/admin/delivery/cash/${partner}/hand-in`).set(header).send(body);
  const expected = one.total + two.total;
  await handIn({ orders: [], counted: 0 }).expect(400);
  await handIn({ orders, counted: '46' }).expect(400);
  await handIn({ orders, counted: -5 }).expect(400);
  assert.match((await handIn({ orders, counted: expected - 5 }).expect(400)).body.message, /short/);
  assert.match((await handIn({ orders, counted: expected + 5 }).expect(400)).body.message, /over/);
  await handIn({ orders, counted: expected }, yawId).expect(409); // another rider's orders
  assert.equal(await RiderHandIn.countDocuments(), 0);
  // The office clicks twice: one hand-in.
  const results = await Promise.all([handIn({ orders, counted: expected - 5, reason: 'Gave change twice' }), handIn({ orders, counted: expected - 5, reason: 'Gave change twice' })]);
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
  const record = results.find((result) => result.status === 201)!.body.handIn;
  assert.deepEqual([record.expected, record.counted, record.difference, record.reason, record.by, record.orders.length], [expected, expected - 5, -5, 'Gave change twice', adminLogin.email, 2]);
  assert.equal(await held(efua), late.total, 'only the later order is still held');
  const history = (await admin.get('/api/admin/delivery/hand-ins').expect(200)).body;
  assert.deepEqual([history.handIns.length, history.handIns[0].partner.fullName], [1, 'Efua Rider']);
  assert.match((await efua.get('/api/delivery/notifications').expect(200)).body.notifications[0].message, /counted GH₵/);
  const logged = (await admin.get('/api/admin/audit-log').query({ kind: 'operations' }).expect(200)).body.entries.find((entry: { action: string }) => entry.action === 'rider-cash-hand-in');
  assert.equal(logged.reason, 'Gave change twice');
});

test('each duty has its own part: Finance counts and checks, Delivery completes, only the Super Admin changes the number', async () => {
  const order = await onTheWay(yaw, yawId);
  const viewer = await operator('viewer@greenfarm.test', ['delivery:read']), rides = await operator('rides@greenfarm.test', ['delivery:read', 'delivery:write']);
  const sales = await operator('sales@greenfarm.test', ['orders:write']);
  const calls: [string, string, object][] = [
    ['post', `/api/admin/delivery/cash/${yawId}/hand-in`, { orders: [order.id], counted: 0, reason: 'x' }],
    ['patch', `/api/admin/delivery/mobile-money/${order.id}`, { result: 'confirmed' }],
    ['put', '/api/admin/delivery/payment-settings', momo],
    ['post', `/api/admin/orders/${order.id}/complete`, { ...paidCash, reason: 'x' }],
  ];
  for (const [method, path, body] of calls) {
    for (const [agent, status] of [[viewer, 403], [sales, 403], [yaw, 401], [ama, 401]] as const)
      await agent[method as 'post'](path).set(header).send(body).expect(status);
  }
  for (const [method, path, body] of calls.slice(0, 3)) await rides[method as 'post'](path).set(header).send(body).expect(403);
  for (const agent of [viewer, rides]) for (const path of ['cash', 'mobile-money', 'hand-ins', 'shortages']) await agent.get(`/api/admin/delivery/${path}`).expect(403);
  await sales.get('/api/admin/delivery/cash').expect(403);
  // Delivery sees that a rider is at the limit, never how much they hold.
  const seen = (await rides.get('/api/admin/delivery/partners?available=true').expect(200)).body;
  assert.equal(seen.cashLimit, null);
  assert.ok(seen.partners.length && seen.partners.every((partner: { cashHeld: unknown; atCashLimit: unknown }) => partner.cashHeld === null && typeof partner.atCashLimit === 'boolean'));
  // Finance looks after the money: the cash and the mobile money, but not the settings, the riders or the deliveries.
  const looker = await operator('looker@greenfarm.test', ['finance:read']), finance = await operator('money@greenfarm.test', ['finance:read', 'finance:write']);
  for (const path of ['cash', `cash/${yawId}`, 'mobile-money', 'hand-ins', 'shortages']) {
    await looker.get(`/api/admin/delivery/${path}`).expect(200);
    await finance.get(`/api/admin/delivery/${path}`).expect(200);
  }
  await looker.post(`/api/admin/delivery/cash/${yawId}/hand-in`).set(header).send({ orders: [order.id], counted: 0, reason: 'x' }).expect(403);
  // Allowed to count; refused only because this order isn't delivered yet, so there is no cash for it.
  assert.notEqual((await finance.post(`/api/admin/delivery/cash/${yawId}/hand-in`).set(header).send({ orders: [order.id], counted: 0, reason: 'x' })).status, 403);
  await finance.put('/api/admin/delivery/payment-settings').set(header).send(momo).expect(403);
  await finance.post(`/api/admin/orders/${order.id}/complete`).set(header).send({ ...paidCash, reason: 'x' }).expect(403);
  for (const path of ['delivery/partners', 'delivery/assignments', 'orders', 'customers']) await finance.get(`/api/admin/${path}`).expect(403);
  // Staff who also ride: someone else counts their cash and completes their deliveries.
  const staffRider = await operator('yaw@example.com', ['delivery:write', 'finance:write']);
  await staffRider.post(`/api/admin/delivery/cash/${yawId}/hand-in`).set(header).send({ orders: [order.id], counted: 0, reason: 'x' }).expect(403);
  await staffRider.post(`/api/admin/orders/${order.id}/complete`).set(header).send({ ...paidCash, reason: 'x' }).expect(403);
  await deliver(yaw, order.delivery, { ...paidCash, otp: order.otp }).expect(200);
});

test('an order shows each duty only its own part, and Delivery opens only its own orders', async () => {
  const orders = await operator('orders-only@greenfarm.test', ['orders:read', 'orders:write']), rides = await operator('rides-only@greenfarm.test', ['delivery:read', 'delivery:write']);
  const order = await onTheWay(yaw, yawId);
  await deliver(yaw, order.delivery, { ...paidCash, otp: order.otp }).expect(200);
  const of = async (agent: Agent, path: string) => (await agent.get(path).expect(200)).body.order;
  const full = await of(admin, `/api/admin/orders/${order.id}`);
  assert.ok('handIn' in full.payment && full.assignments[0].assignedBy && full.customer.email, 'the Super Admin sees everything');
  const sold = await of(orders, `/api/admin/orders/${order.id}`);
  assert.deepEqual([sold.customer.email, 'handIn' in sold.payment, 'partner' in sold.payment, 'assignedBy' in sold.assignments[0]], [full.customer.email, false, false, false]);
  const listed = (await orders.get('/api/admin/orders').expect(200)).body.orders as { _id: string; payment?: object }[];
  assert.ok(!('handIn' in listed.find((row) => row._id === order.id)!.payment!));
  const carried = await of(rides, `/api/admin/delivery/orders/${order.id}`);
  assert.deepEqual([carried.customer.email, carried.customer.phone, 'handIn' in carried.payment, carried.statusOptions], ['', full.customer.phone, false, ['Delivered']]);
  await rides.get(`/api/admin/orders/${order.id}`).expect(403);
  const helper = await operator('helper@greenfarm.test', ['customers:read']);
  const { user } = (await Order.findById(order.id).lean())!;
  const theirs = (await helper.get(`/api/admin/customers/${String(user)}`).expect(200)).body.orders.find((row: { _id: string }) => row._id === order.id);
  assert.deepEqual(Object.keys(theirs.payment).sort(), ['amount', 'at', 'method'], 'a customer page shows their orders, not who holds the cash');
  // A confirmed order nobody carries waits for Delivery; one nobody has confirmed isn't theirs yet.
  const { insertedId: fresh } = await Order.collection.insertOne({ ...(await Order.findById(order.id).lean())!, _id: new mongoose.Types.ObjectId(), number: 'FRESH001', status: 'Order Placed', isPaid: false, deliveryPartner: null, assignment: null, payment: undefined } as never, { ignoreUndefined: true });
  await rides.get(`/api/admin/delivery/orders/${String(fresh)}`).expect(404);
  const waiting = async () => ((await rides.get('/api/admin/delivery/orders').expect(200)).body.orders as { number: string; customer: { email: string } }[]).find((row) => row.number === 'FRESH001');
  assert.equal(await waiting(), undefined);
  await Order.collection.updateOne({ _id: fresh }, { $set: { status: 'Confirmed' } });
  assert.equal((await waiting())!.customer.email, '');
  await orders.get('/api/admin/delivery/orders').expect(403);
  await Order.collection.deleteOne({ _id: fresh });
});

test('the office confirms mobile money, marks it not found, or moves it to the cash the rider holds', async () => {
  const order = await onTheWay(efua, efuaId);
  await deliver(efua, order.delivery, { ...paidMomo('77001122'), otp: order.otp }).expect(200);
  const list = async (state: string) => (await admin.get('/api/admin/delivery/mobile-money').query({ state }).expect(200)).body.payments as { _id: string; reference: string; amount: number; rider: { fullName: string } }[];
  const waiting = (await list('pending')).find((payment) => payment._id === order.id)!;
  assert.deepEqual([waiting.reference, waiting.amount, waiting.rider.fullName], ['77001122', order.total, 'Efua Rider']);
  await admin.get('/api/admin/delivery/mobile-money').query({ state: 'lost' }).expect(400);
  const check = (body: object, id = order.id) => admin.patch(`/api/admin/delivery/mobile-money/${id}`).set(header).send(body);
  await check({ result: 'problem' }).expect(400); // needs a note
  await check({ result: 'maybe' }).expect(400);
  await check({ result: 'confirmed' }).expect(200);
  assert.ok((await list('confirmed')).some((payment) => payment._id === order.id));
  await check({ result: 'problem', note: 'Not on the statement' }).expect(200);
  assert.ok((await list('problem')).some((payment) => payment._id === order.id));

  const before = await held(efua);
  await check({ result: 'cash', note: 'Rider says it was cash' }).expect(200);
  assert.equal(await held(efua), Math.round((before + order.total) * 100) / 100, 'the rider owes it as cash');
  const saved = (await Order.findById(order.id))!.payment!;
  assert.deepEqual([saved.method, saved.reference, saved.check!.note], ['cash', undefined, 'Rider says it was cash (was 77001122)']);
  await check({ result: 'confirmed' }).expect(409);
  // The ID is free again for the order it really belongs to.
  const right = await onTheWay(yaw, yawId);
  await deliver(yaw, right.delivery, { ...paidMomo('77001122'), otp: right.otp }).expect(200);
});

test('staff can complete a delivery without the code, with a reason, and only while a rider is out with it', async () => {
  const order = await onTheWay(yaw, yawId, ['Accepted']);
  const complete = (body: object) => admin.post(`/api/admin/orders/${order.id}/complete`).set(header).send(body);
  await complete({ ...paidCash, reason: 'Phone is dead' }).expect(409);
  for (const status of ['Picked Up', 'On The Way']) await yaw.patch(`/api/delivery/deliveries/${order.delivery}/status`).set(header).send({ status }).expect(200);
  assert.match((await complete(paidCash).expect(400)).body.message, /Reason/);
  await complete({ reason: 'Phone is dead' }).expect(400); // no payment
  await admin.patch(`/api/admin/orders/${order.id}/status`).set(header).send({ status: 'Delivered' }).expect(400); // the menu can't skip the code
  assert.deepEqual((await admin.get(`/api/admin/orders/${order.id}`).expect(200)).body.order.statusOptions, ['Out for Delivery', 'Cancelled']);

  const before = await held(yaw);
  const done = (await complete({ ...paidCash, reason: 'Phone is dead' }).expect(200)).body.order;
  assert.deepEqual([done.status, done.isPaid, done.deliveryStatus, done.payment.withoutCode], ['Delivered', true, 'Delivered', { reason: 'Phone is dead', by: adminLogin.email }]);
  await complete({ ...paidCash, reason: 'Phone is dead' }).expect(200);
  assert.equal(await held(yaw), Math.round((before + order.total) * 100) / 100, 'the rider still owes the cash, once');
  assert.equal((await DeliveryAssignment.findById(order.delivery))!.active, false);
  const seen = JSON.stringify((await ama.get(`/api/orders/${order.id}`).expect(200)).body);
  assert.equal(seen.includes('Phone is dead') || seen.includes(adminLogin.email), false, "staff's reason stays private");
  const log = await PlatformOperation.find({ action: 'delivery-completed-without-code' });
  assert.deepEqual([log.length, log[0]!.reason], [1, 'Phone is dead']);
});

test('a rider at the cash limit gets another order only with a written reason, kept in the audit log', async () => {
  const delivered = await onTheWay(yaw, yawId);
  await deliver(yaw, delivered.delivery, { ...paidCash, otp: delivered.otp }).expect(200);
  await saveSettings({ ...momo, cashLimit: 1 }).expect(200);
  const { order } = (await ama.post('/api/orders').set(header).send({ addressId, paymentMethod: 'cash', items: [{ productId: product, quantity: 1 }] }).expect(201)).body;
  await admin.patch(`/api/admin/orders/${order._id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
  const rides = await operator('cash-limit@greenfarm.test', ['delivery:read', 'delivery:write']);

  const refused = await rides.patch(`/api/admin/orders/${order._id}/partner`).set(header).send({ partnerId: yawId }).expect(409);
  assert.equal(refused.body.code, 'cash-limit');
  assert.match(refused.body.message, /must hand in the cash they hold/);
  assert.doesNotMatch(refused.body.message, /GH₵/, 'delivery staff are not told how much');
  const many = (await rides.post('/api/admin/delivery/assign').set(header).send({ orders: [{ orderId: order._id, partnerId: yawId }] }).expect(200)).body;
  assert.deepEqual([many.given, many.refused.length], [[], 1]);
  assert.match(many.refused[0].reason, /must hand in the cash/);

  await rides.post('/api/admin/delivery/assign').set(header).send({ orders: [{ orderId: order._id, partnerId: yawId }], cashLimitReason: 'Only rider in Tema today' }).expect(200);
  assert.equal((await Order.findById(order._id).lean())!.deliveryPartner?.toString(), yawId);
  const logged = await PlatformOperation.find({ action: 'delivery-over-cash-limit' }).lean();
  assert.deepEqual(logged.map((row) => [row.reason, row.status, row.actorEmail, row.subject?.id]), [['Only rider in Tema today', `#${order.number}`, 'cash-limit@greenfarm.test', yawId]]);
  await saveSettings(momo).expect(200);
});

test('orders delivered before payments were recorded stay paid and count as nobody\'s cash', async () => {
  const order = await onTheWay(yaw, yawId);
  const before = await held(yaw);
  await Order.updateOne({ _id: order.id }, { status: 'Delivered', isPaid: true, paidAt: new Date(), deliveryStatus: 'Delivered' });
  await DeliveryAssignment.updateOne({ _id: order.delivery }, { status: 'Delivered', active: false, completedAt: new Date() });
  assert.equal(await held(yaw), before);
  const { deliveries } = (await yaw.get('/api/delivery/deliveries').query({ view: 'history' }).expect(200)).body;
  const old = deliveries.find((delivery: { _id: string }) => delivery._id === order.delivery);
  assert.deepEqual([old.order.isPaid, old.order.payment, old.order.mobileMoney], [true, null, null]);
  assert.equal((await admin.get(`/api/admin/orders/${order.id}`).expect(200)).body.order.payment, undefined);
});
