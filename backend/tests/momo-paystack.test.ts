/**
 * Mobile money at the customer's door through Paystack (services/paystack.ts, controllers/momoController.ts).
 * Paystack is replaced by a small fake server here: no real key, no real phone and no real money.
 * Covers: customers can't pay or cancel on their order page; the rider asks only after the code, only on their own
 * delivery, for the order's exact total, to a checked number and network; the customer's number is kept masked; one
 * request at a time and at most three per order; networks that send a one-time code; Paystack's notice believed only when
 * signed and read back; recording once however many notices come; the receipt and the rider's notice; no cash while a
 * request waits; the rider cancelling; declined, failed and unapproved requests; money arriving for a paid order; amounts
 * that don't match; reassignment; payments made on the order page before the change; Paystack down; no Paystack key.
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
import { DOOR_PROMPT_MS, guessNetwork, maskPhone, momoPhone, settlePayment, UNFINISHED_AFTER_MS } from '../services/paystack.js';
import { browser } from './agent.js';
import { becomePartner, header, paidCash } from './partners.js';

const SECRET = `sk_test_${randomBytes(16).toString('hex')}`;
const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };

// ---------- A fake Paystack: charge, submit_otp and verify, with the customer's phone played by the test ----------
interface FakeTransaction { status: string; amount: number; currency: string; id: number }
const transactions = new Map<string, FakeTransaction>();
type Field = { display_name: string; variable_name: string; value: string };
type Bought = { name: string; unit: string; quantity: number; price: number };
const charges: { email: string; amount: number; currency: string; reference: string; mobile_money: { phone: string; provider: string };
  metadata: { orderNumber: string; customerName: string; items: Bought[]; custom_fields: Field[] } }[] = [];
const codes: { otp: string; reference: string }[] = [];
// What the next charge answers: the prompt (MTN), a one-time code first (Telecel), or a refusal.
let nextCharge: 'pay_offline' | 'send_otp' | 'failed' = 'pay_offline';
let paystackDown = false;
let wrongKeys = 0;
const fake: Server = createServer((req, res) => {
  const answer = (status: number, body: object) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.headers.authorization !== `Bearer ${SECRET}`) { wrongKeys++; return answer(401, { status: false, message: 'Invalid key' }); }
  if (paystackDown) return answer(500, { status: false, message: 'Down' });
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    if (req.method === 'POST' && req.url === '/charge') {
      const body = JSON.parse(raw);
      charges.push(body);
      const status = nextCharge;
      transactions.set(body.reference, { status: status === 'failed' ? 'failed' : 'ongoing', amount: body.amount, currency: body.currency, id: 2000 + charges.length });
      if (status === 'failed') return answer(400, { status: false, message: 'Charge attempted', data: { reference: body.reference, status: 'failed', message: 'Not enough money in the wallet' } });
      if (status === 'send_otp') return answer(200, { status: true, message: 'Charge attempted', data: { reference: body.reference, status: 'send_otp', display_text: 'Please enter the code sent to the phone' } });
      return answer(200, { status: true, message: 'Charge attempted', data: { reference: body.reference, status: 'pay_offline', display_text: 'Please complete authorization process on your mobile phone' } });
    }
    if (req.method === 'POST' && req.url === '/charge/submit_otp') {
      const body = JSON.parse(raw);
      codes.push(body);
      if (body.otp !== '123456') return answer(400, { status: false, message: 'Charge attempted', data: { reference: body.reference, status: 'failed', message: 'Invalid code' } });
      return answer(200, { status: true, message: 'Charge attempted', data: { reference: body.reference, status: 'pay_offline', display_text: 'Approve the payment on your phone' } });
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
  // At most 3 unconfirmed orders per customer: earlier tests' leftovers are cleared.
  await Order.deleteMany({ status: 'Order Placed' });
  const { order } = (await ama.post('/api/orders').set(header).send({ addressId, paymentMethod: 'cash', items: [{ productId: product, quantity: 1 }] }).expect(201)).body;
  await admin.patch(`/api/admin/orders/${order._id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
  const assigned = (await admin.patch(`/api/admin/orders/${order._id}/partner`).set(header).send({ partnerId: riderId }).expect(200)).body.order;
  for (const status of ['Accepted', 'Picked Up', 'On The Way']) await rider.patch(`/api/delivery/deliveries/${assigned.assignment}/status`).set(header).send({ status }).expect(200);
  const otp = (await ama.get(`/api/orders/${order._id}`).expect(200)).body.order.deliveryOtp as string;
  return { id: order._id as string, number: order.number as string, total: order.total as number, delivery: assigned.assignment as string, otp, items: order.items as Bought[] };
}
type Placed = Awaited<ReturnType<typeof onTheWay>>;
const codeCheck = (rider: Agent, order: Placed, body: object = {}) => rider.post(`/api/delivery/deliveries/${order.delivery}/code`).set(header).send({ otp: order.otp, itemsChecked: true, ...body });
const ask = (rider: Agent, order: Placed, body: object = { phone: '024 123 4567', network: 'mtn' }) => rider.post(`/api/delivery/deliveries/${order.delivery}/momo`).set(header).send(body);
const typeCode = (rider: Agent, order: Placed, code: string) => rider.post(`/api/delivery/deliveries/${order.delivery}/momo/code`).set(header).send({ code });
const riderCancel = (rider: Agent, order: Placed) => rider.post(`/api/delivery/deliveries/${order.delivery}/momo/cancel`).set(header).send({});
const riderCheck = (rider: Agent, order: Placed) => rider.post(`/api/delivery/deliveries/${order.delivery}/momo/check`).set(header).send({});
const customerCheck = (order: Placed) => ama.post(`/api/orders/${order.id}/momo/check`).set(header).send({});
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
const lastReference = (order: Placed) => charges.filter((row) => row.reference.startsWith(`GF-${order.number}-`)).at(-1)!.reference;

test('numbers and networks: Ghana numbers in any usual form, the network guessed, the number masked', () => {
  assert.equal(momoPhone('024 123 4567'), '0241234567');
  assert.equal(momoPhone('+233 24 123 4567'), '0241234567');
  assert.equal(momoPhone('233-50-123-4567'), '0501234567');
  for (const wrong of ['', '12345', '0311234567', '02412345678', '+44 20 1234 5678', 42]) assert.equal(momoPhone(wrong), null, String(wrong));
  assert.deepEqual(['0241234567', '0551234987', '0201234567', '0501234567', '0271234567', '0571234567', '0291234567'].map(guessNetwork), ['mtn', 'mtn', 'vod', 'vod', 'atl', 'atl', null]);
  assert.equal(maskPhone('0241234567'), '024•••••67');
});

test('customers never pay on their order page; the rider asks at the door; Paystack confirms; the delivery finishes', async () => {
  const order = await onTheWay(yaw, yawId);
  assert.deepEqual((await seen(order)).momo, { online: true, pending: false, request: null });
  assert.equal((await ama.get('/api/orders/pricing').expect(200)).body.payments.mobileMoney, true, 'checkout says mobile money is taken');
  // The order page can't pay or cancel anything, whatever an old page sends.
  for (const path of ['momo', 'momo/cancel']) assert.match((await ama.post(`/api/orders/${order.id}/${path}`).set(header).send({}).expect(410)).body.message, /Pay your rider at your door/);
  await kofi.post(`/api/orders/${order.id}/momo`).set(header).send({}).expect(404); // another customer's order looks missing
  assert.equal(charges.length, 0, 'nothing was sent to Paystack');

  // The code comes first; only the rider who has the delivery; a real number and network.
  assert.match((await ask(yaw, order).expect(409)).body.message, /code first/);
  await ask(efua, order).expect(404);
  await codeCheck(yaw, order).expect(200);
  assert.match((await ask(yaw, order, { phone: '12345', network: 'mtn' }).expect(400)).body.message, /10 digits/);
  assert.match((await ask(yaw, order, { phone: '0241234567', network: 'orange' }).expect(400)).body.message, /MTN, Telecel or AirtelTigo/);
  assert.equal(charges.length, 0);

  const asked = (await ask(yaw, order, { phone: '+233 24 123 4567', network: 'mtn', amount: 1 }).expect(200)).body;
  assert.deepEqual([asked.state, asked.message], ['pending', 'Sent. Ask the customer to approve it on their phone with their mobile money PIN.']);
  const sent = charges.at(-1)!;
  assert.match(sent.reference, new RegExp(`^GF-${order.number}-[A-F0-9]{10}$`));
  assert.deepEqual([sent.email, sent.amount, sent.currency, sent.mobile_money], ['ama@example.com', Math.round(order.total * 100), 'GHS', { phone: '0241234567', provider: 'mtn' }],
    "the order's total, whatever the rider's page sends");
  const bought = order.items.map(({ name, unit, quantity, price }) => ({ name, unit: unit ?? '', quantity, price }));
  assert.deepEqual([sent.metadata.orderNumber, sent.metadata.customerName, sent.metadata.items], [String(order.number), 'Ama Owusu', bought]);
  assert.deepEqual(sent.metadata.custom_fields.map((field) => [field.display_name, field.value]),
    [['Customer', 'Ama Owusu'], ['Order', `#${order.number}`], ['Items', bought.map((item) => `${item.quantity} × ${item.name}${item.unit ? ` (${item.unit})` : ''}`).join(', ')], ['Asked for by', 'Rider at the door']]);
  const record = (await MomoPayment.findOne({ reference: sent.reference }).lean())!;
  assert.deepEqual([record.via, record.phone, record.network, record.state, String(record.partner), record.paystack?.status], ['door', '024•••••67', 'mtn', 'pending', yawId, 'pay_offline']);
  assert.equal(JSON.stringify(record).includes('0241234567'), false, 'the full number is never stored');

  // The customer is told where to approve it, and never to share their PIN; their page shows the request.
  const told = await notices(ama, '/api/notifications', /^Approve the payment on your phone$/);
  assert.equal(told.length, 1);
  assert.match(told[0]!.message, /024•••••67 \(MTN\).*Never tell anyone your PIN, not even the rider/);
  assert.equal(told[0]!.message.includes('0241234567'), false);
  const page = await seen(order);
  assert.deepEqual(page.momo, { online: true, pending: true, request: { phone: '024•••••67', network: 'mtn', needsCode: false } });
  assert.ok(page.riderArrivedAt, 'the request records that the rider has arrived');

  // One request at a time; no cash while it waits.
  assert.match((await ask(yaw, order).expect(409)).body.message, /already waiting/);
  const view = await riderView(yaw, order);
  assert.deepEqual([view.order.momoOnline, view.order.momoPending, view.order.momoRequest, view.order.momoTriesLeft],
    [true, true, { phone: '024•••••67', network: 'mtn', needsCode: false, display: 'Please complete authorization process on your mobile phone' }, 2]);
  assert.match((await deliver(yaw, order, paidCash).expect(409)).body.message, /waiting for the customer to approve/);
  assert.equal((await riderCheck(yaw, order).expect(200)).body.state, 'pending');
  assert.equal((await customerCheck(order).expect(200)).body.state, 'pending', 'the order page may check; it never pays');

  // A notice not signed with GreenFarm's key changes nothing, even when the money really came.
  paystackSays(sent.reference, { status: 'success' });
  await webhook(charged(sent.reference), 'sk_test_someone_else').expect(401);
  await request(app).post('/api/payments/paystack/webhook').set('Content-Type', 'application/json').send(JSON.stringify(charged(sent.reference))).expect(401);
  assert.equal((await Order.findById(order.id))!.isPaid, false);

  await webhook(charged(sent.reference)).expect(200);
  await webhook(charged(sent.reference)).expect(200); // Paystack may send it twice
  const saved = (await Order.findById(order.id))!;
  assert.deepEqual([saved.isPaid, saved.status, saved.payment!.method, saved.payment!.provider, saved.payment!.reference, saved.payment!.amount, saved.payment!.check!.state, String(saved.payment!.partner)],
    [true, 'Delivered', 'mobile-money', 'paystack', sent.reference, order.total, 'confirmed', yawId], 'the code was checked first, so the payment finishes the delivery');
  const customer = await seen(order);
  assert.deepEqual([customer.payment.state, customer.receipt, customer.momo], ['confirmed', { number: `R-${order.number}`, paidBy: 'Mobile money (Paystack)' }, undefined]);
  assert.equal((await notices(ama, '/api/notifications', /^Payment confirmed$/)).length, 1, 'one receipt notice, however many notices Paystack sent');
  const riderNotice = await notices(yaw, '/api/delivery/notifications', new RegExp(`#${order.number} is paid`));
  assert.deepEqual([riderNotice.length, riderNotice[0]!.title], [1, `Order #${order.number} is paid and delivered`]);
  assert.deepEqual((await riderCheck(yaw, order).expect(200)).body, { state: 'paid', message: 'Paid by mobile money and delivered. Do not take cash: hand over the items.' });
  assert.equal(await held(yaw), 0, 'mobile money is never cash the rider holds');
});

test('a network that sends a one-time code: the rider types it in; a wrong code ends that request', async () => {
  const order = await onTheWay(yaw, yawId);
  await codeCheck(yaw, order).expect(200);
  nextCharge = 'send_otp';
  try {
    const asked = (await ask(yaw, order, { phone: '020 123 4567', network: 'vod' }).expect(200)).body;
    assert.deepEqual([asked.state, asked.message], ['code', "Request sent. The customer's network sent them a one-time code: ask for it and type it in."]);
    assert.match((await notices(ama, '/api/notifications', /^Approve the payment on your phone$/)).at(0)!.message, /Telecel sent a one-time code to 020•••••67: read it to your rider/);
    assert.deepEqual((await riderView(yaw, order)).order.momoRequest.needsCode, true);
    assert.deepEqual((await seen(order)).momo.request, { phone: '020•••••67', network: 'vod', needsCode: true });
    // Checking keeps it waiting for the code while Paystack calls it merely ongoing.
    assert.equal((await riderCheck(yaw, order).expect(200)).body.state, 'pending');
    assert.equal((await riderView(yaw, order)).order.momoRequest.needsCode, true);
    await typeCode(yaw, order, 'abc').expect(400);
    await typeCode(efua, order, '123456').expect(404);
    const typed = (await typeCode(yaw, order, ' 123 456 ').expect(200)).body;
    assert.deepEqual([typed.state, codes.at(-1)], ['pending', { otp: '123456', reference: lastReference(order) }]);
    assert.equal((await riderView(yaw, order)).order.momoRequest.needsCode, false, 'now waiting for the approval');
    assert.match((await typeCode(yaw, order, '123456').expect(409)).body.message, /No payment is waiting for a code/);
    paystackSays(lastReference(order), { status: 'success' });
    await webhook(charged(lastReference(order))).expect(200);
    assert.equal((await Order.findById(order.id))!.status, 'Delivered');

    // A wrong code: that request has failed, and the rider can send another.
    const other = await onTheWay(yaw, yawId);
    await codeCheck(yaw, other).expect(200);
    await ask(yaw, other, { phone: '0201234567', network: 'vod' }).expect(200);
    const wrong = (await typeCode(yaw, other, '000000').expect(200)).body;
    assert.deepEqual([wrong.state, wrong.message], ['failed', "The payment didn't go through: Invalid code Check the number and network and try again, or take cash."]);
    assert.equal((await MomoPayment.findOne({ reference: lastReference(other) }))!.state, 'failed');
    assert.equal((await riderView(yaw, other)).order.momoPending, false);
  } finally { nextCharge = 'pay_offline'; }
});

test('refused requests count; after three the rider takes cash; a request nobody approves stops holding up the rider', async () => {
  const order = await onTheWay(yaw, yawId);
  await codeCheck(yaw, order).expect(200);
  nextCharge = 'failed';
  try {
    const refused = (await ask(yaw, order).expect(200)).body;
    assert.deepEqual([refused.state, refused.message], ['failed', "The payment didn't go through: Not enough money in the wallet Check the number and network and try again, or take cash."]);
    assert.equal((await notices(ama, '/api/notifications', /^Approve the payment on your phone$/)).filter((row) => row.message.includes(`#${order.number}`)).length, 0, 'nothing to approve: the customer is not told');
    await ask(yaw, order).expect(200);
  } finally { nextCharge = 'pay_offline'; }
  assert.equal((await riderView(yaw, order)).order.momoTriesLeft, 1);
  await ask(yaw, order).expect(200);
  assert.equal((await riderCancel(yaw, order).expect(200)).body.state, 'cancelled');
  assert.match((await ask(yaw, order).expect(409)).body.message, /3 payment requests were already sent/);
  assert.equal((await riderView(yaw, order)).order.momoTriesLeft, 0);
  await deliver(yaw, order, paidCash).expect(200);

  // Not approved within 10 minutes: released, and cash can be taken.
  const quiet = await onTheWay(efua, efuaId);
  await codeCheck(efua, quiet).expect(200);
  await ask(efua, quiet).expect(200);
  const reference = lastReference(quiet);
  assert.equal(await settlePayment(reference, new Date(Date.now() + DOOR_PROMPT_MS - 60_000)), 'pending');
  assert.equal(await settlePayment(reference, new Date(Date.now() + DOOR_PROMPT_MS + 1000)), 'failed');
  assert.equal((await MomoPayment.findOne({ reference }))!.note, 'Not approved within 10 minutes');
  await deliver(efua, quiet, paidCash).expect(200);
});

test('the rider cancels and takes cash; money approved later is flagged for a refund, never added', async () => {
  const order = await onTheWay(yaw, yawId);
  await codeCheck(yaw, order).expect(200);
  await ask(yaw, order).expect(200);
  const reference = lastReference(order);
  await riderCancel(efua, order).expect(404);
  assert.deepEqual((await riderCancel(yaw, order).expect(200)).body, { state: 'cancelled', message: 'Request cancelled. Take cash, or send a new request.' });
  assert.equal((await seen(order)).momo.pending, false);
  await deliver(yaw, order, paidCash).expect(200);

  paystackSays(reference, { status: 'success' });
  await webhook(charged(reference)).expect(200);
  const saved = (await Order.findById(order.id))!;
  assert.deepEqual([saved.payment!.method, saved.payment!.provider], ['cash', undefined], 'the cash payment stays');
  assert.equal((await MomoPayment.findOne({ reference }))!.state, 'paid-twice');
  const refund = await notices(admin, '/api/admin/notifications', /Mobile money to refund/);
  assert.equal(refund.length, 1);
  assert.match(refund[0]!.message, new RegExp(reference));

  // Cancelling when the customer had already approved records the payment instead.
  const approved = await onTheWay(yaw, yawId);
  await codeCheck(yaw, approved).expect(200);
  await ask(yaw, approved).expect(200);
  paystackSays(lastReference(approved), { status: 'success' });
  assert.equal((await riderCancel(yaw, approved).expect(200)).body.state, 'paid');
  assert.equal((await Order.findById(approved.id))!.status, 'Delivered');
});

test("Paystack's answer must be what GreenFarm asked for, and must come from Paystack", async () => {
  const order = await onTheWay(yaw, yawId);
  await codeCheck(yaw, order).expect(200);
  await ask(yaw, order).expect(200);
  const reference = lastReference(order);
  // A notice saying "success" proves nothing by itself: Paystack still says the payment isn't finished.
  await webhook(charged(reference)).expect(200);
  assert.equal((await Order.findById(order.id))!.isPaid, false);
  paystackSays(reference, { status: 'success', amount: 100 });
  await webhook(charged(reference)).expect(200);
  assert.equal((await Order.findById(order.id))!.isPaid, false);
  assert.equal((await MomoPayment.findOne({ reference }))!.state, 'problem');
  assert.equal((await notices(admin, '/api/admin/notifications', /Mobile money payment to check/)).length, 1);
  await webhook({ event: 'charge.success', data: { reference: 'someone-elses' } }).expect(200);
  await webhook({ event: 'transfer.success', data: { reference } }).expect(200);
  const broken = '{not json';
  await request(app).post('/api/payments/paystack/webhook').set('Content-Type', 'application/json').set('x-paystack-signature', sign(broken)).send(broken).expect(400);
  assert.equal(wrongKeys, 0, 'every call to Paystack carried the secret key');
});

test('a new rider checks the code again; a paid order cannot be cancelled; the office cannot turn it into cash', async () => {
  const order = await onTheWay(yaw, yawId);
  await codeCheck(yaw, order).expect(200);
  const reassigned = (await admin.patch(`/api/admin/orders/${order.id}/partner`).set(header).send({ partnerId: efuaId }).expect(200)).body.order;
  const moved = { ...order, delivery: reassigned.assignment as string, otp: (await ama.get(`/api/orders/${order.id}`).expect(200)).body.order.deliveryOtp as string };
  assert.notEqual(moved.otp, order.otp, 'Yaw was out with it, so his code is gone (services/trips.ts, renewCode)');
  await ask(yaw, order).expect(404); // Yaw's old delivery is closed
  for (const status of ['Accepted', 'Picked Up', 'On The Way']) await efua.patch(`/api/delivery/deliveries/${moved.delivery}/status`).set(header).send({ status }).expect(200);
  assert.match((await ask(efua, moved).expect(409)).body.message, /code first/, 'a new rider checks the code again');
  await codeCheck(efua, { ...moved, otp: order.otp }).expect(400);
  await codeCheck(efua, moved).expect(200);
  await ask(efua, moved).expect(200);
  assert.equal(String((await MomoPayment.findOne({ reference: lastReference(order) }))!.partner), efuaId);
  // Staff can't complete it without the code while the request waits.
  assert.match((await admin.post(`/api/admin/orders/${order.id}/complete`).set(header).send({ ...paidCash, reason: 'Phone is dead' }).expect(409)).body.message, /waiting for the customer to approve/);
  paystackSays(lastReference(order), { status: 'success' });
  await webhook(charged(lastReference(order))).expect(200);
  assert.equal((await notices(efua, '/api/delivery/notifications', new RegExp(`#${order.number} is paid`))).length, 1, 'the rider who has it now');
  assert.equal((await notices(yaw, '/api/delivery/notifications', new RegExp(`#${order.number} is paid`))).length, 0);
  assert.match((await admin.patch(`/api/admin/orders/${order.id}/status`).set(header).send({ status: 'Cancelled', reason: 'Test' }).expect(409)).body.message, /already|can't|cannot/i);
  assert.match((await admin.patch(`/api/admin/delivery/mobile-money/${order.id}`).set(header).send({ result: 'cash', note: 'Rider says cash' }).expect(409)).body.message, /Paystack confirmed/);
});

test('cash after the code: the rider finishes without typing the code again', async () => {
  const order = await onTheWay(yaw, yawId);
  await codeCheck(yaw, order).expect(200);
  const before = await held(yaw);
  const done = (await yaw.post(`/api/delivery/deliveries/${order.delivery}/deliver`).set(header).send(paidCash).expect(200)).body;
  assert.equal(done.delivery.status, 'Delivered');
  const saved = (await Order.findById(order.id))!;
  assert.deepEqual([saved.status, saved.isPaid, saved.payment!.method, saved.payment!.itemsChecked], ['Delivered', true, 'cash', true]);
  assert.equal(await held(yaw), Math.round((before + order.total) * 100) / 100, 'the rider holds the cash');
  await ask(yaw, order).expect(404); // the delivery is closed
  const other = await onTheWay(yaw, yawId);
  await yaw.post(`/api/delivery/deliveries/${other.delivery}/deliver`).set(header).send(paidCash).expect(400);
  await deliver(yaw, other, paidCash).expect(200);
});

test('a payment started on the order page before the change is still checked and recorded', async () => {
  const order = await onTheWay(yaw, yawId);
  const reference = `GF-${order.number}-ABCDEF0123`;
  const saved = (await Order.findById(order.id))!;
  await MomoPayment.create({ order: order.id, user: saved.user, number: String(order.number), amount: order.total, pesewas: Math.round(order.total * 100),
    reference, partner: yawId, authorizationUrl: `https://checkout.paystack.test/${reference}` });
  transactions.set(reference, { status: 'success', amount: Math.round(order.total * 100), currency: 'GHS', id: 999 });
  assert.equal((await riderView(yaw, order)).order.momoRequest.network, '', 'an order-page payment: no number or network');
  await webhook(charged(reference)).expect(200);
  assert.deepEqual([(await Order.findById(order.id))!.status, (await Order.findById(order.id))!.isPaid], ['Out for Delivery', true], 'paid, not delivered without the code');
  const checked = (await codeCheck(yaw, order).expect(200)).body;
  assert.deepEqual([checked.message, checked.delivery.status], ['Right customer. Already paid by mobile money: hand over the items.', 'Delivered']);
  // An old unfinished one still stops holding up the rider after 15 minutes.
  const old = await onTheWay(efua, efuaId);
  const oldRef = `GF-${old.number}-ABCDEF0124`;
  await MomoPayment.create({ order: old.id, user: saved.user, number: String(old.number), amount: old.total, pesewas: Math.round(old.total * 100), reference: oldRef, partner: efuaId });
  transactions.set(oldRef, { status: 'abandoned', amount: Math.round(old.total * 100), currency: 'GHS', id: 998 });
  assert.equal(await settlePayment(oldRef, new Date(Date.now() + UNFINISHED_AFTER_MS + 1000)), 'failed');
});

test('the code check is locked after 5 wrong codes, even for the right one', async () => {
  const order = await onTheWay(yaw, yawId);
  const wrong = order.otp === '111111' ? '222222' : '111111';
  for (let attempt = 0; attempt < 5; attempt++) await codeCheck(yaw, order, { otp: wrong }).expect(400);
  assert.match((await codeCheck(yaw, order).expect(429)).body.message, /Too many wrong codes/);
  assert.match((await deliver(yaw, order, paidCash).expect(429)).body.message, /Too many wrong codes/, 'the same limit as finishing a delivery');
  assert.equal((await riderView(yaw, order)).order.codeChecked, false);
});

test('when Paystack is down the rider is told to take cash, and nothing holds them up', async () => {
  const order = await onTheWay(yaw, yawId);
  await codeCheck(yaw, order).expect(200);
  paystackDown = true;
  try {
    assert.match((await ask(yaw, order).expect(502)).body.message, /pay in cash/);
  } finally { paystackDown = false; }
  assert.equal((await seen(order)).momo.pending, false);
  await deliver(yaw, order, paidCash).expect(200);
});

// Last: it replaces the Paystack settings for this test process.
test('without a Paystack key: cash (or GreenFarm\'s own number) as before, and still nothing paid on the order page', async () => {
  const order = await onTheWay(yaw, yawId);
  await codeCheck(yaw, order).expect(200);
  const plain = createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin, paystack: null });
  const customer = browser(plain);
  await customer.post('/api/auth/login').set(header).send({ email: 'ama@example.com', password }).expect(200);
  assert.deepEqual((await customer.get(`/api/orders/${order.id}`).expect(200)).body.order.momo, { online: false, pending: false, request: null });
  await customer.post(`/api/orders/${order.id}/momo`).set(header).send({}).expect(410);
  assert.equal((await customer.get('/api/orders/pricing').expect(200)).body.payments.mobileMoney, false);
  assert.equal((await riderView(yaw, order)).order.momoOnline, false);
  assert.match((await ask(yaw, order).expect(503)).body.message, /isn't set up/);
  const body = JSON.stringify(charged('GF-00000000-0000000000'));
  await request(plain).post('/api/payments/paystack/webhook').set('Content-Type', 'application/json').set('x-paystack-signature', sign(body)).send(body).expect(401);
});
