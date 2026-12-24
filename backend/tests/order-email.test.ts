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
import { becomePartner, header, paidCash, paidMomo, saveSettingsPage } from './partners.js';
import { cancelUnconfirmedOrders, transaction } from '../services/orders.js';
import { queueOrderEmail } from '../services/orderEmails.js';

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
const rider = browser(app);
const product = { description: 'Fresh from the farm', image: 'https://example.com/item.png', unit: '1kg', category: 'fruits-vegetables', isOrganic: false };
const address = { label: 'Home', fullName: 'Ama <b>Owusu</b>', phone: '0241234567', addressLine1: '4 Oxford Street', landmark: 'Near the blue gate', city: 'Osu', region: 'Greater Accra' };
let database: MongoMemoryReplSet;
let mango: string;
let pepper: string;
let scarce: string;
let amaAddress: string;
let riderId: string;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_order_email_test'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  mango = (await admin.post('/api/products').set(header).send({ ...product, name: 'Mango & Co', price: 20, stock: 100 }).expect(201)).body.product._id;
  pepper = (await admin.post('/api/products').set(header).send({ ...product, name: 'Pepper', unit: '500g', price: 7.5, stock: 100 }).expect(201)).body.product._id;
  scarce = (await admin.post('/api/products').set(header).send({ ...product, name: 'Truffle', price: 90, stock: 1 }).expect(201)).body.product._id;
  await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.com', password: 'Test-password-123' }).expect(201);
  amaAddress = (await ama.post('/api/addresses').set(header).send(address).expect(201)).body.addresses[0]._id;
  riderId = await becomePartner(admin, rider, 'yaw@example.com', 'Yaw Rider');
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
  assert.match(message!.text, /Delivery: GH₵46\.00/);
  assert.match(message!.text, new RegExp(`Total: GH₵${order.total.toFixed(2)}`));
  assert.match(message!.text, /pay on delivery/);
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

// ---------- Updates when the order changes ----------

/** Places an order and waits for its receipt, then empties the outbox, so a test sees only the updates. */
async function placed() {
  const { order } = (await place([{ productId: pepper, quantity: 2 }]).expect(201)).body;
  await emails();
  outbox.length = 0;
  return order as { _id: string; number: string; total: number };
}
const setStatus = (orderId: string, status: string) => admin.patch(`/api/admin/orders/${orderId}/status`).set(header).send({ status });
async function assignToRider(orderId: string) {
  await admin.patch(`/api/admin/orders/${orderId}/partner`).set(header).send({ partnerId: riderId }).expect(200);
  const delivery = (await rider.get('/api/delivery/deliveries').expect(200)).body.deliveries.find((item: { order: { _id: string } }) => item.order._id === orderId);
  const step = (status: string) => rider.patch(`/api/delivery/deliveries/${delivery._id}/status`).set(header).send({ status }).expect(200);
  return { id: delivery._id as string, step };
}
const subjects = () => outbox.map((message) => message.subject);

