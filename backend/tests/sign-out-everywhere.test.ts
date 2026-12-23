/**
 * "Sign out everywhere" and the admin sign-in alert. Covers: every device of one account is signed out at once and its
 * phone notifications stop, for customers, riders and administrators; nobody else's sign-in is touched, not even another
 * account type in the same browser; it needs a sign-in; and who hears about an administrator signing in.
 * Isolated in-memory MongoDB, never the real database.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Notification, { NotificationCounter } from '../models/Notification.js';
import PushSubscription from '../models/PushSubscription.js';
import type { AccountType } from '../models/Session.js';
import { browser } from './agent.js';
import { becomePartner, header, partnerPassword } from './partners.js';

const owner = { email: 'owner@greenfarm.test', password: 'Owner-password-123' };
const ama = { email: 'ama@example.com', password: 'Test-password-123' }, kofi = { email: 'kofi@example.com', password: 'Test-password-123' };
const helper = { email: 'helper@greenfarm.test', password: 'Helper-password-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, authLimit: 1000, admin: owner });
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
let db: MongoMemoryReplSet, helperId: string;

type Agent = ReturnType<typeof browser>;
const admin = async (who = owner, agent = browser(app)) => { await agent.post('/api/auth/admin/login').set(header).set('User-Agent', CHROME).send(who).expect(200); return agent; };
const customer = async (who = ama, agent = browser(app)) => { await agent.post('/api/auth/login').set(header).send(who).expect(200); return agent; };
/** Whether the server still knows this browser. */
const isIn = async (agent: Agent, url: string) => (await agent.get(url)).status === 200;
const pushTo = (accountType: AccountType, accountId: string, name: string) => PushSubscription.create({
  accountType, accountId, endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh: 'key', auth: 'key' }, device: 'Chrome on Android',
  expiresAt: new Date(Date.now() + 86_400_000),
});
const alerts = () => Notification.find({ type: 'system-alert' }).sort({ sequence: 1 }).lean();

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(db.getUri('sign_out_everywhere_test'));
  for (const who of [ama, kofi]) await request(app).post('/api/auth/register').set(header).send({ fullName: 'A Shopper', ...who }).expect(201);
  const boss = await admin(), temporaryPassword = 'Temporary-pass-123', first = browser(app);
  await boss.post('/api/admin/administrators').set(header).send({ fullName: 'Esi Helper', email: helper.email, temporaryPassword, permissions: ['orders:read'] }).expect(201);
  helperId = (await first.post('/api/auth/admin/login').set(header).send({ email: helper.email, password: temporaryPassword }).expect(200)).body.admin._id;
  await first.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: helper.password, confirmPassword: helper.password }).expect(200);
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });
beforeEach(() => Promise.all([Notification.deleteMany({}), PushSubscription.deleteMany({})]));

test('a customer signs out on every device, and only their own', async () => {
  const phone = await customer(), computer = await customer(), other = await customer(kofi);
  // The same browser may also hold a management sign-in, which is another account.
  await admin(owner, computer);
  const id = (await phone.get('/api/auth/me').expect(200)).body.user._id, otherId = (await other.get('/api/auth/me').expect(200)).body.user._id;
  await pushTo('customer', id, 'amas-phone'); await pushTo('customer', otherId, 'kofis-phone');

  const answer = await computer.post('/api/auth/logout-everywhere').set(header).expect(200);
  assert.match(String(answer.headers['set-cookie']), /customerToken=;/, 'this browser forgets its cookie');
  for (const device of [phone, computer]) assert.equal(await isIn(device, '/api/addresses'), false);
  assert.equal(await isIn(other, '/api/addresses'), true);
  assert.equal(await isIn(computer, '/api/admin/preferences'), true);
  assert.deepEqual((await PushSubscription.find().lean()).map(({ accountId }) => accountId), [otherId], 'a lost phone shows nothing more');
  // Signing in again works at once.
  assert.equal(await isIn(await customer(), '/api/addresses'), true);
});

test('a rider signs out on every device', async () => {
  const phone = browser(app), lost = browser(app), email = 'rider.lost@example.com';
  const riderId = await becomePartner(await admin(), phone, email, 'Rider Lost');
  await lost.post('/api/delivery/login').set(header).send({ email, password: partnerPassword }).expect(200);
  assert.equal(await isIn(lost, '/api/delivery/profile'), true);
  await PushSubscription.deleteMany({});
  await pushTo('partner', String(riderId), 'riders-phone');
  await phone.post('/api/delivery/logout-everywhere').set(header).expect(200);
  for (const device of [phone, lost]) assert.equal(await isIn(device, '/api/delivery/profile'), false);
  assert.equal(await PushSubscription.countDocuments(), 0);
});

