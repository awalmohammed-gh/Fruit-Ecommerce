/**
 * Signing in again in the same browser ends the sign-in it held before. Covers: customers, administrators and riders;
 * the short time in which requests already on their way still work, without losing the new cookie; what is left alone
 * (other devices, other kinds of account, a failed sign-in); forged cookies; and a database failure.
 * Isolated in-memory MongoDB, never the real database.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Session from '../models/Session.js';
import { browser, cookie, cookieFrom } from './agent.js';
import { becomePartner, header, partnerPassword } from './partners.js';

const owner = { email: 'owner@greenfarm.test', password: 'Owner-password-123' };
const ama = { email: 'ama@example.com', password: 'Test-password-123' }, kofi = { email: 'kofi@example.com', password: 'Test-password-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, authLimit: 1000, admin: owner });
let db: MongoMemoryReplSet;

type Agent = ReturnType<typeof browser>;
const KINDS = {
  customer: { signIn: '/api/auth/login', name: 'customerToken', page: '/api/addresses' },
  admin: { signIn: '/api/auth/admin/login', name: 'adminToken', page: '/api/admin/preferences' },
  partner: { signIn: '/api/delivery/login', name: 'deliveryPartnerToken', page: '/api/delivery/summary' },
};
type Kind = keyof typeof KINDS;
/** Signs in and returns the token the browser was given. */
const signIn = async (agent: Agent, kind: Kind, who: object) => cookieFrom(await agent.post(KINDS[kind].signIn).set(header).send(who).expect(200), KINDS[kind].name)!;
/** Sends one token by itself, like a copy of it would. */
const tryToken = (kind: Kind, token: string) => request(app).get(KINDS[kind].page).set('Cookie', cookie(KINDS[kind].name, token));
const recordOf = (token: string) => Session.findOne({ tokenHash: createHash('sha256').update((jwt.decode(token) as { jti: string }).jti).digest('hex') }).lean();
const lasts = async (token: string) => (await recordOf(token))!.expiresAt.getTime() - Date.now();
/** Lets the ten seconds pass. */
const later = () => Session.updateMany({ expiresAt: { $lt: new Date(Date.now() + 60_000) } }, { expiresAt: new Date(Date.now() - 1000) });

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(db.getUri('replaced_session_test'));
  for (const who of [ama, kofi]) await request(app).post('/api/auth/register').set(header).send({ fullName: 'A Shopper', ...who }).expect(201);
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

test('customers, administrators and riders: the old sign-in ends, the new one stays', async () => {
  const boss = browser(app), rider = { email: 'rider.again@example.com', password: partnerPassword };
  await signIn(boss, 'admin', owner);
  await becomePartner(boss, browser(app), rider.email, 'Rider Again');
  for (const [kind, who] of [['customer', ama], ['admin', owner], ['partner', rider]] as const) {
    const agent = browser(app), old = await signIn(agent, kind, who), fresh = await signIn(agent, kind, who);
    assert.notEqual(old, fresh);
    assert.ok(await lasts(old) <= 10_000, `${kind}: ten seconds at most`);
    assert.ok(await lasts(fresh) > 23 * 3_600_000, `${kind}: the new one has its full time`);
    await later();
    await tryToken(kind, old).expect(401);
    await agent.get(KINDS[kind].page).expect(200);
  }
});

test('a request already on its way still works, and does not clear the new cookie', async () => {
  const agent = browser(app), old = await signIn(agent, 'customer', ama);
  await signIn(agent, 'customer', ama);
  const answer = await tryToken('customer', old).expect(200);
  assert.equal(answer.headers['set-cookie'], undefined);
});

test('another person signing in at the same browser ends the first one\'s sign-in there', async () => {
  const shared = browser(app), first = await signIn(shared, 'customer', ama);
  await signIn(shared, 'customer', kofi);
  await later();
  await tryToken('customer', first).expect(401);
  assert.equal((await shared.get('/api/auth/me').expect(200)).body.user.email, kofi.email);
});

test('other devices, other kinds of account and a failed sign-in change nothing', async () => {
  const phone = browser(app), computer = browser(app);
  const onPhone = await signIn(phone, 'customer', ama), asAdmin = await signIn(computer, 'admin', owner), onComputer = await signIn(computer, 'customer', ama);
  await computer.post('/api/auth/login').set(header).send({ ...ama, password: 'Wrong-password-1' }).expect(401);
  await later();
  await tryToken('customer', onPhone).expect(200);
  await tryToken('customer', onComputer).expect(200);
  await tryToken('admin', asAdmin).expect(200);
});

test('a forged cookie ends nobody\'s sign-in, and never stops a real one', async () => {
  const token = await signIn(browser(app), 'customer', ama), claims = jwt.decode(token) as { sub: string; jti: string };
  const forged = jwt.sign({}, 'x'.repeat(48), { subject: claims.sub, jwtid: claims.jti, audience: 'greenfarm:customer', issuer: 'greenfarm-api' });
  for (const value of [forged, 'not-a-token', 'x'.repeat(3000)])
    await request(app).post('/api/auth/login').set(header).set('Cookie', cookie('customerToken', value)).send(kofi).expect(200);
  assert.ok(await lasts(token) > 86_400_000);
});

test('signing in still works when the old sign-in could not be ended', async (t) => {
  const agent = browser(app);
  await signIn(agent, 'customer', ama);
  const logged = t.mock.method(console, 'error', () => {});
  t.mock.method(Session, 'updateOne', () => Promise.reject(new Error('database away')));
  const fresh = await signIn(agent, 'customer', ama);
  t.mock.restoreAll();
  assert.equal(logged.mock.callCount(), 1);
  await tryToken('customer', fresh).expect(200);
});
