/**
 * Faults found by the system audit, step 1 (2026-12-24): addresses that crashed on odd input, and accounts GreenFarm
 * closed that went on receiving push notifications. The sign-up fault is in signup-verification.test.ts.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import PushSubscription from '../models/PushSubscription.js';
import { browser } from './agent.js';
import { becomePartner, header } from './partners.js';

const login = { email: 'boss@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: login });
const boss = browser(app), shopper = browser(app), rider = browser(app), visitor = browser(app);
let database: MongoMemoryReplSet | undefined;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_audit_step_1'));
  await boss.post('/api/auth/admin/login').set(header).send(login).expect(200);
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

const phone = (accountType: 'customer' | 'partner', accountId: string) => PushSubscription.create({
  accountType, accountId, endpoint: `https://fcm.googleapis.com/fcm/send/${accountId}`, keys: { p256dh: 'key', auth: 'key' }, device: 'Chrome on Android',
});

test('a zero character in an address is refused politely, on public and staff lists', async () => {
  for (const [who, path] of [[visitor, '/api/products?q='], [visitor, '/api/vendors?q='], [boss, '/api/admin/customers?q='],
    [boss, '/api/admin/orders?q='], [boss, '/api/admin/finance/rates/products?search=']] as const) {
    const answer = await who.get(`${path}rice%00`).expect(400);
    assert.match(answer.body.message, /address/i);
    await who.get(`${path}rice`).expect(200);
  }
});

test('a page number far past the end shows an empty page', async () => {
  const { body } = await boss.get('/api/admin/finance/rates/history?page=99999999999999999999').expect(200);
  assert.deepEqual(body.changes, []);
});

test("a customer or rider GreenFarm stops no longer gets push notifications on their phone", async () => {
  const { user } = (await shopper.post('/api/auth/register').set(header)
    .send({ fullName: 'Ama Owusu', email: 'ama@example.com', password: 'Fresh-pass-123' }).expect(201)).body;
  await phone('customer', user._id);
  await boss.patch(`/api/admin/customers/${user._id}/status`).set(header).send({ isActive: true }).expect(200);
  assert.equal(await PushSubscription.countDocuments(), 1, 'nothing changed, so nothing is switched off');
  await boss.patch(`/api/admin/customers/${user._id}/status`).set(header).send({ isActive: false }).expect(200);
  assert.equal(await PushSubscription.countDocuments(), 0);

  const riderId = await becomePartner(boss, rider, 'yaw@example.com', 'Yaw Rider');
  await phone('partner', riderId);
  await boss.patch(`/api/admin/delivery/applications/${riderId}/status`).set(header).send({ status: 'Suspended', reason: 'Checking papers' }).expect(200);
  assert.equal(await PushSubscription.countDocuments(), 0);
});
