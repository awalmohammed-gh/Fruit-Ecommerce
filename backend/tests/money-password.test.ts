/**
 * Money changes ask an administrator's password again (middleware/recentPassword.ts). Covers: every locked action refuses
 * an old sign-in and changes nothing; looking is never locked; the right password opens it for this browser only and for
 * ten minutes; wrong ones are counted; signing in counts as typing it; and no permission is gained by it.
 * Isolated in-memory MongoDB, never the real database.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { RECENT_MS } from '../middleware/recentPassword.js';
import AdminSettings from '../models/AdminSettings.js';
import RateLimit from '../models/RateLimit.js';
import Session from '../models/Session.js';
import { browser } from './agent.js';

const credentials = { email: 'owner@greenfarm.test', password: 'Owner-password-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, authLimit: 1000, admin: credentials });
const header = { 'X-GreenFarm-Request': 'true' };
const some = String(new mongoose.Types.ObjectId());
const newAdmin = { email: 'helper@greenfarm.test', fullName: 'Kofi Helper', temporaryPassword: 'Temporary-pass-123', permissions: ['finance:read'] };
let db: MongoMemoryReplSet;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(db.getUri('money_password_test'));
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });
beforeEach(async () => { await Promise.all([RateLimit.deleteMany({}), Session.deleteMany({}), AdminSettings.deleteMany({})]); });

type Agent = ReturnType<typeof browser>;
const signedIn = async (login: object = credentials) => { const agent = browser(app); await agent.post('/api/auth/admin/login').set(header).send(login).expect(200); return agent; };
/** Every sign-in's password was typed this long ago. */
const typedAgo = (ms: number) => Session.updateMany({}, { passwordAt: new Date(Date.now() - ms) });
const confirm = (agent: Agent, password: unknown = credentials.password) => agent.post('/api/admin/account/confirm-password').set(header).send({ password });
const addAdmin = (agent: Agent, email = newAdmin.email) => agent.post('/api/admin/administrators').set(header).send({ ...newAdmin, email });

const LOCKED: [method: 'post' | 'put' | 'patch', path: string][] = [
  ['put', 'finance/settings'], ['put', 'finance/rates/standard'], ['put', `finance/rates/seller/${some}`], ['post', 'finance/agreements/remind'],
  ['post', `finance/sellers/${some}/payouts`], ['post', `finance/sellers/${some}/corrections`], ['post', `finance/payouts/${some}/sent`],
  ['post', 'finance/refunds'], ['post', `finance/brand-payments/${some}/confirm`], ['post', `finance/brand-payments/${some}/undo`],
  ['put', 'delivery/payment-settings'], ['put', 'delivery/settings'], ['put', `vendors/${some}/members/${some}`], ['post', 'administrators'], ['patch', `administrators/${some}`],
];

test('every money change refuses a password typed long ago, and looking is never locked', async () => {
  const owner = await signedIn();
  await typedAgo(RECENT_MS + 1000);
  for (const [method, path] of LOCKED) {
    const { status, body } = await owner[method](`/api/admin/${path}`).set(header).send({});
    assert.deepEqual([path, status, body.code], [path, 428, 'password-needed']);
  }
  for (const path of ['finance/overview', 'finance/settings', 'finance/rates', 'finance/sellers', 'finance/payouts', 'finance/refunds', 'administrators', 'delivery/rates'])
    await owner.get(`/api/admin/${path}`).expect(200);
  // A sign-in from before this existed has no time at all: also asked.
  await Session.updateMany({}, { $unset: { passwordAt: 1 } });
  await addAdmin(owner).expect(428);
  assert.equal(await AdminSettings.countDocuments({ email: newAdmin.email }), 0);
});

test('the right password opens it for ten minutes, in this browser only', async () => {
  const owner = await signedIn(), elsewhere = await signedIn();
  await typedAgo(RECENT_MS + 1000);
  for (const wrong of ['not-the-password', '', null, 123, { $ne: '' }]) await confirm(owner, wrong).expect(400);
  await addAdmin(owner).expect(428);
  assert.deepEqual((await confirm(owner).expect(200)).body, { confirmed: true });
  await addAdmin(owner).expect(201);
  await addAdmin(elsewhere, 'second@greenfarm.test').expect(428);
  await typedAgo(RECENT_MS - 5000);
  await addAdmin(owner, 'third@greenfarm.test').expect(201);
  await typedAgo(RECENT_MS + 1000);
  await addAdmin(owner, 'fourth@greenfarm.test').expect(428);
});

test('signing in counts, five wrong passwords pause it, and strangers get nothing', async () => {
  await confirm(browser(app)).expect(401);
  const owner = await signedIn();
  await addAdmin(owner).expect(201);
  for (let tries = 0; tries < 5; tries++) await confirm(owner, 'not-the-password').expect(400);
  await confirm(owner).expect(429);
});

test("another administrator types their own password, and gains no permission by it", async () => {
  const owner = await signedIn();
  await addAdmin(owner).expect(201);
  const kofi = await signedIn({ email: newAdmin.email, password: newAdmin.temporaryPassword }), own = 'Helper-password-123';
  await kofi.patch('/api/admin/account/password').set(header).send({ currentPassword: newAdmin.temporaryPassword, newPassword: own, confirmPassword: own }).expect(200);
  await typedAgo(RECENT_MS + 1000);
  // Not allowed to pay at all: told so, not asked for a password.
  await kofi.post(`/api/admin/finance/sellers/${some}/payouts`).set(header).send({}).expect(403);
  await confirm(kofi).expect(400); // the owner's password
  await confirm(kofi, own).expect(200);
  await kofi.post(`/api/admin/finance/sellers/${some}/payouts`).set(header).send({}).expect(403);
  await addAdmin(owner, 'second@greenfarm.test').expect(428);
});
