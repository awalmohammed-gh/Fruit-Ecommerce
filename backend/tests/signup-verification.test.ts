import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import PendingSignup from '../models/PendingSignup.js';
import RateLimit from '../models/RateLimit.js';
import User from '../models/User.js';
import { requestLimits } from '../config/rateLimits.js';
import type { OutgoingEmail } from '../services/smtp.js';
import { browser } from './agent.js';
import { header } from './partners.js';

// A test transport: emails are kept in memory. `failNext` makes the next send fail, like an SMTP outage.
const outbox: OutgoingEmail[] = [];
let failNext = false;
const email = { from: 'GreenFarm <no-reply@greenfarm.test>', transport: { name: 'memory', send: async (message: OutgoingEmail) => {
  if (failNext) { failNext = false; throw new Error('SMTP is down'); }
  outbox.push(message);
} } };
const adminLogin = { email: 'boss@greenfarm.test', password: 'Static-admin-pass' };
const base = { jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax' as const, admin: adminLogin, origins: ['https://shop.greenfarm.test'] };
const app = createApp({ ...base, email });
const password = 'Fresh-pass-123';
const details = { fullName: 'Ama Owusu', email: 'ama@example.com', phone: '0241234567', password };
let database: MongoMemoryReplSet;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_signup_test'));
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });
beforeEach(async () => {
  outbox.length = 0; failNext = false;
  await Promise.all([User.deleteMany({}), PendingSignup.deleteMany({}), RateLimit.deleteMany({})]);
});

const register = (body: object = details, target = app) => request(target).post('/api/auth/register').set(header).send(body);
const verify = (code: unknown, secret: unknown = password) => request(app).post('/api/auth/register/verify').set(header).send({ email: details.email, code, password: secret });
const resend = (address = details.email) => request(app).post('/api/auth/register/resend').set(header).send({ email: address });
const codeFrom = (message: OutgoingEmail) => /^\s*(\d{6})\s*$/m.exec(message.text)![1]!;
const wrongCode = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
// Moves the latest code's send time back, as if the minute's wait had passed.
const waitPassed = () => PendingSignup.updateMany({}, { $set: { sentAt: new Date(Date.now() - 61_000) } });

test('sign-up emails a code and creates no account until the code is entered', async () => {
  const started = await register({ ...details, email: '  AMA@Example.com ', role: 'admin', isActive: false }).expect(202);
  assert.equal(started.body.verification.email, 'ama@example.com');
  assert.equal(started.body.verification.resendIn, 60);
  assert.ok(Math.abs(new Date(started.body.verification.expiresAt).getTime() - Date.now() - 10 * 60_000) < 10_000);
  assert.equal(started.headers['set-cookie'], undefined, 'not signed in yet');
  assert.equal(await User.countDocuments(), 0, 'no account before the code');

  assert.equal(outbox.length, 1);
  const message = outbox[0]!;
  const code = codeFrom(message);
  assert.equal(message.to, 'ama@example.com');
  assert.equal(message.subject, `${code} is your GreenFarm code`);
  assert.match(message.text, /^Hi Ama,/);
  assert.match(message.text, /expires in 10 minutes/);
  assert.match(message.html, new RegExp(`>${code}</p>`));
  assert.doesNotMatch(message.text + message.html, /—/);

  // Neither the code nor the password is stored as typed.
  const stored = await PendingSignup.findOne().select('+passwordHash +codeHash').lean();
  assert.equal(JSON.stringify(stored).includes(code), false);
  assert.equal(JSON.stringify(stored).includes(password), false);

  const shopper = browser(app);
  const created = await shopper.post('/api/auth/register/verify').set(header).send({ email: 'Ama@example.com', code: `${code.slice(0, 3)} ${code.slice(3)}`, password }).expect(201);
  assert.equal(created.body.user.email, 'ama@example.com');
  assert.equal(created.body.user.fullName, 'Ama Owusu');
  assert.equal(created.body.user.phone, '0241234567');
  assert.equal(created.body.user.role, 'user', 'extra fields from the form are ignored');
  assert.equal(created.body.user.isActive, true);
  assert.equal((await shopper.get('/api/auth/me').expect(200)).body.user.email, 'ama@example.com', 'signed in');
  assert.equal(await PendingSignup.countDocuments(), 0, 'the waiting sign-up is gone');

  // The password chosen at sign-up works (hashed once, not twice), and the code can't be used again.
  await request(app).post('/api/auth/login').set(header).send({ email: 'ama@example.com', password }).expect(200);
  assert.equal((await verify(code).expect(400)).body.reason, 'restart');
});

test('wrong codes count down, and the fifth locks the code until a new one is sent', async () => {
  await register().expect(202);
  const code = codeFrom(outbox[0]!);
  const wrong = wrongCode(code);
  for (const left of [4, 3, 2, 1]) {
    const response = await verify(wrong).expect(400);
    assert.equal(response.body.reason, 'wrong');
    assert.match(response.body.message, new RegExp(`${left} tr(y|ies) left`));
  }
  assert.equal((await verify(wrong).expect(400)).body.reason, 'locked');
  assert.equal((await verify(code).expect(400)).body.reason, 'locked', 'even the right code, once locked');
  assert.equal(await User.countDocuments(), 0);

  await waitPassed();
  await resend().expect(200);
  await verify(codeFrom(outbox[1]!)).expect(201);
});

