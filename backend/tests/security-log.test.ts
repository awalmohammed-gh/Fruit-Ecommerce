import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { errorHandler } from '../middleware/errors.js';
import { header } from './partners.js';

// What reaches the server log when something is refused: enough to investigate, never a secret.
const adminLogin = { email: 'boss@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 3, secureCookies: false, sameSite: 'lax', admin: adminLogin, email: null });
const password = 'Test-password-123';
let database: MongoMemoryReplSet;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_security_log_test'));
  await request(app).post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.com', password }).expect(201);
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

type Mocked = { mock: { calls: { arguments: unknown[] }[] } };
const entries = (spy: Mocked) => spy.mock.calls.map((call) => String(call.arguments[0])).filter((line) => line.startsWith('{')).map((line) => JSON.parse(line) as Record<string, string>);
const everything = (spy: Mocked) => spy.mock.calls.map((call) => call.arguments.map(String).join(' ')).join('\n');

test('failed sign-ins are logged with the account type and an email fingerprint, never the email or password', async (context) => {
  const warn = context.mock.method(console, 'warn', () => {});
  await request(app).post('/api/auth/login').set(header).send({ email: 'ama@example.com', password: 'Wrong-guess-77' }).expect(401);
  await request(app).post('/api/auth/login').set(header).send({ email: 'AMA@example.com', password: 'Wrong-guess-78' }).expect(401);
  await request(app).post('/api/auth/admin/login').set(header).send({ ...adminLogin, password: 'Wrong-admin-79' }).expect(401);
  const failed = entries(warn).filter((entry) => entry.event === 'sign-in-failed');
  assert.equal(failed.length, 3);
  assert.deepEqual(failed.map((entry) => entry.account), ['customer', 'customer', 'admin']);
  assert.equal(failed[0]!.path, '/api/auth/login');
  assert.match(failed[0]!.subject!, /^[a-f\d]{16}$/);
  assert.equal(failed[0]!.subject, failed[1]!.subject, 'the same email gives the same fingerprint, whatever its case');
  assert.notEqual(failed[0]!.subject, failed[2]!.subject);
  assert.ok(failed[0]!.ip && failed[0]!.at);
  const logged = everything(warn);
  for (const secret of ['ama@example.com', 'boss@greenfarm.test', 'Wrong-guess-77', 'Wrong-admin-79']) assert.equal(logged.includes(secret), false, secret);
  // A correct password is not a security event.
  await request(app).post('/api/auth/login').set(header).send({ email: 'ama@example.com', password }).expect(200);
  assert.equal(entries(warn).filter((entry) => entry.event === 'sign-in-failed').length, 3);
});

test('refused requests are logged: missing sign-in, CSRF header, foreign origin and rate limits, without query strings', async (context) => {
  const warn = context.mock.method(console, 'warn', () => {});
  await request(app).get('/api/admin/orders?q=private-search-text').expect(401);
  await request(app).post('/api/auth/logout').expect(403);
  await request(app).get('/api/products').set('Origin', 'https://evil.example').expect(403);
  for (let attempt = 0; attempt < 4; attempt++) await request(app).post('/api/auth/register').set(header).send({ fullName: 'X', email: `x${attempt}@example.com`, password: 'short' });
  const logged = entries(warn);
  assert.ok(logged.some((entry) => entry.event === 'unauthenticated' && entry.account === 'admin' && entry.path === '/api/admin/orders'));
  assert.ok(logged.some((entry) => entry.event === 'forbidden' && /verification header/.test(entry.reason!)));
  assert.ok(logged.some((entry) => entry.event === 'forbidden' && /Origin is not allowed/.test(entry.reason!)));
  assert.ok(logged.some((entry) => entry.event === 'rate-limited' && entry.path === '/api/auth/register'));
  assert.equal(everything(warn).includes('private-search-text'), false, 'query strings are never logged');
});

test('unexpected errors log where they happened, never their message', async (context) => {
  const error = context.mock.method(console, 'error', () => {});
  const broken = express();
  broken.get('/api/broken', () => { throw new Error('Could not save ama@example.com with password Hunter-2'); });
  broken.use(errorHandler);
  const response = await request(broken).get('/api/broken?token=abc').expect(500);
  assert.deepEqual(response.body, { message: 'Something went wrong. Please try again.' });
  const [entry] = entries(error);
  assert.equal(entry!.type, 'error');
  assert.equal(entry!.path, '/api/broken');
  assert.equal(entry!.error, 'Error');
  assert.ok(Array.isArray(entry!.frames) && entry!.frames.length > 0, 'where it happened');
  const logged = everything(error);
  for (const secret of ['ama@example.com', 'Hunter-2', 'token=abc']) assert.equal(logged.includes(secret), false, secret);
});
