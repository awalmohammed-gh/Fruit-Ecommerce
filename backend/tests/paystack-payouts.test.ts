/**
 * Paying a seller through Paystack (services/paystackTransfers.ts, controllers/financeController.ts). Paystack is a small
 * fake server here: no real key and no real money.
 * Covers: off until the Super Admin turns it on; never a bank account or one changed in the last 48 hours; the exact
 * amount to the saved account, once, also when pressed twice; paid only on Paystack's own word, checked again after a
 * signed notice; no answer never read as "not sent"; refused, failed and returned money ready to be paid again; the code
 * Paystack may ask for; staff unable to finish it by hand; a different amount or a late success brought to staff.
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Notification from '../models/Notification.js';
import Order from '../models/Order.js';
import PlatformOperation from '../models/PlatformOperation.js';
import SellerPayout from '../models/SellerPayout.js';
import SellerPayoutDetails from '../models/SellerPayoutDetails.js';
import Vendor from '../models/Vendor.js';
import VendorMembership from '../models/VendorMembership.js';
import type { OutgoingEmail } from '../services/smtp.js';
import { browser } from './agent.js';
import { header, saveSettingsPage } from './partners.js';

const HOUR = 3_600_000, SECRET = `sk_test_${randomBytes(12).toString('hex')}`;

// ---------- A fake Paystack ----------
interface FakeTransfer { status: string; amount: number; currency: string; transfer_code: string; gateway_response?: string }
const transfers = new Map<string, FakeTransfer>();
const asked: { recipients: Record<string, unknown>[]; transfers: Record<string, unknown>[] } = { recipients: [], transfers: [] };
/** What Paystack does with the next transfer. "lost": it never arrives; "silent": it arrives, and no answer comes back. */
let next = 'success', down = false, badRecipient = false;
const fake = createServer((req, res) => {
  const answer = (status: number, body: object) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    if (req.headers.authorization !== `Bearer ${SECRET}`) return answer(401, { status: false, message: 'Invalid key' });
    if (down) return answer(503, { status: false, message: 'Down' });
    const body = raw ? JSON.parse(raw) : {};
    if (req.url === '/transferrecipient') {
      asked.recipients.push(body);
      return badRecipient ? answer(400, { status: false, message: 'Account details are invalid' }) : answer(201, { status: true, data: { recipient_code: 'RCP_lake' } });
    }
    if (req.url === '/transfer') {
      asked.transfers.push(body);
      if (next === 'poor') return answer(400, { status: false, message: 'Your balance is not enough to fulfil this request' });
      if (next === 'lost') return answer(502, {});
      if (transfers.has(body.reference)) return answer(400, { status: false, message: 'Reference already used' });
      const transfer = { status: next === 'silent' ? 'pending' : next, amount: body.amount, currency: 'GHS', transfer_code: 'TRF_lake' };
      transfers.set(body.reference, transfer);
      return next === 'silent' ? answer(502, {}) : answer(200, { status: true, data: { ...transfer, reference: body.reference } });
    }
    if (req.url === '/transfer/finalize_transfer') {
      if (body.otp !== '123456') return answer(400, { status: false, message: 'Token is invalid' });
      for (const transfer of transfers.values()) if (transfer.status === 'otp') transfer.status = 'success';
      return answer(200, { status: true, message: 'Transfer has been queued' });
    }
    const found = transfers.get(decodeURIComponent((req.url ?? '').replace('/transfer/verify/', '')));
    return found ? answer(200, { status: true, data: found }) : answer(404, { status: false, message: 'Transfer not found' });
  });
});

const outbox: OutgoingEmail[] = [];
const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' }, password = 'Test-password-123';
let app: ReturnType<typeof createApp>, admin: ReturnType<typeof browser>, owner: ReturnType<typeof browser>;
let database: MongoMemoryReplSet, lakeId: mongoose.Types.ObjectId;

const settings = (change: object = {}) => saveSettingsPage(admin, 'finance/settings', { taxEnabled: true, taxRate: 10, riderShare: 0, commissionStartsAt: null, payoutsOpen: true, holdDays: 2, paystackPayouts: true, ...change });
const account = (change: object = {}) => SellerPayoutDetails.updateOne({ _id: lakeId },
  { $set: { method: 'mobile-money', provider: 'MTN MoMo', number: '0244000222', name: 'Lake Farm', branch: '', changedAt: new Date(Date.now() - 80 * HOUR), changedBy: new mongoose.Types.ObjectId(), ...change } }, { upsert: true });
