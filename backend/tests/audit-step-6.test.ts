/**
 * System audit, step 6 (the admin side, adverts and notices): each test is a fault that was found and fixed. Through
 * HTTP against a temporary in-memory replica set (real MongoDB transactions). Push messages go to a stand-in push
 * service and payments are checked with a small fake Paystack, so nothing leaves the machine.
 *
 * Covers: what a seller's phone says about a boost; whose switches a staff member's phone follows; a lost phone after a
 * new temporary password; boosts and featured sellers in the audit log; boosts whose days are over; and serious
 * reports that newer small ones hid. The bell that kept its old list after its switches changed is on the website:
 * frontend/tests/audit-step-6.test.ts.
 */
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { generateVAPIDKeys } from 'web-push';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import ListingReport from '../models/ListingReport.js';
import Notification from '../models/Notification.js';
import PlatformOperation from '../models/PlatformOperation.js';
import ProductBoost from '../models/ProductBoost.js';
import PushSubscription from '../models/PushSubscription.js';
import Vendor from '../models/Vendor.js';
import VendorMembership from '../models/VendorMembership.js';
import { settleBoostPayment } from '../services/boosts.js';
import { pushIdle, usePushSender, type PushPayload } from '../services/pushDelivery.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const SECRET = `sk_test_${randomBytes(16).toString('hex')}`;
const owner = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const DAY = 86_400_000;
const packages = [{ name: 'One week', days: 7, price: 40 }];
type Agent = ReturnType<typeof browser>;
let app: ReturnType<typeof createApp>;
let database: MongoMemoryReplSet;
let admin: Agent, seller: Agent;
let shopId: mongoose.Types.ObjectId;

// Every payment it is asked about was paid: GH₵40, the price of the only package.
const paystack: Server = createServer((req, res) => {
  const reference = decodeURIComponent(req.url!.split('/').pop()!);
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ status: true, data: { reference, status: 'success', amount: 4000, currency: 'GHS', channel: 'mobile_money' } }));
});

let sent: { endpoint: string; payload: PushPayload }[] = [];
usePushSender(async (subscription, payload) => { sent.push({ endpoint: subscription.endpoint, payload: JSON.parse(payload) }); });
/** Turns push on for `agent`'s browser, as PushManager would, and returns the device's address. */
async function phoneOf(agent: Agent, root: string) {
  const pair = createECDH('prime256v1'); pair.generateKeys();
  const endpoint = `https://fcm.googleapis.com/fcm/send/${randomBytes(8).toString('hex')}`;
  await agent.post(`${root}/subscribe`).set(header).send({ subscription: { endpoint, keys: { p256dh: pair.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } } }).expect(201);
  return endpoint;
}
/** What reached that device, once the background sending has finished. */
async function messagesTo(endpoint: string) {
  await new Promise((resolve) => setTimeout(resolve, 40));
  await pushIdle();
  return sent.filter((message) => message.endpoint === endpoint).map(({ payload }) => payload);
}

/** A staff member with their own password, signed in. */
async function staff(name: string, permissions: string[]) {
  const agent = browser(app), email = `${name}@greenfarm.test`, temporaryPassword = 'Temporary-pass-123', own = 'Permanent-pass-456';
  const { administrator } = (await admin.post('/api/admin/administrators').set(header).send({ fullName: name, email, temporaryPassword, permissions }).expect(201)).body;
  await agent.post('/api/auth/admin/login').set(header).send({ email, password: temporaryPassword }).expect(200);
  await agent.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: own, confirmPassword: own }).expect(200);
  return { agent, id: administrator._id as string, signIn: () => browser(app).post('/api/auth/admin/login').set(header).send({ email, password: own }).expect(200) };
}

type Boost = Parameters<typeof ProductBoost.create>[0];
/** A boost of the shop, paid and running for five more days unless `more` says otherwise. */
const boost = (productName: string, more: object = {}) => ProductBoost.create({
  vendorId: shopId, product: new mongoose.Types.ObjectId(), productName, package: packages[0]!, status: 'active', open: true, by: 'seller@example.test',
  startsAt: new Date(Date.now() - 2 * DAY), endsAt: new Date(Date.now() + 5 * DAY), payment: { method: 'momo', paidAt: new Date(Date.now() - 2 * DAY) }, ...more,
} as Boost);
const waiting = (reference: string) => ({ status: 'awaiting-payment', startsAt: null, endsAt: null, payment: { method: 'momo', reference } });
const stop = (id: unknown) => admin.post(`/api/admin/marketplace/boosts/${id}/stop`).set(header).send({ reason: 'The picture shows another product' });
const log = async () => (await admin.get('/api/admin/audit-log?kind=operations').expect(200)).body.entries as { action: string; actor: string; subject: { kind: string; label: string }; status?: string; reason?: string }[];

