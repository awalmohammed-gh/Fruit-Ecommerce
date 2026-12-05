import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { NOT_FOUND_MESSAGE } from '../middleware/errors.js';
import { fieldName, thingName } from '../middleware/fieldName.js';
import { header } from './partners.js';

// Error messages are shown to people as they are: plain language, never code names, status numbers or jargon.
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), secureCookies: false, sameSite: 'lax', admin: { email: 'boss@greenfarm.test', password: 'Static-admin-pass' }, email: null });
let database: MongoMemoryReplSet;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_friendly_errors_test'));
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

const technical = /[a-z][A-Z]|\b(Invalid|Route|JSON|body|header|null|undefined|boolean|object|params?)\b|\b[45]\d\d\b/;
const plain = (message: unknown) => {
  assert.equal(typeof message, 'string');
  assert.doesNotMatch((message as string).replaceAll('GreenFarm', 'the shop'), technical);
};

test('field names read the way the form shows them', () => {
  assert.equal(fieldName('fullName'), 'Full name');
  assert.equal(fieldName('addressLine1'), 'Address line 1');
  assert.equal(fieldName('deliveryWindow'), 'Delivery window');
  assert.equal(fieldName('Order ID'), 'Order ID');
  assert.equal(thingName('productId'), 'product');
  assert.equal(thingName('Order ID'), 'order');
});

test('common failures answer in plain language', async () => {
  const unknown = await request(app).get('/api/no-such-page').expect(404);
  assert.deepEqual(unknown.body, { message: NOT_FOUND_MESSAGE });

  const broken = await request(app).post('/api/auth/login').set(header).set('Content-Type', 'application/json').send('{"email":').expect(400);
  plain(broken.body.message);

  const forged = await request(app).post('/api/auth/logout').expect(403);
  plain(forged.body.message);
  const foreign = await request(app).get('/api/products').set('Origin', 'https://evil.example').expect(403);
  plain(foreign.body.message);

  const missingName = await request(app).post('/api/auth/register').set(header).send({ email: 'ama@example.com', password: 'Test-password-123' }).expect(400);
  assert.equal(missingName.body.message, 'Full name is required');

  const shortPassword = await request(app).post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.com', password: 'short' }).expect(400);
  assert.equal(shortPassword.body.message, 'Password must be at least 8 characters long');

  const badPrice = await request(app).get('/api/products?minPrice=9&maxPrice=2').expect(400);
  plain(badPrice.body.message);
});
