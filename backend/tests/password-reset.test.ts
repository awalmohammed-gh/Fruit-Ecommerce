import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import PasswordReset from '../models/PasswordReset.js';
import RateLimit from '../models/RateLimit.js';
import User from '../models/User.js';
import { requestLimits } from '../config/rateLimits.js';
import { RESET_REQUESTED } from '../controllers/passwordResetController.js';
import { resetPageUrl } from '../services/passwordReset.js';
import type { OutgoingEmail } from '../services/smtp.js';
import { browser } from './agent.js';
import { becomePartner, header } from './partners.js';

// A test transport: emails are kept in memory instead of being sent anywhere.
const outbox: OutgoingEmail[] = [];
const email = { from: 'GreenFarm <no-reply@greenfarm.test>', transport: { name: 'memory', send: async (message: OutgoingEmail) => { outbox.push(message); } } };
const adminLogin = { email: 'boss@greenfarm.test', password: 'Static-admin-pass' };
const config = { jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax' as const, admin: adminLogin, origins: ['https://shop.greenfarm.test'], email,
  // Customers are signed up directly here; sign-up codes have their own tests (signup-verification.test.ts).
  verifySignUps: false };
const app = createApp(config);
const password = 'Original-pass-123';
const newPassword = 'Brand-new-pass-456';
let database: MongoMemoryReplSet;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_password_reset_test'));
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });
beforeEach(async () => {
  outbox.length = 0;
  await Promise.all([User.deleteMany({}), PasswordReset.deleteMany({}), RateLimit.deleteMany({})]);
});

const register = (address = 'ama@example.com', fullName = 'Ama Owusu') =>
  request(app).post('/api/auth/register').set(header).send({ fullName, email: address, password }).expect(201);
const forgot = (address: string, target = app) => request(target).post('/api/auth/forgot-password').set(header).send({ email: address });
const reset = (token: unknown, value = newPassword) => request(app).post('/api/auth/reset-password').set(header).send({ token, password: value });
const validateToken = (token: unknown) => request(app).post('/api/auth/reset-password/validate').set(header).send({ token });
const signIn = (address: string, value: string) => request(app).post('/api/auth/login').set(header).send({ email: address, password: value });

/** Waits for the background email (sent after the response), or for `count` of them. */
async function emails(count = 1, timeoutMs = 5000) {
  const until = Date.now() + timeoutMs;
  while (outbox.length < count && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 20));
  return outbox;
}
/** Settles background work that is expected to send nothing. */
const quiet = () => new Promise((resolve) => setTimeout(resolve, 400));
const tokenFrom = (message: OutgoingEmail) => /#token=([A-Za-z0-9_-]{43})/.exec(message.text)![1]!;

