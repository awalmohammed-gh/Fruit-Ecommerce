import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { browser } from './agent.js';
import { becomePartner, header } from './partners.js';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { requestLimits, type RequestLimits } from '../config/rateLimits.js';
import { MAX_ADDRESSES } from '../controllers/addressController.js';
import RateLimit from '../models/RateLimit.js';

// Every limit set to 2 a minute, so the third request is the first one refused.
const tight = Object.fromEntries(Object.keys(requestLimits).map((name) => [name, { max: 2, windowMs: 60_000 }])) as RequestLimits;
const adminLogin = { email: 'limits-admin@greenfarm.test', password: 'Limits-admin-pass' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin, requestLimits: tight });
const ama = browser(app), kofi = browser(app), admin = browser(app), rider = browser(app);
const password = 'Limits-password-123';
const address = { label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' };
let database: MongoMemoryReplSet;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_rate_limits_test'));
  await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama.limits@example.com', password }).expect(201);
  await kofi.post('/api/auth/register').set(header).send({ fullName: 'Kofi Mensah', email: 'kofi.limits@example.com', password }).expect(201);
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

/** Sends `send` three times: the first two get through (whatever the handler answers), the third is refused. */
async function allowsTwo(send: () => Promise<request.Response>) {
  for (let attempt = 0; attempt < 2; attempt++) assert.notEqual((await send()).status, 429, `request ${attempt + 1} should get through`);
  const refused = await send();
  assert.equal(refused.status, 429);
  assert.ok(Number(refused.headers['retry-after']) >= 1);
  return refused;
}

test('public quotes are limited per address', async () => {
  await allowsTwo(() => request(app).post('/api/orders/quote').set(header).send({ items: [] }));
});

test('only product searches count towards the search limit', async () => {
  for (let page = 0; page < 5; page++) await request(app).get('/api/products').expect(200);
  // A q that isn't plain text doesn't search, so it isn't counted either.
  await request(app).get('/api/products?q[]=mango').expect(200);
  await allowsTwo(() => request(app).get('/api/products?q=mango'));
  await request(app).get('/api/products?category=fruits').expect(200);
});

test('search suggestions have their own limit, so typing never uses up the searches', async () => {
  await allowsTwo(() => request(app).get('/api/search/suggestions?q=kontomire'));
});

test('cart changes are limited per customer, not per address, and reading the cart is not', async () => {
  const product = new mongoose.Types.ObjectId().toString();
  const refused = await allowsTwo(() => ama.patch(`/api/cart/${product}`).set(header).send({ quantity: 1 }));
  assert.match(refused.body.message, /Too many requests/);
  for (let read = 0; read < 4; read++) await ama.get('/api/cart').expect(200);
  // Kofi shares Ama's address but has his own budget.
  assert.notEqual((await kofi.patch(`/api/cart/${product}`).set(header).send({ quantity: 1 })).status, 429);
  assert.ok(await RateLimit.exists({ key: /^account:cart:/ }));
});

test('placing and cancelling orders, reviews and profile photos each have their own budget', async () => {
  await allowsTwo(() => kofi.post('/api/orders').set(header).send({}));
  await allowsTwo(() => kofi.post(`/api/orders/${new mongoose.Types.ObjectId()}/cancel`).set(header).send({}));
  await allowsTwo(() => kofi.post(`/api/products/${new mongoose.Types.ObjectId()}/reviews`).set(header).send({ rating: 5, comment: 'Great' }));
  // Refused before the photo is read or sent anywhere.
  await allowsTwo(() => kofi.patch('/api/auth/profile/avatar').set(header).send({}));
});

test('admin uploads and broadcasts are limited; partners location updates are limited per partner', async () => {
  await allowsTwo(() => admin.post('/api/admin/uploads/image').set(header).send({}));
  await allowsTwo(() => admin.post('/api/admin/notifications/broadcast').set(header).send({ audience: 'customers', title: 'Hi', message: 'Hello', type: 'system' }));
  await becomePartner(admin, rider, 'rider.limits@example.com', 'Yaw Limits');
  // A different made-up delivery each time still uses the same partner's budget.
  await allowsTwo(() => rider.patch(`/api/delivery/deliveries/${new mongoose.Types.ObjectId()}/location`).set(header).send({ lat: 5.6, lng: -0.19 }));
});

test('everyday account changes have a budget per account (Phase 17), and reading does not count', async () => {
  const esi = browser(app);
  await esi.post('/api/auth/register').set(header).send({ fullName: 'Esi Budget', email: 'esi.budget@example.com', password }).expect(201);
  // Addresses, then the profile and preferences, each with its own budget.
  await allowsTwo(() => esi.post('/api/addresses').set(header).send(address));
  for (let read = 0; read < 4; read++) await esi.get('/api/addresses').expect(200);
  await allowsTwo(() => esi.patch('/api/auth/profile').set(header).send({ fullName: 'Esi Budgeted' }));
  await esi.patch('/api/auth/preferences').set(header).send({}).expect(429);
  // Notification read and dismiss changes.
  await allowsTwo(() => esi.patch('/api/notifications/read-all').set(header).send({ ids: [] }));
  await esi.get('/api/notifications').expect(200);
  // A delivery partner's profile and delivery steps, and the admin's own settings.
  await allowsTwo(() => rider.patch('/api/delivery/profile').set(header).send({ city: 'Tema' }));
  await rider.post(`/api/delivery/deliveries/${new mongoose.Types.ObjectId()}/decline`).set(header).send({}).expect(429);
  await allowsTwo(() => admin.patch('/api/admin/preferences').set(header).send({}));
  assert.ok(await RateLimit.exists({ key: /^account:address-change:/ }));
});

test(`a customer can save up to ${MAX_ADDRESSES} addresses`, async () => {
  // The usual address budget here, so the cap answers rather than the rate limit.
  const shopper = browser(createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin,
    requestLimits: { ...tight, accountChange: requestLimits.accountChange } }));
  await shopper.post('/api/auth/register').set(header).send({ fullName: 'Esi Address', email: 'esi.limits@example.com', password }).expect(201);
  await Promise.all(Array.from({ length: 5 }, (_, index) =>
    shopper.post('/api/addresses').set(header).send({ ...address, label: `Place ${index}` })));
  const saved = (await shopper.get('/api/addresses').expect(200)).body.addresses.length;
  // Adds sent at once can conflict and fail, but never go over the cap; fill up whatever is left.
  for (let index = saved; index < MAX_ADDRESSES; index++) await shopper.post('/api/addresses').set(header).send({ ...address, label: `Again ${index}` }).expect(201);
  const refused = await shopper.post('/api/addresses').set(header).send(address).expect(409);
  assert.match(refused.body.message, new RegExp(`up to ${MAX_ADDRESSES} addresses`));
  assert.equal((await shopper.get('/api/addresses')).body.addresses.length, MAX_ADDRESSES);
});