before(async () => {
  await new Promise<void>((resolve) => paystack.listen(0, '127.0.0.1', resolve));
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_audit_6'));
  app = createApp({
    jwtSecret: randomBytes(48).toString('hex'), email: null, authLimit: 1000, admin: owner,
    push: { ...generateVAPIDKeys(), subject: 'mailto:info@greenfarm.test' },
    paystack: { secretKey: SECRET, apiUrl: `http://127.0.0.1:${(paystack.address() as AddressInfo).port}` },
  });
  [admin, seller] = [browser(app), browser(app)];
  await admin.post('/api/auth/admin/login').set(header).send(owner).expect(200);
  shopId = (await Vendor.create({ name: 'Lake Farm', slug: 'lake-farm', status: 'approved' }))._id;
  const { user } = (await seller.post('/api/auth/register').set(header).send({ fullName: 'Esi Lake', email: 'esi@example.test', password: 'Seller-audit-123' }).expect(201)).body;
  await VendorMembership.create({ vendorId: shopId, userId: user._id, role: 'owner' });
});
beforeEach(async () => {
  await pushIdle();
  await Promise.all([PushSubscription.deleteMany({}), ProductBoost.deleteMany({}), Notification.deleteMany({}), PlatformOperation.deleteMany({})]);
  sent = [];
});
after(async () => {
  usePushSender(null);
  await mongoose.disconnect();
  await database?.stop();
  await new Promise((resolve) => paystack.close(resolve));
});

test("a boost that starts or is stopped reaches the seller's phone as a promotion, not as a payout, and without its price", async () => {
  const phone = await phoneOf(seller, '/api/notifications/push');
  // Payouts are switched off on this phone; boosts are not payouts.
  await seller.patch('/api/notifications/push/preferences').set(header).send({ endpoint: phone, choices: { 'seller-money': false } }).expect(200);

  const kale = await boost('Kale', waiting('GF-BOOST-1'));
  assert.equal(await settleBoostPayment('GF-BOOST-1'), 'active');
  await stop(kale._id).expect(200);

  const messages = await messagesTo(phone);
  assert.deepEqual(messages.map(({ title }) => title), ['Boost started', 'Boost stopped']);
  assert.match(messages[0]!.body, /^Kale is now in Sponsored Products/);
  assert.match(messages[1]!.body, /The picture shows another product/);
  for (const { body } of messages) assert.doesNotMatch(body, /payout|GH₵/i);
  // The seller still reads the price in the app, behind the sign-in.
  assert.match((await Notification.findOne({ title: 'Boost started' }).lean())!.message, /Paid GH₵40/);
});

test("a staff member's phone follows their own notice switches, not the Super Admin's", async () => {
  const esi = await staff('Esi', ['orders:read']), kofi = await staff('Kofi', ['orders:read']);
  const [bossPhone, esiPhone, kofiPhone] = [await phoneOf(admin, '/api/admin/notifications/push'), await phoneOf(esi.agent, '/api/admin/notifications/push'), await phoneOf(kofi.agent, '/api/admin/notifications/push')];
  const alerts = (agent: Agent, systemAlerts: boolean) => agent.patch('/api/admin/preferences').set(header).send({ notifications: { systemAlerts } }).expect(200);

  // The Super Admin wants no alerts. Esi still has to hear that somebody opened her account.
  await alerts(admin, false);
  await esi.signIn();
  assert.deepEqual([(await messagesTo(esiPhone)).length, (await messagesTo(bossPhone)).length], [1, 0]);

  // The other way round: Kofi switched them off himself.
  await alerts(admin, true);
  await alerts(kofi.agent, false);
  await kofi.signIn();
  assert.deepEqual([(await messagesTo(kofiPhone)).length, (await messagesTo(bossPhone)).length], [0, 1]);
});