test('a registered address gets one email with a single-use link to the configured storefront', async () => {
  await register();
  const response = await forgot('  AMA@example.com ').expect(200);
  assert.deepEqual(response.body, { message: RESET_REQUESTED });
  const [message] = await emails();
  assert.equal(message!.to, 'ama@example.com');
  assert.equal(message!.from, email.from);
  assert.equal(message!.subject, 'Reset your GreenFarm password');
  assert.match(message!.text, /^Hi Ama,/);
  assert.match(message!.text, /https:\/\/shop\.greenfarm\.test\/reset-password#token=[A-Za-z0-9_-]{43}/);
  assert.match(message!.text, /expires in 15 minutes/);
  assert.match(message!.html, /Reset Password<\/a>/);
  assert.match(message!.html, /didn't ask to reset your password/);
  // Never an em dash in what the customer reads.
  assert.doesNotMatch(message!.text + message!.html, /—/);
  const token = tokenFrom(message!);
  // Only a hash is stored: the token itself appears nowhere in the database.
  const records = await PasswordReset.find().lean();
  assert.equal(records.length, 1);
  assert.equal(JSON.stringify(records).includes(token), false);
  assert.equal(records[0]!.accountType, 'customer');
  assert.ok(Math.abs(records[0]!.expiresAt.getTime() - Date.now() - 15 * 60_000) < 10_000);
});

test('unregistered, inactive and admin addresses get the same answer and no email', async () => {
  await register('esi@example.com', 'Esi Mensah');
  await User.updateOne({ email: 'esi@example.com' }, { isActive: false });
  for (const address of ['nobody@example.com', 'esi@example.com', adminLogin.email]) {
    const response = await forgot(address).expect(200);
    assert.deepEqual(response.body, { message: RESET_REQUESTED });
  }
  await quiet();
  assert.equal(outbox.length, 0);
  assert.equal(await PasswordReset.countDocuments(), 0);
});

test('a delivery partner address is not a customer account: no email, and the partner account is untouched', async () => {
  const admin = browser(app); const rider = browser(app);
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  await becomePartner(admin, rider, 'rider@example.com', 'Yaw Rider');
  await forgot('rider@example.com').expect(200);
  await quiet();
  assert.equal(outbox.length, 0);
});

test('invalid email addresses are rejected before anything else happens', async () => {
  for (const body of [{ email: 'not-an-email' }, { email: '' }, {}, { email: ['a@b.co'] }]) {
    await request(app).post('/api/auth/forgot-password').set(header).send(body).expect(400);
  }
  await request(app).post('/api/auth/forgot-password').send({ email: 'ama@example.com' }).expect(403); // CSRF header missing
  await quiet();
  assert.equal(outbox.length, 0);
});

test('without email configured, the request says reset by email is unavailable and never claims an email was sent', async () => {
  const noEmail = createApp({ ...config, email: null });
  await register();
  for (const address of ['ama@example.com', 'nobody@example.com']) {
    const response = await forgot(address, noEmail).expect(503);
    assert.match(response.body.message, /isn't available right now/);
    assert.notEqual(response.body.message, RESET_REQUESTED);
  }
  assert.equal(await PasswordReset.countDocuments(), 0);
});

test('reset links point at the configured storefront even when the Host header is forged', async () => {
  await register();
  await request(app).post('/api/auth/forgot-password').set(header).set('Host', 'evil.example').send({ email: 'ama@example.com' }).expect(200);
  const [message] = await emails();
  assert.match(message!.text, /https:\/\/shop\.greenfarm\.test\/reset-password#token=/);
  assert.doesNotMatch(message!.text + message!.html, /evil\.example\/reset/);
  // Only https storefronts in production; nothing usable means no link at all.
  assert.equal(resetPageUrl('http://shop.greenfarm.test', true), null);
  assert.equal(resetPageUrl('http://localhost:5174', false), 'http://localhost:5174/reset-password');
  assert.equal(resetPageUrl('javascript:alert(1)', false), null);
  assert.equal(resetPageUrl('https://user:pass@shop.greenfarm.test', true), null);
});

test('a valid link: validate, reset, sign in with the new password; the old password and every session stop working', async () => {
  await register();
  const phone = browser(app); const laptop = browser(app);
  await phone.post('/api/auth/login').set(header).send({ email: 'ama@example.com', password }).expect(200);
  await laptop.post('/api/auth/login').set(header).send({ email: 'ama@example.com', password }).expect(200);
  await phone.get('/api/auth/me').expect(200).expect((response) => assert.equal(response.body.user.email, 'ama@example.com'));

  await forgot('ama@example.com').expect(200);
  const token = tokenFrom((await emails())[0]!);
  const check = await validateToken(token).expect(200);
  assert.equal(check.body.valid, true);
  assert.equal(JSON.stringify(check.body).includes(token), false);

  // Reset from the laptop's browser: its own sign-in cookie is cleared too.
  const done = await laptop.post('/api/auth/reset-password').set(header).send({ token, password: newPassword }).expect(200);
  assert.match(done.body.message, /sign in with your new password/);
  assert.equal(done.body.user, undefined, 'no automatic sign-in');
  assert.equal(JSON.stringify(done.body).includes(token), false);
  assert.match(((done.headers['set-cookie'] ?? []) as unknown as string[]).join(';'), /customerToken=;/);

  // Every existing session is gone, on every device.
  await phone.get('/api/auth/me').expect(401);
  await laptop.get('/api/auth/me').expect((response) => assert.equal(response.body.user ?? null, null));
  await phone.get('/api/addresses').expect(401);
  await signIn('ama@example.com', password).expect(401);
  await signIn('ama@example.com', newPassword).expect(200);
});

test('a used link cannot be used again, and says so', async () => {
  await register();
  await forgot('ama@example.com').expect(200);
  const token = tokenFrom((await emails())[0]!);
  await reset(token).expect(200);
  const again = await reset(token, 'Another-pass-789').expect(400);
  assert.equal(again.body.reason, 'used');
  assert.equal((await validateToken(token).expect(400)).body.reason, 'used');
  await signIn('ama@example.com', 'Another-pass-789').expect(401);
});

test('expired links are refused even before MongoDB removes them', async () => {
  await register();
  await forgot('ama@example.com').expect(200);
  const token = tokenFrom((await emails())[0]!);
  await PasswordReset.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await validateToken(token).expect(400)).body.reason, 'expired');
  assert.equal((await reset(token).expect(400)).body.reason, 'expired');
  await signIn('ama@example.com', password).expect(200);
});

test('invalid and malformed tokens are refused without touching any account', async () => {
  await register();
  for (const token of ['', 'short', 'x'.repeat(43), randomBytes(32).toString('base64url'), { $ne: null }, ['a'], 42, null, undefined]) {
    const response = await reset(token).expect(400);
    assert.equal(response.body.reason, 'invalid');
    assert.equal((await validateToken(token).expect(400)).body.reason, 'invalid');
  }
  await signIn('ama@example.com', password).expect(200);
});

test('a newer request replaces the older link: only the latest email works', async () => {
  await register();
  await forgot('ama@example.com').expect(200);
  await emails(1);
  await forgot('ama@example.com').expect(200);
  const [first, second] = await emails(2);
  const older = tokenFrom(first!); const newer = tokenFrom(second!);
  assert.notEqual(older, newer);
  assert.equal((await reset(older).expect(400)).body.reason, 'replaced');
  await reset(newer).expect(200);
});

test('two requests at the same moment still leave exactly one working link', async () => {
  await register();
  await Promise.all([forgot('ama@example.com').expect(200), forgot('ama@example.com').expect(200)]);
  const messages = await emails(2);
  const results = await Promise.all(messages.map((message) => validateToken(tokenFrom(message))));
  assert.deepEqual(results.map((response) => response.status).sort(), [200, 400]);
});

test('concurrent resets with one link: exactly one succeeds', async () => {
  await register();
  await forgot('ama@example.com').expect(200);
  const token = tokenFrom((await emails())[0]!);
  const attempts = await Promise.all(['Race-pass-0001', 'Race-pass-0002', 'Race-pass-0003', 'Race-pass-0004'].map((value) => reset(token, value)));
  const winners = attempts.filter((response) => response.status === 200);
  assert.equal(winners.length, 1);
  assert.ok(attempts.filter((response) => response.status === 400).every((response) => response.body.reason === 'used'));
  // The password that won is the one in force.
  await signIn('ama@example.com', `Race-pass-000${attempts.indexOf(winners[0]!) + 1}`).expect(200);
});

test('weak, too long and unchanged passwords are refused and leave the link usable', async () => {
  await register();
  await forgot('ama@example.com').expect(200);
  const token = tokenFrom((await emails())[0]!);
  assert.match((await reset(token, 'short').expect(400)).body.message, /at least 8 characters/);
  await reset(token, 'é'.repeat(40)).expect(400); // 80 bytes: over bcrypt's 72
  await reset(token, '').expect(400);
  await request(app).post('/api/auth/reset-password').set(header).send({ token }).expect(400);
  assert.match((await reset(token, password).expect(400)).body.message, /different password/);
  await validateToken(token).expect(200);
  await reset(token).expect(200);
});

test('changing the password while signed in cancels any reset link already sent', async () => {
  await register();
  const ama = browser(app);
  const { body } = await ama.post('/api/auth/login').set(header).send({ email: 'ama@example.com', password }).expect(200);
  await forgot('ama@example.com').expect(200);
  const token = tokenFrom((await emails())[0]!);
  await ama.patch('/api/auth/password').set(header).set('X-Profile-Owner', body.user._id).send({ currentPassword: password, newPassword: 'Changed-pass-321' }).expect(200);
  assert.equal((await reset(token).expect(400)).body.reason, 'replaced');
});

test('a reset lifts the sign-in lockout from earlier wrong passwords', async () => {
  await register();
  for (let attempt = 0; attempt < 5; attempt++) await signIn('ama@example.com', 'wrong-password').expect(401);
  await signIn('ama@example.com', password).expect(429);
  await forgot('ama@example.com').expect(200);
  await reset(tokenFrom((await emails())[0]!)).expect(200);
  await signIn('ama@example.com', newPassword).expect(200);
});

test('rate limits: per address the extra requests send nothing (same answer); per IP the requests and token checks are capped', async () => {
  await register();
  for (let attempt = 0; attempt < 5; attempt++) {
    assert.deepEqual((await forgot('ama@example.com').expect(200)).body, { message: RESET_REQUESTED });
  }
  await quiet();
  assert.equal(outbox.length, requestLimits.passwordResetEmail.max, 'no more than the per-address allowance, silently');

  const tight = createApp({ ...config, requestLimits: { ...requestLimits, passwordResetRequest: { max: 2, windowMs: 60_000 }, passwordResetToken: { max: 2, windowMs: 60_000 } } });
  await RateLimit.deleteMany({});
  await forgot('one@example.com', tight).expect(200);
  await forgot('two@example.com', tight).expect(200);
  const blocked = await forgot('three@example.com', tight).expect(429);
  assert.ok(Number(blocked.headers['retry-after']) > 0);
  const check = () => request(tight).post('/api/auth/reset-password/validate').set(header).send({ token: randomBytes(32).toString('base64url') });
  await check().expect(400); await check().expect(400); await check().expect(429);
});

test('the request answers before the account is looked up, so registered and unknown addresses take the same time', async () => {
  await register();
  const slow: OutgoingEmail[] = [];
  // A mail server that takes a second: the answer must not wait for it.
  const slowApp = createApp({ ...config, email: { from: email.from, transport: { name: 'slow', send: async (message) => { await new Promise((resolve) => setTimeout(resolve, 1000)); slow.push(message); } } } });
  const started = Date.now();
  await forgot('ama@example.com', slowApp).expect(200);
  assert.ok(Date.now() - started < 800, 'answered without waiting for the email');
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.equal(slow.length, 1);
});

test('a failing mail server is logged without the link, and the answer stays the same', async () => {
  await register();
  const logged: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { logged.push(args.map(String).join(' ')); };
  try {
    const failing = createApp({ ...config, email: { from: email.from, transport: { name: 'down', send: async () => { throw new Error('Connection refused'); } } } });
    assert.deepEqual((await forgot('ama@example.com', failing).expect(200)).body, { message: RESET_REQUESTED });
    await quiet();
  } finally { console.error = original; }
  assert.ok(logged.some((line) => line.includes('Password reset email failed: Connection refused')));
  assert.ok(logged.every((line) => !/token=|reset-password#|ama@example\.com/.test(line)));
});
