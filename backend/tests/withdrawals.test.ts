/**
 * "Withdraw cash" (services/withdrawals.ts, middleware/ownerPassword.ts and their controllers).
 * Covers: only the owner, with their password, at most five wrong tries; only while paying sellers is open; only money
 * that is ready, never an amount from the browser; the smallest amount; the wait after the account changed; one request
 * at a time, also when pressed twice at once; a changed account ends it; staff pay it once or refuse it with a reason;
 * the owner is told by email each time; nobody sees another seller's request or the full account number.
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Notification from '../models/Notification.js';
import Order from '../models/Order.js';
import PlatformOperation from '../models/PlatformOperation.js';
import RateLimit from '../models/RateLimit.js';
import SellerAdjustment from '../models/SellerAdjustment.js';
import SellerPayout from '../models/SellerPayout.js';
import SellerPayoutDetails from '../models/SellerPayoutDetails.js';
import Vendor from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import VendorMembership from '../models/VendorMembership.js';
import type { OutgoingEmail } from '../services/smtp.js';
import { browser } from './agent.js';
import { header, saveSettingsPage } from './partners.js';

const HOUR = 3_600_000;
const outbox: OutgoingEmail[] = [];
const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' }, password = 'Test-password-123';
const app = createApp({
  jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin, origins: ['https://shop.greenfarm.test'],
  verifySignUps: false, email: { from: 'GreenFarm <orders@greenfarm.test>', transport: { name: 'memory', send: async (message: OutgoingEmail) => { outbox.push(message); } } }, marketplaceCheckout: true,
});
const admin = browser(app), owner = browser(app), manager = browser(app), stranger = browser(app);
type Agent = typeof admin;
let database: MongoMemoryReplSet, lakeId: mongoose.Types.ObjectId;

async function member(agent: Agent, fullName: string, email: string, vendorId: mongoose.Types.ObjectId, role: string) {
  const { user } = (await agent.post('/api/auth/register').set(header).send({ fullName, email, password }).expect(201)).body;
  await VendorMembership.create({ vendorId, userId: user._id, role, status: 'active' });
  // The owner is who emails go to; a business gets one when it is created, and it can't change afterwards.
  if (role === 'owner') await Vendor.collection.updateOne({ _id: vendorId }, { $set: { ownerId: new mongoose.Types.ObjectId(String(user._id)) } });
}
/** A delivered order whose money is ready: paid three days ago, and the waiting days are two. */
const readyOrder = (subtotal: number, commission: number) => Order.collection.insertOne({
  number: randomBytes(4).toString('hex').toUpperCase(), user: new mongoose.Types.ObjectId(), vendorId: lakeId, status: 'Delivered', isPaid: true,
  paidAt: new Date(Date.now() - 72 * HOUR), subtotal, commission, items: [], createdAt: new Date(), updatedAt: new Date(),
} as never);
const openPayments = (payoutsOpen: boolean) => saveSettingsPage(admin, 'finance/settings', { taxEnabled: true, taxRate: 10, riderShare: 0, commissionStartsAt: null, payoutsOpen, holdDays: 2 }).expect(200);
const saveAccount = (number = '0244000222') => owner.put('/api/vendors/lake-farm/payout-details').set(header).send({ method: 'mobile-money', network: 'mtn', number, name: 'Lake Farm', password });
/** Pretends the payment account was last changed `hours` ago. */
const accountAge = (hours: number) => SellerPayoutDetails.updateOne({ _id: lakeId }, { $set: { changedAt: new Date(Date.now() - hours * HOUR) } });
const ask = (expected: unknown, typed: unknown = password, agent = owner) => agent.post('/api/vendors/lake-farm/withdrawal').set(header).send({ expected, password: typed });
const shown = async (agent = owner) => (await agent.get('/api/vendors/lake-farm/earnings').expect(200)).body.withdrawal;
const money = async () => (await admin.get(`/api/admin/finance/sellers/${lakeId}`).expect(200)).body;
const refuse = (reason: string, agent = admin) => agent.post(`/api/admin/finance/sellers/${lakeId}/withdrawal/refuse`).set(header).send({ reason });
async function startPaying() {
  const { next, details } = await money();
  return (await admin.post(`/api/admin/finance/sellers/${lakeId}/payouts`).set(header).send({ expected: next.amount, detailsAt: details.changedAt }).expect(201)).body.payout;
}
const until = async (check: () => unknown) => {
  for (const end = Date.now() + 5000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 25))) if (await check()) return;
  assert.fail('It did not happen in time');
};

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_withdrawals_test'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  lakeId = (await Vendor.create({ name: 'Lake Farm', slug: 'lake-farm', status: 'approved' }))._id;
  const hillId = (await Vendor.create({ name: 'Hill Farm', slug: 'hill-farm', status: 'approved' }))._id;
  await member(owner, 'Esi Lake', 'esi@example.com', lakeId, 'owner');
  await member(manager, 'Kojo Manager', 'kojo@example.com', lakeId, 'manager');
  await member(stranger, 'Adwoa Hill', 'adwoa@example.com', hillId, 'owner');
});
// Each test starts with its ten requests in 15 minutes; the last test uses them up. Wrong passwords keep counting.
beforeEach(() => RateLimit.deleteMany({ key: /^account:vendor-(withdrawals|payout-details):/ }));
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('the rules open one after the other, and the page gives the same reason as the refusal', async () => {
  /** The reason on the page is the reason of the refusal, and nothing was saved. */
  const refused = async (reason: RegExp, amount: number) => {
    const { whyNot } = await shown();
    assert.match(whyNot, reason);
    assert.equal((await ask(amount).expect(409)).body.message, whyNot);
    assert.equal((await money()).request ?? null, null);
  };
  assert.equal(await shown(), null, 'nothing about withdrawals while paying sellers is closed');
  assert.match((await ask(0).expect(409)).body.message, /doesn't pay sellers/);
  await openPayments(true);
  await refused(/First add where/, 0);
  await saveAccount().expect(200);
  await refused(/To keep your money safe/, 0);
  // The page's badge ("Safety wait") follows the same 48 hours.
  const isNew = async () => (await owner.get('/api/vendors/lake-farm/earnings').expect(200)).body.details.isNew;
  await accountAge(47);
  assert.equal(await isNew(), true);
  await refused(/To keep your money safe/, 0);
  await accountAge(49);
  assert.equal(await isNew(), false);
  await readyOrder(50, 4);
  await refused(/at least GH₵50/, 46);
  await readyOrder(60, 5.5); // 46 + 54.5
  assert.deepEqual(await shown(), { amount: 100.5, minimum: 50, request: null, sending: false, refused: null, whyNot: null });
});

test('only the owner can ask, with their password and the amount that is really ready', async () => {
  await ask(100.5, password, browser(app)).expect(401);
  await ask(100.5, password, manager).expect(403);
  await ask(100.5, password, stranger).expect(404);
  await owner.post('/api/vendors/lake-farm/withdrawal').send({ expected: 100.5, password }).expect(403); // without the site's own header
  for (const amount of [100_000, -100.5, 100.51]) assert.match((await ask(amount).expect(409)).body.message, /amount changed/);
  for (const amount of ['100.5', null, { $gt: 0 }]) await ask(amount).expect(400);
  for (const typed of ['Wrong-password-1', '', null, { $ne: '' }]) assert.match((await ask(100.5, typed).expect(400)).body.message, /password/);
  assert.equal((await shown()).request, null);
  assert.equal(await VendorActivity.countDocuments({ action: 'withdrawal-requested' }), 0);
});

test('two taps at the same moment make one request, and the owner is told outside the account', async () => {
  outbox.length = 0;
  const both = await Promise.all([ask(100.5), ask(100.5)]);
  assert.deepEqual(both.map((sent) => sent.status).sort(), [201, 409], JSON.stringify(both.map((sent) => sent.body)));
  await ask(100.5).expect(409);
  const { request, whyNot } = await shown();
  assert.deepEqual([request.amount, /already asked/.test(whyNot)], [100.5, true]);
  assert.equal(await VendorActivity.countDocuments({ vendorId: lakeId, action: 'withdrawal-requested' }), 1);
  await until(() => outbox.some((mail) => mail.to === 'esi@example.com' && /asked for your money/i.test(mail.subject)));
  const mail = JSON.stringify(outbox);
  assert.deepEqual([mail.includes('0244000222'), mail.includes('change your password')], [false, true], 'the number is masked, with what to do if it was not them');
  assert.equal(outbox.length, 1);
  // Staff see it, first in the list; nothing was sent or set aside by asking.
  assert.equal((await money()).request.amount, 100.5);
  assert.ok((await admin.get('/api/admin/finance/sellers').expect(200)).body.sellers[0].askedAt);
  assert.equal((await admin.get('/api/admin/overview/badges').expect(200)).body.badges.withdrawals, 1);
  assert.equal(await Notification.countDocuments({ recipientAccount: 'admin', title: 'A seller asks for their money' }), 1);
  assert.deepEqual([await SellerPayout.countDocuments(), await Order.countDocuments({ payout: { $ne: null } })], [0, 0]);
  // A manager may look, not act.
  await manager.delete('/api/vendors/lake-farm/withdrawal').set(header).expect(403);
  await stranger.delete('/api/vendors/lake-farm/withdrawal').set(header).expect(404);
});

test('taking it back, and changing the account, both end the request', async () => {
  await owner.delete('/api/vendors/lake-farm/withdrawal').set(header).expect(200);
  await owner.delete('/api/vendors/lake-farm/withdrawal').set(header).expect(409);
  await ask(100.5).expect(201);
  await saveAccount('0244000333').expect(200);
  const after = await shown();
  assert.deepEqual([after.request, /To keep your money safe/.test(after.whyNot)], [null, true], 'a thief who changes the account gets no request, and has to wait');
  await accountAge(49);
});

test('staff refuse with a reason the seller reads, and the seller can ask again', async () => {
  await ask(100.5).expect(201);
  const reader = browser(app), temporaryPassword = 'Temporary-pass-123', own = 'Permanent-pass-456';
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Reader', email: 'reader@greenfarm.test', temporaryPassword, permissions: ['finance:read'] }).expect(201);
  await reader.post('/api/auth/admin/login').set(header).send({ email: 'reader@greenfarm.test', password: temporaryPassword }).expect(200);
  await reader.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: own, confirmPassword: own }).expect(200);
  await refuse('No', reader).expect(403);
  await refuse('No', owner).expect(401);
  await refuse('').expect(400);
  await refuse('The name on the account is not yours').expect(200);
  await refuse('Again').expect(409);
  const { request, refused, whyNot } = await shown();
  assert.deepEqual([request, refused.amount, refused.reason, whyNot], [null, 100.5, 'The name on the account is not yours', null]);
  await until(() => outbox.some((mail) => /not accepted/i.test(mail.subject)));
  assert.ok(await PlatformOperation.exists({ action: 'seller-withdrawal-refused', actorEmail: adminLogin.email }));
  await ask(100.5).expect(201);
  assert.equal((await shown()).refused, null, 'a new request clears the old answer');
});

