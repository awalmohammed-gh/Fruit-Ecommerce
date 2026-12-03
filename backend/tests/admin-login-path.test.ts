import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { adminLoginPath } from '../middleware/auth.js';
import { browser } from './agent.js';

const credentials = { email: 'door@greenfarm.test', password: 'Door-password-123' };
const door = 'Quiet-door-for-the-admin';
const base = { jwtSecret: randomBytes(48).toString('hex'), secureCookies: false, sameSite: 'lax' as const, admin: credentials };
const app = createApp({ ...base, authLimit: 3, adminLoginPath: door });
const open = createApp({ ...base, authLimit: 1000, adminLoginPath: null });
const header = { 'X-GreenFarm-Request': 'true' };
let database: MongoMemoryReplSet;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('admin_login_path_test'));
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('ADMIN_LOGIN_PATH is one URL-safe segment and never a store page', () => {
  assert.equal(adminLoginPath(''), null);
  assert.equal(adminLoginPath('   '), null);
  assert.equal(adminLoginPath(` /${door}/ `), door);
  assert.equal(adminLoginPath("Door_with~punctuation!$&'()*+,;=:@"), "Door_with~punctuation!$&'()*+,;=:@");
  for (const bad of ['short-door', 'two/segments-of-path', 'with.a.dot-in-it', 'has a space in it', 'question?mark-door', 'hash#mark-in-the-door', 'a'.repeat(101)])
    assert.throws(() => adminLoginPath(bad), /ADMIN_LOGIN_PATH must be one path segment/, bad);
  assert.throws(() => adminLoginPath('/Forgot-Password'), /must not be the address of a store page/);
});

test('only the configured path is recognised as the admin entry', async () => {
  const visitor = browser(app);
  assert.deepEqual((await visitor.post('/api/auth/admin/entry').set(header).send({ path: door }).expect(200)).body, { entry: true });
  await visitor.post('/api/auth/admin/entry').set(header).send({ path: `/${door}/` }).expect(200);
  const unknown = (await visitor.post('/api/no-such-route').set(header).send({}).expect(404)).body;
  for (const path of [door.toLowerCase(), `${door}x`, 'admin/login', '', 'x'.repeat(5000)])
    assert.deepEqual((await visitor.post('/api/auth/admin/entry').set(header).send({ path }).expect(404)).body, unknown, path.slice(0, 30));
  await visitor.post('/api/auth/admin/entry').set(header).send({}).expect(404);
  await visitor.post('/api/auth/admin/entry').set(header).send({ path: [door] }).expect(404);
  await visitor.post('/api/auth/admin/entry').send({ path: door }).expect(403);
});

test('the admin sign-in answers like a missing route unless the request names the path', async () => {
  const visitor = browser(app);
  const unknown = (await visitor.post('/api/no-such-route').set(header).send({}).expect(404)).body;
  // More attempts than the sign-in limit allows: refused before the limit, so they don't use it up.
  for (let attempt = 0; attempt < 5; attempt++) {
    assert.deepEqual((await visitor.post('/api/auth/admin/login').set(header).send(credentials).expect(404)).body, unknown);
    await visitor.post('/api/auth/admin/login').set({ ...header, 'X-Admin-Entry': 'admin/login' }).send(credentials).expect(404);
    await visitor.post('/api/auth/admin/login').set({ ...header, 'X-Admin-Entry': door.toUpperCase() }).send(credentials).expect(404);
  }
  await visitor.get('/api/auth/admin/me').expect(200).then((response) => assert.equal(response.body.admin, null));
  await visitor.post('/api/auth/admin/login').set({ ...header, 'X-Admin-Entry': door }).send({ ...credentials, password: 'Wrong-password-1' }).expect(401);
  const signedIn = await visitor.post('/api/auth/admin/login').set({ ...header, 'X-Admin-Entry': door }).send(credentials).expect(200);
  assert.equal(signedIn.body.admin.email, credentials.email);
  assert.equal((await visitor.get('/api/auth/admin/me').expect(200)).body.admin.email, credentials.email);
  // Signed-in admin requests don't need the path.
  await visitor.get('/api/admin/preferences').expect(200);
  await visitor.post('/api/auth/admin/logout').set(header).expect(200);
});

test('without ADMIN_LOGIN_PATH no address is the entry and the sign-in API works as before', async () => {
  const visitor = browser(open);
  await visitor.post('/api/auth/admin/entry').set(header).send({ path: door }).expect(404);
  await visitor.post('/api/auth/admin/entry').set(header).send({ path: 'admin/login' }).expect(404);
  await visitor.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
});

// Last: the limit is per address for the whole file, and the tests above have used part of it.
test('the entry check has its own limit', async () => {
  const visitor = browser(app);
  let refused = 0;
  for (let attempt = 0; attempt < 61; attempt++) {
    const { status } = await visitor.post('/api/auth/admin/entry').set(header).send({ path: `guess-number-${attempt}` });
    assert.ok(status === 404 || status === 429, String(status));
    if (status === 429) refused++;
  }
  assert.ok(refused > 0);
  await visitor.post('/api/auth/admin/entry').set(header).send({ path: door }).expect(429);
});
