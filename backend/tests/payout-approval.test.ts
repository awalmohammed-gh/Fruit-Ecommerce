/**
 * The second approval for money leaving GreenFarm (security audit GF-05), against an in-memory MongoDB and a small fake
 * Paystack: no real key and no real money.
 * Covers: a staff member's payment waits, can't be recorded as paid or sent, and is approved by the Super Admin or
 * another finance administrator, never the one who started it, whose email and time are kept; the Super Admin's own
 * payments don't wait; a waiting Paystack payment is never sent or cancelled by a check, and is sent once approved; a
 * staff refund charged to the seller waits, then is charged or paid by GreenFarm instead; the badges; the weekly email.
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Notification from '../models/Notification.js';
import Order from '../models/Order.js';
import PlatformOperation, { type OperationAction } from '../models/PlatformOperation.js';
import Refund from '../models/Refund.js';
import SellerAdjustment from '../models/SellerAdjustment.js';
import SellerPayout from '../models/SellerPayout.js';
import SellerPayoutDetails from '../models/SellerPayoutDetails.js';
import Vendor from '../models/Vendor.js';
import { sendFinanceSummary, weekStart } from '../services/financeSummary.js';
import type { OutgoingEmail } from '../services/smtp.js';
import { browser } from './agent.js';
import { header, saveSettingsPage } from './partners.js';

const HOUR = 3_600_000, DAY = 24 * HOUR, SECRET = `sk_test_${randomBytes(12).toString('hex')}`;

// ---------- A fake Paystack that sends everything at once ----------
const transfers = new Map<string, { status: string; amount: number; currency: string; transfer_code: string }>();
const sent: unknown[] = [];
const fake = createServer((req, res) => {
  const answer = (status: number, body: object) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    if (req.headers.authorization !== `Bearer ${SECRET}`) return answer(401, { status: false });
    const body = raw ? JSON.parse(raw) : {};
    if (req.url === '/transferrecipient') return answer(201, { status: true, data: { recipient_code: 'RCP_lake' } });
    if (req.url === '/transfer') {
      sent.push(body);
      const transfer = { status: 'success', amount: body.amount, currency: 'GHS', transfer_code: 'TRF_lake' };
      transfers.set(body.reference, transfer);
      return answer(200, { status: true, data: { ...transfer, reference: body.reference } });
    }
    const found = transfers.get(decodeURIComponent((req.url ?? '').replace('/transfer/verify/', '')));
    return found ? answer(200, { status: true, data: found }) : answer(404, { status: false, message: 'Transfer not found' });
  });
});

type Agent = ReturnType<typeof browser>;
const outbox: OutgoingEmail[] = [];
const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
let app: ReturnType<typeof createApp>, admin: Agent, ama: Agent, kofi: Agent;
let database: MongoMemoryReplSet, lakeId: mongoose.Types.ObjectId;

async function operator(email: string) {
  const agent = browser(app), temporaryPassword = 'Temporary-pass-123';
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Finance Staff', email, temporaryPassword, permissions: ['finance:read', 'finance:write'] }).expect(201);
  await agent.post('/api/auth/admin/login').set(header).send({ email, password: temporaryPassword }).expect(200);
  await agent.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: 'Permanent-pass-456', confirmPassword: 'Permanent-pass-456' }).expect(200);
  return agent;
}
const post = (agent: Agent, path: string, body: object = {}) => agent.post(`/api/admin/finance/${path}`).set(header).send(body);
async function pay(agent: Agent, via = 'hand') {
  const { next, details } = (await admin.get(`/api/admin/finance/sellers/${lakeId}`).expect(200)).body;
  const answer = await post(agent, `sellers/${lakeId}/payouts`, { expected: next.amount, detailsAt: details.changedAt, via });
  assert.equal(answer.status, 201, answer.body.message);
  return answer.body;
}
const logged = (action: OperationAction) => PlatformOperation.find({ action }).lean();
const badges = async (agent: Agent) => (await agent.get('/api/admin/overview/badges').expect(200)).body.badges;

/** A delivered, paid order of Lake Farm: 2 avocados at 20, GreenFarm's percentage 1.60 each. */
async function order(number: string) {
  const { insertedId } = await Order.collection.insertOne({
    number, user: new mongoose.Types.ObjectId(), customer: { name: 'Abena', email: 'abena@example.com', phone: '' }, vendorId: lakeId, vendorSnapshot: { name: 'Lake Farm', slug: 'lake-farm' },
    items: [{ product: new mongoose.Types.ObjectId(), name: 'Avocado', image: 'avocado.jpg', unit: '1kg', price: 20, quantity: 2, commission: 3.2 }],
    paymentMethod: 'cash', isPaid: true, paidAt: new Date(Date.now() - 72 * HOUR), status: 'Delivered', deliveryOtp: 'x', statusHistory: [],
    payment: { method: 'cash', amount: 44, at: new Date(Date.now() - 72 * HOUR), partner: new mongoose.Types.ObjectId(), itemsChecked: true, handIn: new mongoose.Types.ObjectId() },
    subtotal: 40, tax: 4, deliveryFee: 0, total: 44, commission: 3.2, payout: null, createdAt: new Date(), updatedAt: new Date(),
  } as never);
  return insertedId;
}
/** Records a refund of one avocado that the seller pays (18.40 from them: 20 less GreenFarm's 1.60). */
async function refund(agent: Agent, id: mongoose.Types.ObjectId) {
  const body = { order: String(id), items: [{ line: 0, quantity: 1 }], deliveryFee: false, paidBy: 'seller' };
  const { sums } = (await post(agent, 'refunds/sums', body).expect(200)).body;
  const answer = await post(agent, 'refunds', { ...body, method: 'cash', reason: 'One was bad', expected: sums.total, refunded: 0 });
  assert.equal(answer.status, 201, answer.body.message);
  return answer.body;
}