const money = async () => (await admin.get(`/api/admin/finance/sellers/${lakeId}`).expect(200)).body;
async function pay(via: unknown = 'paystack', agent = admin) {
  const { next: due, details } = await money();
  return agent.post(`/api/admin/finance/sellers/${lakeId}/payouts`).set(header).send({ expected: due.amount, detailsAt: details.changedAt, via });
}
const act = (id: string, what: string, body: object = {}) => admin.post(`/api/admin/finance/payouts/${id}/${what}`).set(header).send(body);
const notice = (event: string, reference: string, secret = SECRET) => {
  const body = JSON.stringify({ event, data: { reference, status: 'success', amount: 1 } });
  return request(app).post('/api/payments/paystack/webhook').set('Content-Type', 'application/json').set('x-paystack-signature', createHmac('sha512', secret).update(body).digest('hex')).send(body);
};
const refOf = (payout: { _id: string }) => `gf-pay-${payout._id}`;
const state = async (id: string) => { const row = await SellerPayout.findById(id).lean(); return row!.status; };
const alerts = (title: string) => Notification.countDocuments({ recipientAccount: 'admin', title });
const until = async (check: () => unknown) => {
  for (const end = Date.now() + 5000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 25))) if (await check()) return;
  assert.fail('It did not happen in time');
};

before(async () => {
  await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', resolve));
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_paystack_payouts_test'));
  app = createApp({
    jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin, origins: ['https://shop.greenfarm.test'], verifySignUps: false, marketplaceCheckout: true,
    email: { from: 'GreenFarm <orders@greenfarm.test>', transport: { name: 'memory', send: async (message: OutgoingEmail) => { outbox.push(message); } } },
    paystack: { secretKey: SECRET, apiUrl: `http://127.0.0.1:${(fake.address() as AddressInfo).port}` },
  });
  [admin, owner] = [browser(app), browser(app)];
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  lakeId = (await Vendor.create({ name: 'Lake Farm', slug: 'lake-farm', status: 'approved' }))._id;
  const { user } = (await owner.post('/api/auth/register').set(header).send({ fullName: 'Esi Lake', email: 'esi@example.com', password }).expect(201)).body;
  await VendorMembership.create({ vendorId: lakeId, userId: user._id, role: 'owner', status: 'active' });
  await Vendor.collection.updateOne({ _id: lakeId }, { $set: { ownerId: new mongoose.Types.ObjectId(String(user._id)) } });
});
/** Every test starts with one order of 100.50 ready, a good account, and a Paystack that works. */
beforeEach(async () => {
  [next, down, badRecipient] = ['success', false, false];
  transfers.clear(); outbox.length = asked.recipients.length = asked.transfers.length = 0;
  await Promise.all([Order.collection.deleteMany({}), SellerPayout.collection.deleteMany({}), PlatformOperation.collection.deleteMany({}), Notification.collection.deleteMany({})]);
  await Order.collection.insertOne({
    number: 'LAKE0001', user: new mongoose.Types.ObjectId(), vendorId: lakeId, status: 'Delivered', isPaid: true,
    paidAt: new Date(Date.now() - 72 * HOUR), subtotal: 110, commission: 9.5, items: [], createdAt: new Date(), updatedAt: new Date(),
  } as never);
  await account();
});
after(async () => { await mongoose.disconnect(); await database?.stop(); fake.closeAllConnections(); fake.close(); });

test('off until the Super Admin turns it on, and never for a bank or a new account', async () => {
  await settings({ paystackPayouts: undefined }).expect(200);
  assert.equal((await money()).paystack, null);
  assert.match((await pay()).body.message, /is off/);
  await settings().expect(200);
  // An older open page that doesn't know the switch leaves it as it is.
  assert.equal((await settings({ paystackPayouts: undefined, holdDays: 1 }).expect(200)).body.settings.paystackPayouts, true);
  await settings({ paystackPayouts: 'yes' }).expect(400);
  assert.deepEqual((await money()).paystack, { whyNot: null, test: true });
  for (const [change, why] of [[{ method: 'bank', provider: 'GCB Bank' }, /by hand/], [{ provider: 'Other Money' }, /by hand/], [{ changedAt: new Date(Date.now() - 47 * HOUR) }, /last 48 hours/]] as const) {
    await account(change);
    const { paystack } = await money();
    assert.match(paystack.whyNot, why);
    const refused = await pay();
    assert.deepEqual([refused.status, refused.body.message], [409, paystack.whyNot]);
  }
  await account();
  assert.equal((await pay('someone')).status, 400);
  assert.deepEqual([asked.recipients.length, asked.transfers.length, await SellerPayout.countDocuments()], [0, 0, 0]);
});