test('an administrator signs out on every device, and the others stay in', async () => {
  const office = await admin(), home = await admin(), colleague = await admin(helper);
  await pushTo('admin', 'admin', 'owners-phone'); await pushTo('admin', helperId, 'helpers-phone');
  await office.post('/api/auth/admin/logout-everywhere').set(header).expect(200);
  for (const device of [office, home]) assert.equal(await isIn(device, '/api/admin/preferences'), false);
  assert.equal(await isIn(colleague, '/api/admin/preferences'), true);
  assert.deepEqual((await PushSubscription.find().lean()).map(({ accountId }) => accountId), [helperId]);
});

test('the super admin signing somebody out also stops their phone notifications; changing their permissions does not', async () => {
  const boss = await admin(), colleague = await admin(helper);
  await pushTo('admin', helperId, 'helpers-phone');
  await boss.patch(`/api/admin/administrators/${helperId}`).set(header).send({ permissions: ['orders:read', 'orders:write'] }).expect(200);
  assert.equal(await PushSubscription.countDocuments(), 1);
  await admin(helper, colleague);
  await boss.post(`/api/admin/administrators/${helperId}/revoke-sessions`).set(header).expect(200);
  assert.equal(await isIn(colleague, '/api/admin/preferences'), false);
  assert.equal(await PushSubscription.countDocuments(), 0);
});

test('it needs a sign-in of that kind, and the header other websites cannot send', async () => {
  const shopper = await customer();
  for (const url of ['/api/auth/logout-everywhere', '/api/auth/admin/logout-everywhere', '/api/delivery/logout-everywhere'])
    await browser(app).post(url).set(header).expect(401);
  await shopper.post('/api/auth/admin/logout-everywhere').set(header).expect(401);
  await shopper.post('/api/auth/logout-everywhere').expect(403);
  // Another customer signed in to this browser in the meantime (another tab).
  await shopper.post('/api/auth/logout-everywhere').set(header).set('X-Profile-Owner', String(new mongoose.Types.ObjectId())).expect(409);
  assert.equal(await isIn(shopper, '/api/addresses'), true);
});

test('the super admin hears about their own sign-in, once, with the kind of browser', async () => {
  const boss = await admin();
  const [alert, ...more] = await alerts();
  assert.equal(more.length, 0);
  assert.equal(alert!.title, 'New sign-in to your account');
  assert.match(alert!.message, /Chrome on Windows/);
  assert.doesNotMatch(alert!.message, /127\.0\.0\.1|Mozilla|Owner-password/, 'no address, raw browser text or password');
  assert.equal((await boss.get('/api/admin/notifications').expect(200)).body.notifications.length, 1);
});

test("another administrator's sign-in reaches them and the super admin, each with their own words", async () => {
  const colleague = await admin(helper);
  const sent = await alerts();
  assert.deepEqual(sent.map(({ recipient, title, link }) => [recipient, title, link]), [
    [helperId, 'New sign-in to your account', '/admin/settings?section=security'],
    ['admin', 'An administrator signed in', '/admin/administrators'],
  ]);
  assert.match(sent[1]!.message, /^Esi Helper signed in/);
  const theirs = (await colleague.get('/api/admin/notifications').expect(200)).body.notifications as { title: string }[];
  assert.deepEqual(theirs.map(({ title }) => title), ['New sign-in to your account'], "they never see the super admin's");
});

test('a refused sign-in and a customer signing in send no alert', async () => {
  await browser(app).post('/api/auth/admin/login').set(header).send({ ...owner, password: 'Not-the-password-1' }).expect(401);
  await customer();
  assert.equal(await Notification.countDocuments(), 0);
});

test('an alert that cannot be saved never stops the sign-in', async () => {
  const counter = await NotificationCounter.findById('feed').lean();
  await NotificationCounter.deleteMany({}); // without its counter no notice can be written
  try {
    assert.equal(await isIn(await admin(), '/api/admin/preferences'), true);
    assert.equal(await Notification.countDocuments(), 0);
  } finally { await NotificationCounter.create(counter!); }
});