before(async () => {
  await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', resolve));
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_payout_approval_test'));
  app = createApp({
    jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin, origins: ['https://shop.greenfarm.test'], verifySignUps: false, marketplaceCheckout: true,
    email: { from: 'GreenFarm <orders@greenfarm.test>', transport: { name: 'memory', send: async (message: OutgoingEmail) => { outbox.push(message); } } },
    paystack: { secretKey: SECRET, apiUrl: `http://127.0.0.1:${(fake.address() as AddressInfo).port}` },
  });
  admin = browser(app);
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  [ama, kofi] = [await operator('ama@greenfarm.test'), await operator('kofi@greenfarm.test')];
  lakeId = (await Vendor.create({ name: 'Lake Farm', slug: 'lake-farm', status: 'approved' }))._id;
  await saveSettingsPage(admin, 'finance/settings', { taxEnabled: true, taxRate: 10, riderShare: 0, commissionStartsAt: null, payoutsOpen: true, holdDays: 2, paystackPayouts: true }).expect(200);
});
/** Every test starts with one order of Lake Farm ready to be paid (36.80 after GreenFarm's percentage) and a good account. */
beforeEach(async () => {
  transfers.clear(); sent.length = outbox.length = 0;
  await Promise.all([Order, SellerPayout, PlatformOperation, Notification, Refund, SellerAdjustment].map((model) => (model as typeof Order).collection.deleteMany({})));
  await mongoose.connection.collection('weekly_summaries').deleteMany({});
  await order('LAKE0001');
  await SellerPayoutDetails.updateOne({ _id: lakeId }, { $set: { method: 'mobile-money', provider: 'MTN MoMo', number: '0244000222', name: 'Lake Farm', branch: '', changedAt: new Date(Date.now() - 80 * HOUR), changedBy: new mongoose.Types.ObjectId() } }, { upsert: true });
});
after(async () => { await mongoose.disconnect(); await database?.stop(); fake.closeAllConnections(); fake.close(); });