test('sends the exact amount to the saved account once, and only then says paid', async () => {
  const [first, second] = await Promise.all([pay(), pay()]);
  assert.deepEqual([first.status, second.status].sort(), [201, 409]);
  const { payout } = (first.status === 201 ? first : second).body;
  assert.deepEqual([payout.status, payout.via, payout.reference, payout.finishedBy], ['paid', 'paystack', refOf(payout), 'Paystack']);
  assert.deepEqual(asked.recipients, [{ type: 'mobile_money', name: 'Lake Farm', account_number: '0244000222', bank_code: 'MTN', currency: 'GHS' }]);
  assert.deepEqual(asked.transfers, [{ source: 'balance', amount: 10050, currency: 'GHS', recipient: 'RCP_lake', reference: refOf(payout), reason: 'GreenFarm payment for your sales' }]);
  assert.equal((await money()).next.amount, 0);
  await until(() => outbox.some((mail) => mail.to === 'esi@example.com' && /paid you/.test(mail.subject)));
  // Notices that arrive again change nothing and tell nobody again.
  await notice('transfer.success', refOf(payout)).expect(200);
  await act(payout._id, 'check').expect(200);
  assert.deepEqual((await PlatformOperation.find().sort({ createdAt: 1 }).lean()).map((row) => row.action), ['seller-payout-started', 'seller-payout-paid']);
  assert.equal(outbox.length, 1);
});

test('while Paystack is sending, nobody can finish or cancel it by hand, and a signed notice finishes it', async () => {
  next = 'pending';
  const { payout } = (await pay()).body;
  assert.equal(payout.status, 'sending');
  assert.match((await act(payout._id, 'paid', { reference: 'HAND12345' }).expect(409)).body.message, /Paystack is sending/);
  assert.match((await act(payout._id, 'cancel', { reason: 'I think it failed' }).expect(409)).body.message, /Paystack is sending/);
  assert.equal((await pay('hand')).status, 409);
  await notice('transfer.success', refOf(payout), 'sk_test_wrong').expect(401);
  // The notice says "success", but Paystack itself still says pending.
  await notice('transfer.success', refOf(payout)).expect(200);
  assert.equal(await state(payout._id), 'sending');
  transfers.get(refOf(payout))!.status = 'success';
  await Promise.all([notice('transfer.success', refOf(payout)), act(payout._id, 'check')]);
  assert.equal(await state(payout._id), 'paid');
  assert.equal(await PlatformOperation.countDocuments({ action: 'seller-payout-paid' }), 1);
  await until(() => outbox.length === 1); // sent in the background: it must not land in the next test
  await notice('transfer.success', 'gf-pay-000000000000000000000000').expect(200); // not ours: ignored
});

test('refused before any money moved: the orders are ready again and staff see why', async () => {
  next = 'poor';
  const poor = (await pay()).body;
  assert.equal(poor.payout.status, 'cancelled');
  assert.match(poor.message, /balance is not enough/);
  badRecipient = true;
  assert.match((await pay()).body.message, /Account details are invalid/);
  down = true;
  assert.equal((await pay()).body.payout.status, 'cancelled');
  assert.equal(asked.transfers.length, 1, 'no money was asked for without an account Paystack accepts');
  assert.equal((await money()).next.amount, 100.5);
  assert.equal(await alerts('A payment to a seller did not go through'), 3);
  assert.equal(outbox.length, 0, 'the seller was never told they were paid');
});

test('no answer is never read as "not sent"', async () => {
  next = 'silent'; // Paystack has it, but its answer never came
  const { payout } = (await pay()).body;
  assert.equal(payout.status, 'sending');
  down = true;
  assert.equal((await act(payout._id, 'check').expect(502)).body.message, "Paystack can't be reached right now. Try again in a minute.");
  assert.equal((await money()).next.amount, 0, 'the orders stay locked');
  down = false;
  transfers.get(refOf(payout))!.status = 'success';
  assert.equal((await act(payout._id, 'check').expect(200)).body.payout.status, 'paid');
  await until(() => outbox.length === 1);
});