test('confirmed, rider assigned, on its way and delivered each send one email; the steps in between send none', async () => {
  const order = await placed();
  await setStatus(order._id, 'Confirmed').expect(200);
  const [confirmed] = await emails();
  assert.equal(confirmed!.subject, `Your GreenFarm order #${order.number} is confirmed`);
  assert.equal(confirmed!.to, 'ama@example.com');
  assert.match(confirmed!.text, /^Hi Ama,/);
  assert.ok(confirmed!.text.includes(`https://shop.greenfarm.test/my-orders/${order._id}`));
  assert.match(confirmed!.html, /Track your order<\/a>/);
  assert.match(confirmed!.html, /turn off Order updates/);
  assert.doesNotMatch(confirmed!.text + confirmed!.html, /—/);

  const delivery = await assignToRider(order._id);
  const [, assigned] = await emails(2);
  assert.equal(assigned!.subject, `A rider has been assigned to your GreenFarm order #${order.number}`);
  assert.match(assigned!.text, new RegExp(`Yaw Rider \\(motorbike\\) will deliver your order #${order.number}\\.`));
  await delivery.step('Accepted');
  await quiet();
  assert.equal(outbox.length, 2, 'the rider accepting sends nothing');

  await delivery.step('Picked Up');
  const [, , onTheWay] = await emails(3);
  assert.equal(onTheWay!.subject, `Your GreenFarm order #${order.number} is on its way`);
  assert.match(onTheWay!.text, new RegExp(`have GH₵${order.total.toFixed(2)} ready`));
  assert.match(onTheWay!.text, /give the rider your delivery code from your order page, then pay\./);
  assert.doesNotMatch(onTheWay!.text, /request to your phone/, 'without Paystack, no mobile money request is promised');
  const otp = (await ama.get(`/api/orders/${order._id}`).expect(200)).body.order.deliveryOtp as string;
  assert.equal(onTheWay!.text.includes(otp) || onTheWay!.html.includes(otp), false, 'the delivery code itself is never emailed');

  await delivery.step('On The Way');
  await quiet();
  assert.equal(outbox.length, 3, '"On The Way" after "Picked Up" sends nothing more');

  await rider.post(`/api/delivery/deliveries/${delivery.id}/deliver`).set(header).send({ ...paidCash, otp }).expect(200);
  const [, , , delivered] = await emails(4);
  // Paid in cash: the delivered email is the payment receipt.
  assert.equal(delivered!.subject, `Your receipt for GreenFarm order #${order.number}`);
  assert.match(delivered!.text, new RegExp(`has been delivered, and we received your cash payment of GH₵${order.total.toFixed(2)}`));
  assert.match(delivered!.text, new RegExp(`Receipt number: R-${order.number}\nDate paid: .+\nPaid by: Cash\n`));
  assert.match(delivered!.text, new RegExp(`Total paid: GH₵${order.total.toFixed(2)}`));
  assert.match(delivered!.text, new RegExp(`/my-orders/${order._id}/receipt`));
  assert.match(delivered!.text, /\d x .+ \(.+\): GH₵/, 'the items are on it');
  await quiet();
  assert.equal(outbox.length, 4);
});

test('mobile money: no receipt until the office finds the money, then exactly one, even with order updates off', async () => {
  await saveSettingsPage(admin, 'delivery/payment-settings', { cashLimit: 1000, momoNetwork: 'mtn', momoNumber: '0244000111', momoName: 'GreenFarm Ltd' }).expect(200);
  const order = await placed();
  await setStatus(order._id, 'Confirmed').expect(200);
  const delivery = await assignToRider(order._id);
  for (const step of ['Accepted', 'Picked Up', 'On The Way']) await delivery.step(step);
  await emails(3);
  outbox.length = 0;
  const otp = (await ama.get(`/api/orders/${order._id}`).expect(200)).body.order.deliveryOtp as string;
  await rider.post(`/api/delivery/deliveries/${delivery.id}/deliver`).set(header).send({ ...paidMomo('778899001122'), otp }).expect(200);
  const [waiting] = await emails();
  assert.equal(waiting!.subject, `Your GreenFarm order #${order.number} was delivered`);
  assert.match(waiting!.text, /We are checking your mobile money payment of GH₵.+ when it is confirmed/);
  assert.doesNotMatch(waiting!.text, /we received|Receipt number/i);

  outbox.length = 0;
  const me = (await ama.get('/api/auth/me').expect(200)).body.user._id;
  const updates = (order: boolean) => ama.patch('/api/auth/preferences').set(header).set('X-Profile-Owner', me).send({ notifications: { order } }).expect(200);
  await updates(false);
  const check = (body: object) => admin.patch(`/api/admin/delivery/mobile-money/${order._id}`).set(header).send(body).expect(200);
  await check({ result: 'problem', note: 'Not there yet' });
  await check({ result: 'confirmed' });
  await check({ result: 'confirmed' });
  const [receipt] = await emails();
  assert.equal(receipt!.subject, `Your receipt for GreenFarm order #${order.number}`);
  assert.match(receipt!.text, /We received your mobile money payment/);
  assert.match(receipt!.text, /Paid by: Mobile money\nTransaction ID: 778899001122/);
  assert.doesNotMatch(receipt!.text, /Not there yet/, "the office's note stays private");
  await quiet();
  assert.equal(outbox.length, 1);
  await updates(true);
});