test("a staff member's payment waits, and only someone else approves it", async () => {
  const started = await pay(ama);
  assert.match(started.message, /waits for approval/);
  assert.deepEqual([started.payout.waitsForApproval, started.payout.approvedBy], [true, null]);
  const id = started.payout._id;
  assert.equal(await Notification.countDocuments({ recipientAccount: 'admin', title: 'A payment to a seller waits for approval' }), 1, 'the Super Admin is told');
  assert.deepEqual((await badges(kofi)).approvals, { payouts: 1, refunds: 0 });

  assert.match((await post(ama, `payouts/${id}/paid`, { reference: 'MP123456' }).expect(409)).body.message, /waits for approval/, 'not paid before approval');
  assert.match((await post(ama, `payouts/${id}/approve`).expect(403)).body.message, /Another administrator/, 'never the one who started it');
  const approved = (await post(kofi, `payouts/${id}/approve`).expect(200)).body.payout;
  assert.deepEqual([approved.waitsForApproval, approved.approvedBy], [false, 'kofi@greenfarm.test']);
  assert.ok(Date.now() - Date.parse(approved.approvedAt) < 60_000);
  await post(kofi, `payouts/${id}/approve`).expect(200); // a second tap changes nothing
  const log = await logged('seller-payout-approved');
  assert.deepEqual(log.map((row) => [row.actorEmail, row.reason]), [['kofi@greenfarm.test', 'Started by ama@greenfarm.test']]);
  assert.match((await logged('seller-payout-started'))[0]!.reason!, /Waits for approval/);

  await post(ama, `payouts/${id}/paid`, { reference: 'MP123456' }).expect(200);
  const row = (await SellerPayout.findById(id).lean())!;
  assert.deepEqual([row.status, row.startedBy, row.approvedBy, row.finishedBy], ['paid', 'ama@greenfarm.test', 'kofi@greenfarm.test', 'ama@greenfarm.test']);
  assert.match((await post(kofi, `payouts/${id}/approve`).expect(409)).body.message, /already marked as paid/);
  assert.deepEqual((await badges(admin)).approvals, { payouts: 0, refunds: 0 });
});