test('a payment Paystack never received is freed only after ten minutes', async () => {
  next = 'lost';
  const { payout } = (await pay()).body;
  assert.equal(payout.status, 'sending');
  assert.equal((await act(payout._id, 'check').expect(200)).body.payout.status, 'sending');
  const age = (minutes: number, extra: object = {}) => SellerPayout.collection.updateOne({ _id: new mongoose.Types.ObjectId(String(payout._id)) }, { $set: { createdAt: new Date(Date.now() - minutes * 60_000), ...extra } });
  // Known to Paystack once: never freed because it doesn't find it now.
  await age(11, { transferCode: 'TRF_lake' });
  assert.equal((await act(payout._id, 'check').expect(200)).body.payout.status, 'sending');
  await SellerPayout.collection.updateOne({}, { $unset: { transferCode: 1 } });
  assert.equal((await act(payout._id, 'check').expect(200)).body.payout.status, 'cancelled');
  assert.equal((await money()).next.amount, 100.5);
});

test('money that comes back after it was paid can be paid again, and the seller is told', async () => {
  const { payout } = (await pay()).body;
  await until(() => outbox.length === 1);
  Object.assign(transfers.get(refOf(payout))!, { status: 'reversed', gateway_response: 'Wallet is closed' });
  await notice('transfer.reversed', refOf(payout)).expect(200);
  await notice('transfer.reversed', refOf(payout)).expect(200);
  assert.equal(await state(payout._id), 'cancelled');
  await until(() => outbox.some((mail) => /came back/.test(mail.subject)));
  assert.deepEqual([(await money()).next.amount, await alerts('A payment to a seller did not go through'), outbox.length], [100.5, 1, 2]);
  const again = (await pay()).body.payout;
  assert.deepEqual([again.status, again._id === payout._id], ['paid', false]);
});

test("the code Paystack sends to the business's phone", async () => {
  next = 'otp';
  const { payout } = (await pay()).body;
  assert.deepEqual([payout.status, payout.needsCode], ['sending', true]);
  await act(payout._id, 'code', { code: '12 34' }).expect(400);
  await act(payout._id, 'code', { code: { $ne: '' } }).expect(400);
  assert.match((await act(payout._id, 'code', { code: '999999' }).expect(400)).body.message, /didn't accept this code/);
  assert.equal(await state(payout._id), 'sending');
  assert.equal((await act(payout._id, 'code', { code: '123456' }).expect(200)).body.payout.status, 'paid');
  await act(payout._id, 'code', { code: '123456' }).expect(409);
});

test('a different amount, or money sent after all, is brought to staff and never guessed', async () => {
  next = 'pending';
  const { payout } = (await pay()).body;
  Object.assign(transfers.get(refOf(payout))!, { status: 'success', amount: 1 });
  await notice('transfer.success', refOf(payout)).expect(200);
  assert.deepEqual([await state(payout._id), await alerts('A payment to a seller needs checking')], ['sending', 1]);
  Object.assign(transfers.get(refOf(payout))!, { status: 'failed', amount: 10050 });
  await notice('transfer.failed', refOf(payout)).expect(200);
  assert.equal(await state(payout._id), 'cancelled');
  transfers.get(refOf(payout))!.status = 'success'; // sent again from Paystack's own dashboard
  await notice('transfer.success', refOf(payout)).expect(200);
  assert.deepEqual([await state(payout._id), await alerts('A cancelled payment was sent after all')], ['cancelled', 1]);
});

test('sellers and visitors reach none of it, and paying by hand works as before', async () => {
  const { payout } = (await pay('hand')).body;
  assert.deepEqual([payout.status, payout.via, asked.transfers.length], ['sending', 'hand', 0]);
  for (const what of ['check', 'code']) {
    await owner.post(`/api/admin/finance/payouts/${payout._id}/${what}`).set(header).send({ code: '123456' }).expect(401);
    await act(payout._id, what, { code: '123456' }).expect(404); // not one of Paystack's
  }
  assert.equal((await act(payout._id, 'paid', { reference: 'HAND12345' }).expect(200)).body.payout.status, 'paid');
  const seen = JSON.stringify((await owner.get('/api/vendors/lake-farm/earnings').expect(200)).body);
  assert.deepEqual([seen.includes('0244000222'), seen.includes('transferCode'), seen.includes('owner@greenfarm.test')], [false, false, false]);
});
