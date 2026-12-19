/**
 * Phase 18 (scalability, initial stage) checks against an isolated in-memory MongoDB replica set, never the real
 * database: the connection pool settings, 503s when the database is unavailable, the readiness check, the slow
 * request log, the depth cap on public lists, and the per-seller budgets and listing quota that stop one seller from
 * taking more than its share of the marketplace.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { openDatabase, poolOptions, prepareDatabase } from '../config/database.js';
import { requestLimits } from '../config/rateLimits.js';
import { errorHandler, UNAVAILABLE_MESSAGE } from '../middleware/errors.js';
import { requestLog, slowRequestMs } from '../middleware/requestLog.js';
import { databaseHealth } from '../services/health.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import { browser } from './agent.js';

const header = { 'X-GreenFarm-Request': 'true' };
const credentials = { email: 'scale-admin@example.test', password: 'Scale-admin-123' };
const base = { jwtSecret: randomBytes(48).toString('hex'), email: null, admin: credentials, secureCookies: false };
// Tight per-seller budgets: three team changes and two summary pages a minute per business.
const tight = createApp({ ...base, requestLimits: { ...requestLimits, vendorWrites: { max: 3, windowMs: 60_000 }, vendorReports: { max: 2, windowMs: 60_000 } } });
// Default budgets, and a quota of two live listings per seller.
const quota = createApp({ ...base, vendorQuotas: { listings: 2 } });
const fields = { description: 'Fresh produce', price: 20, category: 'fruit', unit: 'kg', image: 'https://example.com/fruit.webp', stock: 5 };
let db: MongoMemoryReplSet | undefined;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await openDatabase(db.getUri('greenfarm_scalability_test'), undefined, { autoIndex: false });
  await prepareDatabase();
  await Category.create({ name: 'Fruit', slug: 'fruit' });
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

/** A seller business, approved, with the given people as members (managers), all signed in to `app`. */
async function business(app: express.Express, slug: string, people: string[]) {
  const admin = browser(app);
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: slug, slug }).expect(201)).body.vendor as { _id: string };
  await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
  const members = [];
  for (const person of people) {
    const agent = browser(app);
    const user = (await agent.post('/api/auth/register').set(header)
      .send({ fullName: `${person} Seller`, email: `${person}.${slug}@example.test`, password: 'Vendor-user-123' }).expect(201)).body.user;
    await admin.put(`/api/admin/vendors/${vendor._id}/members/${user._id}`).set(header).send({ active: true, role: 'manager' }).expect(200);
    members.push(agent);
  }
  return { id: vendor._id, members };
}

test('each API instance keeps a small connection pool that releases idle connections', () => {
  assert.deepEqual(poolOptions(undefined), { maxPoolSize: 10, minPoolSize: 0, maxIdleTimeMS: 60_000, waitQueueTimeoutMS: 10_000 });
  assert.equal(poolOptions(' 25 ').maxPoolSize, 25);
  for (const bad of ['0', '101', '2.5', 'many']) assert.throws(() => poolOptions(bad), /MONGODB_MAX_POOL_SIZE/);
  const options = mongoose.connection.getClient().options;
  assert.equal(options.maxPoolSize, 10);
  assert.equal(options.maxIdleTimeMS, 60_000);
  assert.equal(options.waitQueueTimeoutMS, 10_000);
});

test('an unreachable or saturated database answers 503 with Retry-After, not 500', async () => {
  const errors: string[] = [];
  const original = console.error;
  console.error = (line: string) => { errors.push(line); };
  try {
    for (const [name, message] of [['MongoServerSelectionError', 'connect ECONNREFUSED'], ['MongoWaitQueueTimeoutError', 'Timed out while checking out a connection from connection pool'],
      ['MongooseError', 'Operation `products.find()` buffering timed out after 10000ms']]) {
      const app = express();
      app.get('/', () => { throw Object.assign(new Error(message), { name }); });
      app.use(errorHandler);
      const response = await request(app).get('/').expect(503);
      assert.equal(response.headers['retry-after'], '5');
      assert.deepEqual(response.body, { message: UNAVAILABLE_MESSAGE });
    }
    // Any other error is still a 500 without its message.
    const app = express();
    app.get('/', () => { throw Object.assign(new Error('secret detail'), { name: 'MongooseError' }); });
    app.use(errorHandler);
    assert.doesNotMatch(JSON.stringify((await request(app).get('/').expect(500)).body), /secret/);
  } finally { console.error = original; }
  // Logged as errors with their status, never with the error's message.
  const logged = errors.map((line) => JSON.parse(line));
  assert.deepEqual(logged.slice(0, 3).map((line) => [line.type, line.status, line.error]),
    [['error', 503, 'MongoServerSelectionError'], ['error', 503, 'MongoWaitQueueTimeoutError'], ['error', 503, 'MongooseError']]);
  assert.ok(errors.every((line) => !line.includes('ECONNREFUSED') && !line.includes('secret')));
});

test('the readiness check reports the database and is never cached', async () => {
  const response = await request(tight).get('/api/health/ready').expect(200);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.body.status, 'ok');
  assert.equal(response.body.database.up, true);
  assert.equal(typeof response.body.database.latencyMs, 'number');
  assert.deepEqual(Object.keys(response.body.database).sort(), ['latencyMs', 'up']);
});

