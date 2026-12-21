/**
 * Mobile money on the customer's order page through Paystack (services/paystack.ts, controllers/momoController.ts).
 * Paystack is replaced by a small fake server here: no real key and no real money.
 * Covers: paying only once the rider has arrived; one open payment per order; Paystack's notice believed only when
 * signed and read back; recording once however many notices come; the receipt and the rider's notice; no cash while a
 * payment is open; cancelling, failing and unfinished payments; money arriving for a paid order; amounts that don't
 * match; reassignment; refusing to cancel a paid order; the office paths; no Paystack key.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import MomoPayment from '../models/MomoPayment.js';
import Order from '../models/Order.js';
import { settlePayment, UNFINISHED_AFTER_MS } from '../services/paystack.js';
import { browser } from './agent.js';
import { becomePartner, header, paidCash } from './partners.js';

const SECRET = `sk_test_${randomBytes(16).toString('hex')}`;
const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };

// ---------- A fake Paystack: initialize and verify, with the money moved by the test ----------
interface FakeTransaction { status: string; amount: number; currency: string; id: number }
const transactions = new Map<string, FakeTransaction>();
type Field = { display_name: string; variable_name: string; value: string };
type Bought = { name: string; unit: string; quantity: number; price: number };
const started: { email: string; amount: number; currency: string; reference: string; channels: string[]; callback_url: string;
  metadata: { orderNumber: string; customerName: string; items: Bought[]; custom_fields: Field[] } }[] = [];
let paystackDown = false;
let wrongKeys = 0;
const fake: Server = createServer((req, res) => {
  const answer = (status: number, body: object) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.headers.authorization !== `Bearer ${SECRET}`) { wrongKeys++; return answer(401, { status: false, message: 'Invalid key' }); }
  if (paystackDown) return answer(500, { status: false, message: 'Down' });
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    if (req.method === 'POST' && req.url === '/transaction/initialize') {
      const body = JSON.parse(raw);
      started.push(body);
      transactions.set(body.reference, { status: 'abandoned', amount: body.amount, currency: body.currency, id: 1000 + started.length });
      return answer(200, { status: true, data: { authorization_url: `https://checkout.paystack.test/${body.reference}`, access_code: 'code', reference: body.reference } });
    }
    const verify = /^\/transaction\/verify\/(.+)$/.exec(req.url ?? '');
    if (req.method === 'GET' && verify) {
      const reference = decodeURIComponent(verify[1]!);
      const found = transactions.get(reference);
      if (!found) return answer(400, { status: false, message: 'Transaction reference not found' });
      return answer(200, { status: true, data: { ...found, reference, channel: 'mobile_money', paid_at: found.status === 'success' ? new Date().toISOString() : null } });
    }
    answer(404, { status: false, message: 'Not found' });
  });
});
/** The customer approves the payment on their phone (or Paystack reports something else). */
const paystackSays = (reference: string, change: Partial<FakeTransaction>) => transactions.set(reference, { ...transactions.get(reference)!, ...change });

let app: ReturnType<typeof createApp>;
let admin: ReturnType<typeof browser>, ama: ReturnType<typeof browser>, kofi: ReturnType<typeof browser>;
let yaw: ReturnType<typeof browser>, efua: ReturnType<typeof browser>;
type Agent = ReturnType<typeof browser>;
let database: MongoMemoryReplSet;
let product: string, addressId: string, yawId: string, efuaId: string;
const password = 'Test-password-123';