test('tries at the same moment cannot get past the limit', async () => {
  await register().expect(202);
  const wrong = wrongCode(codeFrom(outbox[0]!));
  const responses = await Promise.all(Array.from({ length: 12 }, () => verify(wrong)));
  assert.equal(responses.filter((response) => response.body.reason === 'wrong').length, 4);
  assert.equal(responses.filter((response) => response.body.reason === 'locked').length, 8);
  assert.equal((await PendingSignup.findOne().lean())!.attempts, 5);
});

test('the right code sent twice at once creates exactly one account', async () => {
  await register().expect(202);
  const code = codeFrom(outbox[0]!);
  const statuses = (await Promise.all([verify(code), verify(code), verify(code)])).map((response) => response.status).sort();
  assert.equal(statuses.filter((status) => status === 201).length, 1);
  assert.ok(statuses.every((status) => status === 201 || status === 400));
  assert.equal(await User.countDocuments(), 1);
});

test('codes expire after 10 minutes', async () => {
  await register().expect(202);
  await PendingSignup.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await verify(codeFrom(outbox[0]!)).expect(400)).body.reason, 'expired');
  assert.equal(await User.countDocuments(), 0);
});

test('a new code waits a minute, replaces the old one, and is limited per address', async () => {
  await register().expect(202);
  const first = codeFrom(outbox[0]!);
  const early = await resend().expect(429);
  assert.match(early.body.message, /wait \d+ seconds?/);
  assert.ok(Number(early.headers['retry-after']) > 0);
  assert.equal(outbox.length, 1);

  await waitPassed();
  const again = await resend().expect(200);
  assert.equal(again.body.verification.email, 'ama@example.com');
  const second = codeFrom(outbox[1]!);
  if (second !== first) assert.equal((await verify(first).expect(400)).body.reason, 'wrong', 'the old code stops working');

  // Five codes an hour to one address, however they are asked for.
  for (let sent = 2; sent < requestLimits.signUpEmail.max; sent++) { await waitPassed(); await resend().expect(200); }
  await waitPassed();
  assert.match((await resend().expect(429)).body.message, /try again in an hour/);
  assert.equal(outbox.length, requestLimits.signUpEmail.max);

  assert.equal((await resend('nobody@example.com').expect(400)).body.reason, 'restart');
});

test('filling the form in again within the minute keeps the code and takes the new details', async () => {
  await register().expect(202);
  const code = codeFrom(outbox[0]!);
  await register({ ...details, fullName: 'Ama K. Owusu', password: 'Changed-pass-456' }).expect(202);
  assert.equal(outbox.length, 1, 'no second email');
  const created = await verify(code, 'Changed-pass-456').expect(201);
  assert.equal(created.body.user.fullName, 'Ama K. Owusu');
  await request(app).post('/api/auth/login').set(header).send({ email: details.email, password: 'Changed-pass-456' }).expect(200);
});

test("a stranger who fills in the form with somebody else's email can't put their own password on that account", async () => {
  await register().expect(202);
  const code = codeFrom(outbox[0]!);
  // Within the minute the code stays the same, so the owner of the email types it as usual.
  await register({ ...details, fullName: 'A Stranger', password: 'Strangers-pass-1' }).expect(202);
  const refused = await verify(code).expect(400);
  assert.equal(refused.body.reason, 'changed');
  assert.equal((await verify(code, null).expect(400)).body.reason, 'changed', 'a page opened before this check');
  assert.equal(await User.countDocuments(), 0, 'no account with a password its owner did not choose');

  // Filling the form in again puts the owner's own details back.
  await register().expect(202);
  await verify(code).expect(201);
  await request(app).post('/api/auth/login').set(header).send({ email: details.email, password: 'Strangers-pass-1' }).expect(401);
  await request(app).post('/api/auth/login').set(header).send({ email: details.email, password }).expect(200);
});

test('registered and admin addresses are refused before any email is sent', async () => {
  await register().expect(202);
  await verify(codeFrom(outbox[0]!)).expect(201);
  outbox.length = 0;
  assert.equal((await register().expect(409)).body.message, 'This email is already registered');
  await register({ ...details, email: adminLogin.email }).expect(409);
  assert.equal(outbox.length, 0);
});

test('invalid details and malformed codes are rejected before anything is stored or sent', async () => {
  await register({ ...details, password: 'short' }).expect(400);
  await register({ ...details, fullName: '' }).expect(400);
  await register({ ...details, email: 'not-an-email' }).expect(400);
  assert.equal(outbox.length, 0);
  assert.equal(await PendingSignup.countDocuments(), 0);
  await register().expect(202);
  for (const code of ['12345', '1234567', 'abcdef', 123456, null]) {
    assert.match((await verify(code).expect(400)).body.message, /6-digit code/);
  }
  assert.equal((await PendingSignup.findOne().lean())!.attempts, 0, 'malformed codes use no tries');
});

test('when the email cannot be sent, the shopper is told and may try again at once', async () => {
  failNext = true;
  const failed = await register().expect(503);
  assert.match(failed.body.message, /couldn't send the code/);
  await register().expect(202);
  await verify(codeFrom(outbox[0]!)).expect(201);
});

test('production without email turns sign-up off rather than creating unconfirmed accounts', async () => {
  const production = createApp({ ...base, secureCookies: true, email: null });
  assert.equal((await register(details, production).expect(503)).body.message, "Creating an account isn't available right now. Please try again later.");
  assert.equal(await User.countDocuments(), 0);
  // Development without email keeps the one-step sign-up.
  const development = createApp({ ...base, email: null });
  await register(details, development).expect(201);
});