test("the Super Admin's own payment doesn't wait, and approves staff payments too", async () => {
  const own = (await pay(admin)).payout;
  assert.equal(own.waitsForApproval, false);
  assert.match((await post(admin, `payouts/${own._id}/approve`).expect(409)).body.message, /doesn't need approval/);
  await post(admin, `payouts/${own._id}/cancel`, { reason: 'Test' }).expect(200);
  const staff = (await pay(ama)).payout;
  assert.equal((await post(admin, `payouts/${staff._id}/approve`).expect(200)).body.payout.approvedBy, adminLogin.email);
});

test('a waiting Paystack payment is never sent or cancelled by a check, and goes once approved', async () => {
  const { payout } = await pay(ama, 'paystack');
  assert.equal(payout.waitsForApproval, true);
  // Long past the time after which a payment Paystack doesn't know counts as never sent.
  await SellerPayout.collection.updateOne({ _id: new mongoose.Types.ObjectId(String(payout._id)) }, { $set: { createdAt: new Date(Date.now() - DAY) } });
  await post(ama, `payouts/${payout._id}/check`).expect(200);
  assert.deepEqual([sent.length, (await SellerPayout.findById(payout._id).lean())!.status], [0, 'sending'], 'nothing sent, nothing cancelled');

  const approved = (await post(kofi, `payouts/${payout._id}/approve`).expect(200)).body;
  assert.equal(sent.length, 1, 'Paystack is asked once, after approval');
  assert.equal(approved.payout.status, 'paid', 'a day-old payment approved now is not taken as lost');
  assert.match(approved.message, /^Approved\. Paystack sent/);
});

test('staff can cancel a waiting payment, also one Paystack would send', async () => {
  const { payout } = await pay(ama, 'paystack');
  await post(ama, `payouts/${payout._id}/cancel`, { reason: 'Wrong amount' }).expect(200);
  assert.deepEqual([sent.length, (await SellerPayout.findById(payout._id).lean())!.status], [0, 'cancelled']);
  assert.match((await post(kofi, `payouts/${payout._id}/approve`).expect(409)).body.message, /cancelled/);
  await pay(ama); // the money is free to be paid again
});

test("a staff refund charged to the seller waits, then is charged, or GreenFarm pays", async () => {
  const first = await refund(ama, (await Order.findOne({ number: 'LAKE0001' }).lean())!._id);
  assert.match(first.message, /Taking GH₵18\.40 from the seller waits for approval/);
  assert.deepEqual(first.refund.sellerCharge, { amount: 18.4, state: 'waiting' });
  assert.equal(await SellerAdjustment.countDocuments(), 0, 'nothing taken from the seller yet');
  assert.deepEqual((await badges(kofi)).approvals, { payouts: 0, refunds: 1 });
  assert.equal((await ama.get('/api/admin/finance/refunds').expect(200)).body.waiting.length, 1);

  const id = first.refund._id;
  assert.match((await post(ama, `refunds/${id}/charge/approve`).expect(403)).body.message, /Another administrator/);
  await post(kofi, `refunds/${id}/charge/maybe`).expect(404);
  await post(kofi, `refunds/${id}/charge/approve`).expect(200);
  const charged = (await SellerAdjustment.find().lean());
  assert.deepEqual(charged.map((row) => [row.amount, row.by, String(row.refund)]), [[-18.4, 'kofi@greenfarm.test', id]]);
  const done = (await Refund.findById(id).lean())!;
  assert.deepEqual([done.sellerCharge?.state, done.sellerCharge?.by, done.paidBy], ['approved', 'kofi@greenfarm.test', 'seller']);
  assert.match((await post(admin, `refunds/${id}/charge/decline`).expect(409)).body.message, /already decided/);

  const second = (await refund(ama, await order('LAKE0002'))).refund;
  await post(admin, `refunds/${second._id}/charge/decline`).expect(200);
  const declined = (await Refund.findById(second._id).lean())!;
  assert.deepEqual([declined.sellerCharge?.state, declined.sellerCharge?.by, declined.paidBy, declined.commission, declined.items[0]!.commission], ['declined', adminLogin.email, 'greenfarm', 0, 0],
    'reads as if GreenFarm paid from the start');
  assert.equal(await SellerAdjustment.countDocuments(), 1, 'nothing more taken from the seller');
  assert.deepEqual((await logged('seller-charge-approved')).length + (await logged('seller-charge-declined')).length, 2);
});

test("the Super Admin's refund is charged to the seller at once, as before", async () => {
  const { refund: saved } = await refund(admin, (await Order.findOne({ number: 'LAKE0001' }).lean())!._id);
  assert.equal(saved.sellerCharge, undefined);
  assert.deepEqual((await SellerAdjustment.find().lean()).map((row) => row.amount), [-18.4]);
  assert.match((await post(kofi, `refunds/${saved._id}/charge/approve`).expect(409)).body.message, /doesn't wait/);
});

test('the weekly summary goes to the Super Admin once a week, naming who did what', async () => {
  const { payout } = await pay(ama);
  await post(kofi, `payouts/${payout._id}/approve`).expect(200);
  await refund(ama, await order('LAKE0002'));
  outbox.length = 0;
  const nextWeek = new Date(weekStart(new Date()).getTime() + 7 * DAY + HOUR);
  assert.equal(await sendFinanceSummary(nextWeek), 1);
  assert.equal(await sendFinanceSummary(nextWeek), 0, 'once per week, however often the sweep runs');
  assert.equal(outbox.length, 1);
  const [mail] = outbox;
  assert.equal(mail!.to, adminLogin.email);
  assert.match(mail!.text, /GH₵36\.80 to Lake Farm, started by ama@greenfarm\.test, approved by kofi@greenfarm\.test, still being sent/);
  assert.match(mail!.text, /order #LAKE0002, recorded by ama@greenfarm\.test, GH₵18\.40 for the seller STILL WAITS FOR APPROVAL/);
  assert.match(mail!.text, /Waiting for approval now: 0 payments to sellers and 1 refund charge/);
  assert.equal(await Notification.countDocuments({ recipientAccount: 'admin', title: 'Weekly money summary sent' }), 1);
  assert.equal(await sendFinanceSummary(new Date(nextWeek.getTime() + 7 * DAY)), 1, 'the week after is its own');
});
