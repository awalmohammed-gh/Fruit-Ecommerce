import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import PasswordReset from '../models/PasswordReset.js';
import RateLimit from '../models/RateLimit.js';
import type { OutgoingEmail } from '../services/smtp.js';
import { browser } from './agent.js';
import { becomePartner, header, partnerPassword } from './partners.js';

// A delivery partner changes their own password, or resets a forgotten one by email. Customers' resets: password-reset.test.ts.
const outbox: OutgoingEmail[] = [];
const email = { from: 'GreenFarm <no-reply@greenfarm.test>', transport: { name: 'memory', send: async (message: OutgoingEmail) => { outbox.push(message); } } };
const adminLogin = { email: 'boss@greenfarm.test', password: 'Static-admin-pass' };
const loginLockout = 3;
const config = { loginLockout, jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax' as const, admin: adminLogin, origins: ['https://shop.greenfarm.test'], email,
  // Customers are signed up directly here; sign-up codes have their own tests (signup-verification.test.ts).
  verifySignUps: false };
const app = createApp(config);
const riderEmail = 'rider@example.com';
const newPassword = 'Brand-new-pass-456';
let database: MongoMemoryReplSet;
let rider: ReturnType<typeof browser>;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_rider_password_test'));
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });
beforeEach(async () => {
  outbox.length = 0;
  await Promise.all([DeliveryPartner.deleteMany({}), PasswordReset.deleteMany({}), RateLimit.deleteMany({})]);
  const admin = browser(app);
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  rider = browser(app);
  await becomePartner(admin, rider, riderEmail, 'Yaw Rider');
});

const signIn = (password: string, from: Pick<ReturnType<typeof browser>, 'post'> = browser(app)) => from.post('/api/delivery/login').set(header).send({ email: riderEmail, password });
const change = (currentPassword: string, next = newPassword) => rider.patch('/api/delivery/password').set(header).send({ currentPassword, newPassword: next });
const forgot = (email = riderEmail) => request(app).post('/api/delivery/forgot-password').set(header).send({ email });
const reset = (token: string, password = newPassword, base = '/api/delivery') => request(app).post(`${base}/reset-password`).set(header).send({ token, password });
/** Asks for a link and returns its token, or null when no email was sent within a moment. */
async function linkToken() {
  const before = outbox.length;
  await forgot().expect(200);
  for (const until = Date.now() + 3000; outbox.length === before && Date.now() < until;) await new Promise((resolve) => setTimeout(resolve, 20));
  return /#token=([A-Za-z0-9_-]{43})/.exec(outbox[before]?.text ?? '')?.[1] ?? null;
}

test('a rider changes their password: this phone stays signed in, the other is signed out', async () => {
  const otherPhone = browser(app);
  await signIn(partnerPassword, otherPhone).expect(200);
  await change(partnerPassword).expect(200);
  await rider.get('/api/delivery/profile').expect(200);
  await otherPhone.get('/api/delivery/profile').expect(401);
  await signIn(partnerPassword).expect(401);
  await signIn(newPassword).expect(200);
});

test('changing needs the current password, a different new one and a signed-in rider', async () => {
  assert.equal((await change('Wrong-pass-123').expect(400)).body.message, 'Current password is incorrect');
  await change(partnerPassword, 'short').expect(400);
  await change(partnerPassword, partnerPassword).expect(400);
  await request(app).patch('/api/delivery/password').set(header).send({ currentPassword: partnerPassword, newPassword }).expect(401);
  await signIn(partnerPassword).expect(200);
});

test('guessing the current password is paused, also for the right one', async () => {
  for (let guess = 0; guess < loginLockout; guess += 1) await change('Wrong-pass-123').expect(400);
  await change(partnerPassword).expect(429);
});

test('a forgotten password: the emailed link opens the rider page, works once and signs out every phone', async () => {
  const token = await linkToken();
  assert.ok(token);
  assert.match(outbox[0]!.text, /\/delivery-partner\/reset-password#token=/);
  assert.match(outbox[0]!.text, /delivery partner account/);
  await request(app).post('/api/delivery/reset-password/validate').set(header).send({ token }).expect(200);
  await reset(token).expect(200);
  await rider.get('/api/delivery/profile').expect(401);
  await signIn(partnerPassword).expect(401);
  await signIn(newPassword).expect(200);
  assert.equal((await reset(token, 'Another-pass-789').expect(400)).body.reason, 'used');
});

test('one email with two accounts: each link changes only its own password', async () => {
  await request(app).post('/api/auth/register').set(header).send({ fullName: 'Yaw Rider', email: riderEmail, password: 'Shopping-pass-1' }).expect(201);
  const riderToken = await linkToken();
  assert.ok(riderToken);
  assert.equal((await reset(riderToken, newPassword, '/api/auth').expect(400)).body.reason, 'invalid');
  await reset(riderToken).expect(200);
  const shopSignIn = (password: string) => request(app).post('/api/auth/login').set(header).send({ email: riderEmail, password });
  await shopSignIn(newPassword).expect(401);
  await shopSignIn('Shopping-pass-1').expect(200);
});

test('changing the password cancels a link already sent', async () => {
  const token = await linkToken();
  assert.ok(token);
  await change(partnerPassword).expect(200);
  assert.equal((await reset(token, 'Another-pass-789').expect(400)).body.reason, 'replaced');
});

test('a rider who is suspended or not activated gets the usual answer but no link, and an earlier link stops working', async () => {
  const token = await linkToken();
  assert.ok(token);
  const { message } = (await forgot('nobody@example.com').expect(200)).body;
  await DeliveryPartner.updateOne({ email: riderEmail }, { applicationStatus: 'Suspended' });
  assert.equal((await forgot().expect(200)).body.message, message);
  assert.equal((await reset(token).expect(400)).body.reason, 'invalid');
  await DeliveryPartner.updateOne({ email: riderEmail }, { applicationStatus: 'Approved', accountActivated: false });
  assert.equal(await linkToken(), null);
  assert.equal(outbox.length, 1);
});