test('paying answers the request once; a payment that was not sent leaves it open', async () => {
  // A refund after asking: staff pay what is ready now, not what was asked for.
  await SellerAdjustment.create({ vendorId: lakeId, kind: 'correction', amount: -10, note: 'Test', by: adminLogin.email });
  const first = await startPaying();
  assert.equal(first.amount, 90.5);
  assert.deepEqual([(await shown()).sending, !!(await shown()).request], [true, true]);
  await owner.delete('/api/vendors/lake-farm/withdrawal').set(header).expect(409);
  await refuse('Too late').expect(409);
  const doing = (await admin.get('/api/admin/overview/attention?status=in-progress').expect(200)).body.items;
  assert.ok(doing.some((item: { title: string; reference: string }) => item.title === 'Payment to a seller started' && item.reference === 'Lake Farm'));
  await admin.post(`/api/admin/finance/payouts/${first._id}/cancel`).set(header).send({ reason: 'Network was down' }).expect(200);
  assert.deepEqual([(await shown()).sending, !!(await shown()).request], [false, true], 'asked for again without pressing again');
  const waiting = (await admin.get('/api/admin/overview/attention').expect(200)).body.items;
  assert.ok(waiting.some((item: { title: string }) => item.title === 'A seller asks for their money'));

  const second = await startPaying();
  await admin.post(`/api/admin/finance/payouts/${second._id}/paid`).set(header).send({ reference: 'TX12345678' }).expect(200);
  const done = await shown();
  assert.deepEqual([done.amount, done.request, done.sending], [0, null, false]);
  assert.equal((await admin.get('/api/admin/overview/badges').expect(200)).body.badges.withdrawals, 0);
  await ask(90.5).expect(409);
  await ask(0).expect(409);
  assert.equal(await SellerPayout.countDocuments({ status: 'paid' }), 1);
});

test('five wrong passwords pause asking and changing the account together', async () => {
  await readyOrder(200, 0);
  for (let tries = 0; tries < 5; tries++) await ask(200, `Wrong-password-${tries}`).expect(400);
  assert.match((await ask(200).expect(429)).body.message, /Too many/);
  await saveAccount('0200000000').expect(429);
  assert.equal((await SellerPayoutDetails.findById(lakeId).lean())!.number, '0244000333');
  // However it is asked, ten requests in 15 minutes is the most.
  for (let tries = 6; tries < 10; tries++) await ask(200).expect(429);
  assert.match((await ask(200).expect(429)).body.message, /Too many requests/);
  assert.equal((await shown()).request, null);
});