test('slow requests and server errors are logged as one JSON line without query strings or IDs', async () => {
  assert.equal(slowRequestMs(''), 1000);
  assert.equal(slowRequestMs('250'), 250);
  assert.throws(() => slowRequestMs('soon'), /SLOW_REQUEST_MS/);
  const lines: string[] = [];
  const [warn, error] = [console.warn, console.error];
  console.warn = (line: string) => { lines.push(line); };
  console.error = (line: string) => { lines.push(line); };
  try {
    // Every request counts as slow at 0 ms.
    const logged = createApp({ ...base, slowRequestMs: 0 });
    const id = new mongoose.Types.ObjectId().toString();
    const response = await request(logged).get(`/api/products/${id}?q=private+search`).expect(404);
    const app = express();
    app.use(requestLog(60_000));
    app.get('/fast', (_req, res) => { res.json({}); });
    app.get('/broken', (_req, res) => { res.status(502).json({}); });
    await request(app).get('/fast').expect(200);
    await request(app).get('/broken').expect(502);
    const entries = lines.map((line) => JSON.parse(line)).filter((line) => line.type === 'request');
    assert.equal(entries.length, 2);
    assert.deepEqual({ ...entries[0], at: undefined, durationMs: undefined }, {
      type: 'request', event: 'slow', at: undefined, requestId: response.headers['x-request-id'], method: 'GET',
      path: '/api/products/:id', status: 404, durationMs: undefined,
    });
    assert.equal(typeof entries[0].durationMs, 'number');
    assert.equal(entries[1].event, 'server-error');
    assert.equal(entries[1].path, '/broken');
    assert.ok(lines.every((line) => !line.includes('private') && !line.includes(id)));
  } finally { [console.warn, console.error] = [warn, error]; }
});

test('public lists can not be paged arbitrarily deep', async () => {
  const admin = browser(tight);
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  const product = (await admin.post('/api/products').set(header).send({ ...fields, name: 'Deep mango' }).expect(201)).body.product;
  // 834 pages of 12 is the last page within 10,000 results.
  await request(tight).get('/api/products?page=834').expect(200);
  const deep = await request(tight).get('/api/products?page=835').expect(400);
  assert.match(deep.body.message, /too far into the results/);
  await request(tight).get('/api/products?page=200&limit=100').expect(400);
  // Reviews: a page number that isn't a whole number is page 1 (1e400 used to crash with a 500).
  assert.equal((await request(tight).get(`/api/products/${product._id}/reviews?page=1e400`).expect(200)).body.reviews.length, 0);
  await request(tight).get(`/api/products/${product._id}/reviews?page=1001`).expect(200);
  await request(tight).get(`/api/products/${product._id}/reviews?page=1002`).expect(400);
  await request(tight).get('/api/vendors?page=417&limit=24').expect(200);
  await request(tight).get('/api/vendors?page=418&limit=24').expect(400);
});

test('a seller\'s whole team shares one budget, and other sellers keep theirs', async () => {
  const farm = await business(tight, 'busy-farm', ['ama', 'kojo']);
  const other = await business(tight, 'quiet-farm', ['esi']);
  const [ama, kojo] = farm.members;
  const [esi] = other.members;
  const readAll = (agent: typeof ama, slug: string) => agent!.patch(`/api/vendors/${slug}/notifications/read-all`).set(header).send({});
  // Two people, three changes in total: each is far below their own budget (120 a minute), yet the business stops.
  await readAll(ama, 'busy-farm').expect(200);
  await readAll(kojo, 'busy-farm').expect(200);
  await readAll(ama, 'busy-farm').expect(200);
  const refused = await readAll(kojo, 'busy-farm').expect(429);
  assert.match(refused.body.message, /Your business's team has sent a lot of requests/);
  assert.ok(Number(refused.headers['retry-after']) >= 1);
  await readAll(esi, 'quiet-farm').expect(200);
  // Summary pages have their own budget per business.
  await ama!.get('/api/vendors/busy-farm/overview').expect(200);
  await kojo!.get('/api/vendors/busy-farm/overview').expect(200);
  await ama!.get('/api/vendors/busy-farm/overview').expect(429);
  await esi!.get('/api/vendors/quiet-farm/overview').expect(200);
  // Reading listings is not limited.
  for (let read = 0; read < 4; read++) await ama!.get('/api/vendors/busy-farm/products').expect(200);
});

test('a seller can keep only its quota of live listings unless the platform raises it', async () => {
  const shop = await business(quota, 'big-grocer', ['yaw']);
  const [yaw] = shop.members;
  const create = (name: string) => yaw!.post('/api/vendors/big-grocer/products').set(header).send({ ...fields, name });
  const first = (await create('Apples').expect(201)).body.product;
  await create('Bananas').expect(201);
  const full = await create('Cherries').expect(409);
  assert.match(full.body.message, /reached its limit of 2 listings/);
  // Archived listings don't count.
  await yaw!.delete(`/api/vendors/big-grocer/products/${first._id}`).set(header).expect(200);
  await create('Cherries').expect(201);
  await create('Dates').expect(409);
  // A platform operator raises this seller's own limit.
  await Vendor.updateOne({ _id: shop.id }, { listingLimit: 3 });
  await create('Dates').expect(201);
  await create('Figs').expect(409);
  // The usual check reads only the index, never a listing.
  const plan = await Product.collection.aggregate([{ $match: { vendorId: new mongoose.Types.ObjectId(shop.id) } }, { $group: { _id: 1, n: { $sum: 1 } } }])
    .explain('executionStats') as { executionStats?: { totalDocsExamined: number }; stages?: { $cursor: { executionStats: { totalDocsExamined: number } } }[] };
  const stats = plan.executionStats ?? plan.stages?.[0]?.$cursor.executionStats;
  assert.equal(stats?.totalDocsExamined, 0);
});

test('the readiness check answers 503 once the database is gone', async () => {
  await mongoose.disconnect();
  assert.deepEqual(await databaseHealth(), { up: false });
  const response = await request(tight).get('/api/health/ready').expect(503);
  assert.deepEqual(response.body, { status: 'unavailable', database: { up: false } });
});