test('a new temporary password also ends the notices on the phone that was lost', async () => {
  const ama = await staff('Ama', ['orders:read']), yaw = await staff('Yaw', ['orders:read']);
  await phoneOf(ama.agent, '/api/admin/notifications/push');
  await phoneOf(yaw.agent, '/api/admin/notifications/push');
  await admin.patch(`/api/admin/administrators/${ama.id}`).set(header).send({ temporaryPassword: 'Another-temporary-1' }).expect(200);
  assert.deepEqual((await PushSubscription.find().lean()).map(({ accountId }) => accountId), [yaw.id], 'only the one whose password was replaced');
  // Changing what somebody may do is not a lost phone.
  await admin.patch(`/api/admin/administrators/${yaw.id}`).set(header).send({ permissions: ['orders:read', 'catalog:read'] }).expect(200);
  assert.equal(await PushSubscription.countDocuments({ accountId: yaw.id }), 1);
});

test('the audit log shows who changed the boost packages, stopped a paid boost or changed the featured sellers', async () => {
  const marketing = await staff('Marketing', ['marketplace:manage']);
  await admin.put('/api/admin/marketplace/boosts/settings').set(header).send({ enabled: true, maxPerSeller: 3, packages }).expect(200);
  const okra = await boost('Okra');
  await marketing.agent.post(`/api/admin/marketplace/boosts/${okra._id}/stop`).set(header).send({ reason: 'The picture shows another product' }).expect(200);
  await marketing.agent.put('/api/admin/marketplace/featured').set(header).send({ sellers: ['lake-farm'], updatedAt: null }).expect(200);

  const rows = (await log()).filter(({ subject }) => subject.kind === 'boost' || subject.label === 'Featured sellers');
  assert.deepEqual(rows.map(({ action, actor, subject, status, reason }) => [action, actor, subject.label, status, reason]), [
    ['content-saved', 'marketing@greenfarm.test', 'Featured sellers', undefined, undefined],
    ['boost-stopped', 'marketing@greenfarm.test', 'Okra', undefined, 'The picture shows another product'],
    ['boost-settings-saved', owner.email, 'Boost packages', 'on', undefined],
  ]);
  // A save that was refused leaves nothing behind.
  await marketing.agent.put('/api/admin/marketplace/featured').set(header).send({ sellers: [], updatedAt: null }).expect(409);
  await stop(okra._id).expect(409);
  assert.equal((await log()).filter(({ subject }) => subject.kind === 'boost' || subject.label === 'Featured sellers').length, 3);
});

test('a boost whose days are over is over, before anybody has looked at it again', async () => {
  const past = { startsAt: new Date(Date.now() - 8 * DAY), endsAt: new Date(Date.now() - 60_000) };

  // The seller had every day that was paid for: there is nothing left to stop.
  const pepper = await boost('Pepper', past);
  const refused = await stop(pepper._id);
  assert.equal(refused.status, 409);
  assert.equal((await ProductBoost.findById(pepper._id).lean())!.status, 'ended');
  assert.equal(await Notification.countDocuments({ title: 'Boost stopped' }), 0);

  // Late money for a cancelled request starts it: the boost before it no longer runs.
  const product = new mongoose.Types.ObjectId();
  await boost('Yam', { ...past, product });
  const late = await boost('Yam', { ...waiting('GF-BOOST-2'), product, status: 'cancelled', open: undefined });
  assert.equal(await settleBoostPayment('GF-BOOST-2'), 'active');
  assert.equal((await ProductBoost.findById(late._id).lean())!.open, true);
});

test('a report about unsafe food stays at the top of the work list, however many small reports come after it', async () => {
  const report = (reason: string, minutesAgo: number) => ({ productId: new mongoose.Types.ObjectId(), vendorId: shopId, reporterId: new mongoose.Types.ObjectId(), reason, createdAt: new Date(Date.now() - minutesAgo * 60_000) });
  await ListingReport.create([report('unsafe-food', 60), ...Array.from({ length: 8 }, (_, index) => report('wrong-photo', index))] as Parameters<typeof ListingReport.create>[0]);
  const { items, counts } = (await admin.get('/api/admin/overview/attention').expect(200)).body;
  assert.deepEqual([counts.pending, items.length], [9, 6]);
  assert.deepEqual([items[0].urgent, items[0].description], [true, 'A shopper reported unsafe food.']);
  assert.equal(new Set(items.map((item: { id: string }) => item.id)).size, 6, 'nothing is listed twice');
});