test("no rider free yet, and an order collected by the customer's own rider, each send one email", async () => {
  const order = await placed();
  await setStatus(order._id, 'Confirmed').expect(200);
  await emails();
  outbox.length = 0;
  await admin.post(`/api/admin/orders/${order._id}/no-rider`).set(header).send({ note: 'Riders are back <after> 4 pm.' }).expect(200);
  const [waiting] = await emails();
  assert.equal(waiting!.subject, `Your GreenFarm order #${order.number} is waiting for a rider`);
  assert.match(waiting!.text, /A note from GreenFarm: Riders are back <after> 4 pm\./);
  assert.match(waiting!.text, /send your own rider to collect the order/);
  assert.match(waiting!.html, /Riders are back &lt;after&gt; 4 pm\./, 'the note is escaped in the HTML');
  assert.match(waiting!.html, /Choose what to do<\/a>/);

  outbox.length = 0;
  await ama.put(`/api/orders/${order._id}/pickup`).set(header).send({ riderName: 'Kwame Boateng', riderPhone: '0207654321' }).expect(200);
  await quiet();
  assert.equal(outbox.length, 0, 'choosing their own rider sends the customer nothing: they did it');
  const code = (await ama.get(`/api/orders/${order._id}`).expect(200)).body.order.deliveryOtp as string;
  await admin.post(`/api/admin/orders/${order._id}/handover`).set(header).send({ code }).expect(200);
  const [collected] = await emails();
  assert.equal(collected!.subject, `Your receipt for GreenFarm order #${order.number}`);
  assert.match(collected!.text, /Paid by: Cash at the GreenFarm counter/);
  assert.match(collected!.text, new RegExp(`Your rider, Kwame Boateng, collected your order #${order.number} from GreenFarm, and we received your cash payment of GH₵${order.total.toFixed(2)}`));
  assert.equal(collected!.text.includes(code) || collected!.html.includes(code), false, 'the code itself is never emailed');
  await quiet();
  assert.equal(outbox.length, 1);
});

test('a failed delivery and each kind of cancellation say what happened', async () => {
  const failing = await placed();
  await setStatus(failing._id, 'Confirmed').expect(200);
  const delivery = await assignToRider(failing._id);
  await delivery.step('Accepted');
  await emails(2);
  outbox.length = 0;
  await rider.post(`/api/delivery/deliveries/${delivery.id}/fail`).set(header).send({ reason: 'Customer unreachable' }).expect(200);
  const [failed] = await emails();
  assert.equal(failed!.subject, `We couldn't deliver your GreenFarm order #${failing.number}`);
  assert.match(failed!.text, /arrange another delivery attempt/);

  outbox.length = 0;
  await setStatus(failing._id, 'Cancelled').expect(200);
  const [byGreenFarm] = await emails();
  assert.equal(byGreenFarm!.subject, `Your GreenFarm order #${failing.number} was cancelled`);
  assert.match(byGreenFarm!.text, /GreenFarm had to cancel your order/);
  assert.match(byGreenFarm!.text, /not been charged/);

  const mine = await placed();
  await ama.post(`/api/orders/${mine._id}/cancel`).set(header).expect(200);
  const [byCustomer] = await emails();
  assert.match(byCustomer!.text, new RegExp(`As you asked, your order #${mine.number} has been cancelled`));

  const forgotten = await placed();
  // Straight to the collection: Mongoose won't change createdAt.
  await Order.collection.updateOne({ _id: new mongoose.Types.ObjectId(forgotten._id) }, { $set: { createdAt: new Date(Date.now() - 25 * 3_600_000) } });
  assert.equal(await cancelUnconfirmedOrders(), 1);
  const [automatic] = await emails();
  assert.match(automatic!.text, new RegExp(`weren't able to confirm your order #${forgotten.number} within 24 hours`));
});

test('customers who turned off Order updates still get the receipt, but no updates', async () => {
  const me = (await ama.get('/api/auth/me').expect(200)).body.user._id;
  const preference = (on: boolean) => ama.patch('/api/auth/preferences').set(header).set('X-Profile-Owner', me).send({ notifications: { order: on } }).expect(200);
  await preference(false);
  try {
    const { order } = (await place([{ productId: pepper, quantity: 1 }]).expect(201)).body;
    await emails();
    assert.deepEqual(subjects(), [`We received your GreenFarm order #${order.number}`]);
    await setStatus(order._id, 'Confirmed').expect(200);
    await setStatus(order._id, 'Cancelled').expect(200);
    await quiet();
    assert.equal(outbox.length, 1);
  } finally {
    await preference(true);
  }
});

test('changes that are refused or rolled back send nothing', async () => {
  const order = await placed();
  await setStatus(order._id, 'Delivered').expect(400);
  await setStatus(order._id, 'Order Placed').expect(200);
  // Queued inside a transaction that then fails: never sent.
  await assert.rejects(transaction(async (session) => {
    const found = (await Order.findById(order._id).session(session))!;
    queueOrderEmail(found, 'Confirmed', session);
    throw new Error('something went wrong after the change');
  }));
  await quiet();
  assert.deepEqual(subjects(), []);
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