before(async () => {
  await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', resolve));
  const apiUrl = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  app = createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin,
    origins: ['https://shop.greenfarm.test'], paystack: { secretKey: SECRET, apiUrl } });
  [admin, ama, kofi, yaw, efua] = [browser(app), browser(app), browser(app), browser(app), browser(app)];
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_momo_paystack_test'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  product = (await admin.post('/api/products').set(header).send({ description: 'Fresh', image: 'https://example.com/item.png', unit: '1kg',
    category: 'fruits-vegetables', isOrganic: false, name: 'Mango', price: 20, stock: 500 }).expect(201)).body.product._id;
  await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.com', phone: '0241234567', password }).expect(201);
  await kofi.post('/api/auth/register').set(header).send({ fullName: 'Kofi Mensah', email: 'kofi@example.com', phone: '0241234568', password }).expect(201);
  addressId = (await ama.post('/api/addresses').set(header).send({ label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' }).expect(201)).body.addresses[0]._id;
  yawId = await becomePartner(admin, yaw, 'yaw@example.com', 'Yaw Rider');
  efuaId = await becomePartner(admin, efua, 'efua@example.com', 'Efua Rider');
});
after(async () => { await mongoose.disconnect(); await database?.stop(); await new Promise((resolve) => fake.close(resolve)); });

/** A placed order on its way with a rider: its ID, number, total, the delivery and the customer's code. */
async function onTheWay(rider: Agent, riderId: string) {
  const { order } = (await ama.post('/api/orders').set(header).send({ addressId, paymentMethod: 'cash', items: [{ productId: product, quantity: 1 }] }).expect(201)).body;
  await admin.patch(`/api/admin/orders/${order._id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
  const assigned = (await admin.patch(`/api/admin/orders/${order._id}/partner`).set(header).send({ partnerId: riderId }).expect(200)).body.order;
  for (const status of ['Accepted', 'Picked Up', 'On The Way']) await rider.patch(`/api/delivery/deliveries/${assigned.assignment}/status`).set(header).send({ status }).expect(200);
  const otp = (await ama.get(`/api/orders/${order._id}`).expect(200)).body.order.deliveryOtp as string;
  return { id: order._id as string, number: order.number as string, total: order.total as number, delivery: assigned.assignment as string, otp, items: order.items as Bought[] };
}
type Placed = Awaited<ReturnType<typeof onTheWay>>;
const codeCheck = (rider: Agent, order: Placed, body: object = {}) => rider.post(`/api/delivery/deliveries/${order.delivery}/code`).set(header).send({ otp: order.otp, itemsChecked: true, ...body });
const arrived = (rider: Agent, order: Placed) => rider.post(`/api/delivery/deliveries/${order.delivery}/arrived`).set(header).send({});
const pay = (order: Placed, agent: Agent = ama) => agent.post(`/api/orders/${order.id}/momo`).set(header).send({});
const customerCheck = (order: Placed) => ama.post(`/api/orders/${order.id}/momo/check`).set(header).send({});
const riderCheck = (rider: Agent, order: Placed) => rider.post(`/api/delivery/deliveries/${order.delivery}/momo/check`).set(header).send({});
const deliver = (rider: Agent, order: Placed, body: object) => rider.post(`/api/delivery/deliveries/${order.delivery}/deliver`).set(header).send({ otp: order.otp, ...body });
const seen = async (order: Placed) => (await ama.get(`/api/orders/${order.id}`).expect(200)).body.order;
const riderView = async (rider: Agent, order: Placed) => (await rider.get(`/api/delivery/deliveries/${order.delivery}`).expect(200)).body.delivery;
const held = async (rider: Agent) => (await rider.get('/api/delivery/summary').expect(200)).body.summary.cash.held as number;
const notices = async (agent: Agent, path: string, title: RegExp) =>
  ((await agent.get(path).expect(200)).body.notifications as { title: string; message: string; link: string }[]).filter((row) => title.test(row.title));
const sign = (body: string, secret = SECRET) => createHmac('sha512', secret).update(body).digest('hex');
/** Paystack's notice, signed with `secret`. */
function webhook(event: object, secret = SECRET) {
  const body = JSON.stringify(event);
  return request(app).post('/api/payments/paystack/webhook').set('Content-Type', 'application/json').set('x-paystack-signature', sign(body, secret)).send(body);
}
const charged = (reference: string) => ({ event: 'charge.success', data: { reference, status: 'success' } });

test('the customer pays by mobile money once the rider has arrived; Paystack confirms it; the rider is told not to take cash', async () => {
  const order = await onTheWay(yaw, yawId);
  assert.deepEqual((await seen(order)).momo, { online: true, canPay: false, pending: false }, 'not before the rider has arrived');
  assert.match((await pay(order).expect(409)).body.message, /rider has arrived/);
  await efua.post(`/api/delivery/deliveries/${order.delivery}/arrived`).set(header).send({}).expect(404); // not Efua's delivery

  // At the door: the code comes first. Wrong codes and unchecked items are refused, and nothing can be paid yet.
  assert.match((await arrived(yaw, order).expect(409)).body.message, /code first/);
  assert.match((await codeCheck(yaw, order, { otp: order.otp === '111111' ? '222222' : '111111' }).expect(400)).body.message, /doesn't match/);
  assert.match((await codeCheck(yaw, order, { itemsChecked: false }).expect(400)).body.message, /check the items/);
  await codeCheck(efua, order).expect(404); // not Efua's delivery
  assert.equal((await riderView(yaw, order)).order.codeChecked, false);
  const checked = (await codeCheck(yaw, order).expect(200)).body;
  assert.deepEqual([checked.message, checked.delivery.status, checked.delivery.order.codeChecked], ['Right customer. Now take the payment.', 'On The Way', true]);
  await codeCheck(yaw, order, { otp: '' }).expect(200); // sent again after a right code: nothing changes
  assert.equal((await Order.findById(order.id))!.status, 'Out for Delivery', 'the code alone delivers nothing');

  await codeCheck(yaw, order).expect(200);
  await arrived(yaw, order).expect(200);
  await arrived(yaw, order).expect(200); // a second tap changes nothing
  assert.equal((await notices(ama, '/api/notifications', /rider has arrived/)).length, 1);
  assert.ok((await seen(order)).riderArrivedAt);
  assert.deepEqual((await seen(order)).momo, { online: true, canPay: true, pending: false });

  await pay(order, kofi).expect(404); // another customer's order looks missing
  const opened = (await pay(order).expect(200)).body as { authorizationUrl: string; reference: string };
  assert.match(opened.reference, new RegExp(`^GF-${order.number}-[A-F0-9]{10}$`));
  assert.equal(opened.authorizationUrl, `https://checkout.paystack.test/${opened.reference}`);
  const sent = started.at(-1)!;
  assert.deepEqual([sent.email, sent.amount, sent.currency, sent.channels, sent.callback_url],
    ['ama@example.com', Math.round(order.total * 100), 'GHS', ['mobile_money'], `https://shop.greenfarm.test/my-orders/${order.id}?momo=${opened.reference}`]);
  // The customer's name and the items go to Paystack's dashboard and stay on the payment record.
  const bought = order.items.map(({ name, unit, quantity, price }) => ({ name, unit: unit ?? '', quantity, price }));
  assert.deepEqual([sent.metadata.orderNumber, sent.metadata.customerName, sent.metadata.items], [String(order.number), 'Ama Owusu', bought]);
  assert.deepEqual(sent.metadata.custom_fields.map((field) => [field.display_name, field.value]),
    [['Customer', 'Ama Owusu'], ['Order', `#${order.number}`], ['Items', bought.map((item) => `${item.quantity} × ${item.name}${item.unit ? ` (${item.unit})` : ''}`).join(', ')]]);
  const record = (await MomoPayment.findOne({ reference: opened.reference }).lean())!;
  assert.deepEqual([record.customerName, record.items], ['Ama Owusu', bought]);
  assert.equal((await pay(order).expect(200)).body.authorizationUrl, opened.authorizationUrl, 'a second tap opens the same payment');
  assert.equal(started.filter((row) => row.reference.startsWith(`GF-${order.number}-`)).length, 1, 'Paystack was asked once');
  assert.equal((await seen(order)).momo.pending, true);

  // While it is open the rider can't take cash.
  const view = await riderView(yaw, order);
  assert.deepEqual([view.order.momoOnline, view.order.momoPending, Boolean(view.order.arrivedAt)], [true, true, true]);
  assert.match((await deliver(yaw, order, paidCash).expect(409)).body.message, /paying by mobile money/);
  assert.equal((await riderCheck(yaw, order).expect(200)).body.state, 'pending');
  assert.equal((await Order.findById(order.id))!.isPaid, false);

  // A notice that isn't signed with GreenFarm's key changes nothing, even when the money really came.
  paystackSays(opened.reference, { status: 'success' });
  await webhook(charged(opened.reference), 'sk_test_someone_else').expect(401);
  await request(app).post('/api/payments/paystack/webhook').set('Content-Type', 'application/json').send(JSON.stringify(charged(opened.reference))).expect(401);
  assert.equal((await Order.findById(order.id))!.isPaid, false);

  await webhook(charged(opened.reference)).expect(200);
  await webhook(charged(opened.reference)).expect(200); // Paystack may send it twice
  const saved = (await Order.findById(order.id))!;
  assert.deepEqual([saved.isPaid, saved.payment!.method, saved.payment!.provider, saved.payment!.reference, saved.payment!.amount, saved.payment!.check!.state, saved.payment!.check!.by, saved.payment!.itemsChecked, String(saved.payment!.partner)],
    [true, 'mobile-money', 'paystack', opened.reference, order.total, 'confirmed', 'Paystack', true, yawId]);
  assert.equal(saved.status, 'Delivered', 'the code was checked first, so the payment finishes the delivery by itself');
  assert.equal((await MomoPayment.findOne({ reference: opened.reference }))!.state, 'paid');

  const customer = await seen(order);
  assert.deepEqual([customer.payment.state, customer.receipt, customer.momo, customer.payTo], ['confirmed', { number: `R-${order.number}`, paidBy: 'Mobile money (Paystack)' }, undefined, undefined]);
  const confirmed = await notices(ama, '/api/notifications', /^Payment confirmed$/);
  assert.deepEqual([confirmed.length, confirmed[0]!.link], [1, `/my-orders/${order.id}/receipt`], 'one receipt notice, however many notices Paystack sent');
  const told = await notices(yaw, '/api/delivery/notifications', new RegExp(`#${order.number} is paid`));
  assert.equal(told.length, 1);
  assert.equal(told[0]!.title, `Order #${order.number} is paid and delivered`);
  assert.match(told[0]!.message, /Do not take cash. Hand over the items: the delivery is complete/);
  assert.equal(told[0]!.link, `/delivery-partner/deliveries/${order.delivery}`);
  assert.equal((await notices(efua, '/api/delivery/notifications', /is paid/)).length, 0, 'only the rider who has the order');
  const paidView = await riderView(yaw, order);
  assert.deepEqual([paidView.order.isPaid, paidView.order.payment.provider, paidView.order.momoPending], [true, 'paystack', false]);
  const afterwards = (await riderCheck(yaw, order).expect(200)).body;
  assert.deepEqual([afterwards.state, afterwards.message], ['paid', 'Paid by mobile money and delivered. Do not take cash: hand over the items.']);
  assert.equal((await riderView(yaw, order)).status, 'Delivered');

  // An old page that still sends the code and the payment changes nothing; nothing to collect.
  const before = await held(yaw);
  await deliver(yaw, order, { itemsChecked: false }).expect(400);
  const done = (await deliver(yaw, order, { itemsChecked: true }).expect(200)).body;
  assert.match(done.message, /no cash to collect/);
  assert.equal(done.delivery.status, 'Delivered');
  const after = (await Order.findById(order.id))!;
  assert.deepEqual([after.status, after.payment!.method, after.payment!.provider, after.payment!.itemsChecked], ['Delivered', 'mobile-money', 'paystack', true]);
  assert.equal(await held(yaw), before, 'mobile money is never cash the rider holds');
  assert.equal((await notices(ama, '/api/notifications', /^Payment (received|recorded|confirmed)$/)).length, 1, 'no second payment notice at delivery');
});

test('the customer can cancel and pay cash; money that still arrives is flagged for a refund, never added', async () => {
  const order = await onTheWay(yaw, yawId);
  await codeCheck(yaw, order).expect(200);
  await arrived(yaw, order).expect(200);
  const { reference } = (await pay(order).expect(200)).body;
  assert.equal((await customerCheck(order).expect(200)).body.state, 'pending');
  const cancelled = (await ama.post(`/api/orders/${order.id}/momo/cancel`).set(header).send({}).expect(200)).body;
  assert.equal(cancelled.state, 'cancelled');
  assert.match((await notices(yaw, '/api/delivery/notifications', new RegExp(`#${order.number}: customer will pay cash`)))[0]!.message, /Take GH₵/);
  assert.equal((await seen(order)).momo.pending, false);

  const before = await held(yaw);
  await deliver(yaw, order, paidCash).expect(200);
  assert.equal(await held(yaw), Math.round((before + order.total) * 100) / 100);

  // The customer approved the old payment on their phone after all.
  paystackSays(reference, { status: 'success' });
  await webhook(charged(reference)).expect(200);
  const saved = (await Order.findById(order.id))!;
  assert.deepEqual([saved.payment!.method, saved.payment!.provider], ['cash', undefined], 'the cash payment stays');
  assert.equal((await MomoPayment.findOne({ reference }))!.state, 'paid-twice');
  const refund = await notices(admin, '/api/admin/notifications', /Mobile money to refund/);
  assert.equal(refund.length, 1);
  assert.match(refund[0]!.message, new RegExp(reference));
});

test('a failed or unfinished payment stops holding up the rider, and the customer can pay again', async () => {
  const failed = await onTheWay(yaw, yawId);
  await codeCheck(yaw, failed).expect(200);
  await arrived(yaw, failed).expect(200);
  const first = (await pay(failed).expect(200)).body.reference;
  paystackSays(first, { status: 'failed' });
  assert.equal((await riderCheck(yaw, failed).expect(200)).body.state, 'failed');
  assert.equal((await MomoPayment.findOne({ reference: first }))!.state, 'failed');
  // The customer tries again: a new payment, which they finish this time.
  const second = (await pay(failed).expect(200)).body.reference;
  assert.notEqual(second, first);
  paystackSays(second, { status: 'success' });
  assert.equal((await customerCheck(failed).expect(200)).body.state, 'paid', 'coming back from Paystack records it without waiting for the notice');
  assert.equal((await Order.findById(failed.id))!.payment!.reference, second);

  const unfinished = await onTheWay(efua, efuaId);
  await codeCheck(efua, unfinished).expect(200);
  await arrived(efua, unfinished).expect(200);
  const reference = (await pay(unfinished).expect(200)).body.reference;
  assert.equal(await settlePayment(reference, new Date(Date.now() + UNFINISHED_AFTER_MS - 60_000)), 'pending', 'still open within 15 minutes');
  assert.equal(await settlePayment(reference, new Date(Date.now() + UNFINISHED_AFTER_MS + 1000)), 'failed');
  await deliver(efua, unfinished, paidCash).expect(200);
});

test("Paystack's answer must be what GreenFarm asked for, and must come from Paystack", async () => {
  const order = await onTheWay(yaw, yawId);
  await codeCheck(yaw, order).expect(200);
  await arrived(yaw, order).expect(200);
  const { reference } = (await pay(order).expect(200)).body;
  // A notice saying "success" proves nothing by itself: Paystack still says the payment isn't finished.
  await webhook(charged(reference)).expect(200);
  assert.equal((await Order.findById(order.id))!.isPaid, false);
  // Paystack reports a different amount.
  paystackSays(reference, { status: 'success', amount: 100 });
  await webhook(charged(reference)).expect(200);
  assert.equal((await Order.findById(order.id))!.isPaid, false);
  assert.equal((await MomoPayment.findOne({ reference }))!.state, 'problem');
  assert.equal((await notices(admin, '/api/admin/notifications', /Mobile money payment to check/)).length, 1);
  // Not GreenFarm's references, other events and broken bodies are answered and ignored.
  await webhook({ event: 'charge.success', data: { reference: 'someone-elses' } }).expect(200);
  await webhook({ event: 'transfer.success', data: { reference } }).expect(200);
  const broken = '{not json';
  await request(app).post('/api/payments/paystack/webhook').set('Content-Type', 'application/json').set('x-paystack-signature', sign(broken)).send(broken).expect(400);
  assert.equal(wrongKeys, 0, 'every call to Paystack carried the secret key');
});

test('a new rider starts without the arrival; a paid order cannot be cancelled; the office cannot turn it into cash', async () => {
  const order = await onTheWay(yaw, yawId);
  await codeCheck(yaw, order).expect(200);
  await arrived(yaw, order).expect(200);
  const reassigned = (await admin.patch(`/api/admin/orders/${order.id}/partner`).set(header).send({ partnerId: efuaId }).expect(200)).body.order;
  const moved = { ...order, delivery: reassigned.assignment as string };
  assert.equal((await Order.findById(order.id))!.riderArrivedAt, null);
  assert.match((await pay(order).expect(409)).body.message, /rider has arrived/);
  for (const status of ['Accepted', 'Picked Up', 'On The Way']) await efua.patch(`/api/delivery/deliveries/${moved.delivery}/status`).set(header).send({ status }).expect(200);
  await arrived(yaw, order).expect(409); // Yaw's old delivery is closed
  assert.match((await arrived(efua, moved).expect(409)).body.message, /code first/, 'a new rider checks the code again');
  // An order paid before its code was checked (as older rider pages allowed): paid, but not delivered yet.
  await Order.updateOne({ _id: order.id }, { riderArrivedAt: new Date() });
  const { reference } = (await pay(moved).expect(200)).body;
  paystackSays(reference, { status: 'success' });
  await webhook(charged(reference)).expect(200);
  assert.equal((await notices(efua, '/api/delivery/notifications', new RegExp(`#${order.number} is paid`))).length, 1, 'the rider who has it now');
  assert.equal((await notices(yaw, '/api/delivery/notifications', new RegExp(`#${order.number} is paid`))).length, 0);

  assert.match((await admin.patch(`/api/admin/orders/${order.id}/status`).set(header).send({ status: 'Cancelled', reason: 'Test' }).expect(409)).body.message, /already paid/);
  assert.match((await admin.patch(`/api/admin/delivery/mobile-money/${order.id}`).set(header).send({ result: 'cash', note: 'Rider says cash' }).expect(409)).body.message, /Paystack confirmed/);
  // Staff complete it without the code: nothing becomes cash the rider holds.
  const before = await held(efua);
  const done = (await admin.post(`/api/admin/orders/${order.id}/complete`).set(header).send({ ...paidCash, reason: 'Phone is dead' }).expect(200)).body.order;
  assert.deepEqual([done.status, done.payment.provider, done.payment.withoutCode.reason], ['Delivered', 'paystack', 'Phone is dead']);
  assert.equal(await held(efua), before);
});

test('cash after the code: the rider finishes without typing the code again', async () => {
  const order = await onTheWay(yaw, yawId);
  // The old way still works: code and cash together.
  await codeCheck(yaw, order).expect(200);
  const before = await held(yaw);
  const done = (await yaw.post(`/api/delivery/deliveries/${order.delivery}/deliver`).set(header).send(paidCash).expect(200)).body;
  assert.equal(done.delivery.status, 'Delivered');
  const saved = (await Order.findById(order.id))!;
  assert.deepEqual([saved.status, saved.isPaid, saved.payment!.method, saved.payment!.itemsChecked], ['Delivered', true, 'cash', true]);
  assert.equal(await held(yaw), Math.round((before + order.total) * 100) / 100, 'the rider holds the cash');
  // Without a checked code, the code is still needed, as before.
  const other = await onTheWay(yaw, yawId);
  await yaw.post(`/api/delivery/deliveries/${other.delivery}/deliver`).set(header).send(paidCash).expect(400);
  await deliver(yaw, other, paidCash).expect(200);
});

test('paid on the order page before the code was checked: the right code delivers it at once', async () => {
  const order = await onTheWay(yaw, yawId);
  await Order.updateOne({ _id: order.id }, { riderArrivedAt: new Date() }); // as older rider pages allowed
  const { reference } = (await pay(order).expect(200)).body;
  paystackSays(reference, { status: 'success' });
  await webhook(charged(reference)).expect(200);
  assert.deepEqual([(await Order.findById(order.id))!.status, (await Order.findById(order.id))!.isPaid], ['Out for Delivery', true], 'paid, not delivered without the code');
  assert.match((await notices(yaw, '/api/delivery/notifications', new RegExp(`#${order.number} is paid$`)))[0]!.message, /Check the customer's code, then hand over the items/);
  const checked = (await codeCheck(yaw, order).expect(200)).body;
  assert.deepEqual([checked.message, checked.delivery.status], ['Right customer. Already paid by mobile money: hand over the items.', 'Delivered']);
  const saved = (await Order.findById(order.id))!;
  assert.deepEqual([saved.status, saved.payment!.provider, saved.payment!.itemsChecked], ['Delivered', 'paystack', true]);
});

test('the code check is locked after 5 wrong codes, even for the right one', async () => {
  const order = await onTheWay(yaw, yawId);
  const wrong = order.otp === '111111' ? '222222' : '111111';
  for (let attempt = 0; attempt < 5; attempt++) await codeCheck(yaw, order, { otp: wrong }).expect(400);
  assert.match((await codeCheck(yaw, order).expect(429)).body.message, /Too many wrong codes/);
  assert.match((await deliver(yaw, order, paidCash).expect(429)).body.message, /Too many wrong codes/, 'the same limit as finishing a delivery');
  assert.equal((await riderView(yaw, order)).order.codeChecked, false);
});

test('staff cannot complete an order without the code while the customer is paying by mobile money', async () => {
  const order = await onTheWay(yaw, yawId);
  await codeCheck(yaw, order).expect(200);
  await arrived(yaw, order).expect(200);
  await pay(order).expect(200);
  assert.match((await admin.post(`/api/admin/orders/${order.id}/complete`).set(header).send({ ...paidCash, reason: 'Phone is dead' }).expect(409)).body.message, /paying by mobile money/);
});

test('when Paystack is down the customer is told to pay cash, and nothing holds up the rider', async () => {
  const order = await onTheWay(yaw, yawId);
  await codeCheck(yaw, order).expect(200);
  await arrived(yaw, order).expect(200);
  paystackDown = true;
  try {
    assert.match((await pay(order).expect(502)).body.message, /pay the rider in cash/);
  } finally { paystackDown = false; }
  assert.equal((await seen(order)).momo.pending, false);
  await deliver(yaw, order, paidCash).expect(200);
});

// Last: it replaces the Paystack settings for this test process.
test('without a Paystack key the order page offers cash only, as before', async () => {
  const order = await onTheWay(yaw, yawId);
  await codeCheck(yaw, order).expect(200);
  await arrived(yaw, order).expect(200);
  const plain = createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin, paystack: null });
  const customer = browser(plain);
  await customer.post('/api/auth/login').set(header).send({ email: 'ama@example.com', password }).expect(200);
  assert.deepEqual((await customer.get(`/api/orders/${order.id}`).expect(200)).body.order.momo, { online: false, canPay: false, pending: false });
  assert.match((await customer.post(`/api/orders/${order.id}/momo`).set(header).send({}).expect(503)).body.message, /cash/);
  assert.equal((await riderView(yaw, order)).order.momoOnline, false, 'riders work as before: no "I\'ve arrived" step');
  const body = JSON.stringify(charged('GF-00000000-0000000000'));
  await request(plain).post('/api/payments/paystack/webhook').set('Content-Type', 'application/json').set('x-paystack-signature', sign(body)).send(body).expect(401);
});
