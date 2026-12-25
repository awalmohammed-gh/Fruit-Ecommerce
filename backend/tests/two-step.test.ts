/**
 * The administrators' second sign-in step (services/twoStep.ts). Covers: the codes match the standard; turning it on needs
 * the password and a first code, and ends other sign-ins; a password alone then signs nobody in; a code or backup code
 * works once, even twice at the same moment; wrong codes lock the sign-in; the database holds no usable secret; both
 * ways back in; and that nobody else can touch it. Isolated in-memory MongoDB, never the real database.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import AdminSettings from '../models/AdminSettings.js';
import RateLimit from '../models/RateLimit.js';
import Session from '../models/Session.js';
import { codeFor, stepAt } from '../services/twoStep.js';
import { browser } from './agent.js';

const credentials = { email: 'owner@greenfarm.test', password: 'Owner-password-123' };
const settings = { jwtSecret: randomBytes(48).toString('hex'), email: null, authLimit: 1000 };
const app = createApp({ ...settings, admin: credentials });
const header = { 'X-GreenFarm-Request': 'true' };
const url = '/api/admin/account/two-step';
let db: MongoMemoryReplSet;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(db.getUri('two_step_test'));
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });
beforeEach(async () => { await Promise.all([RateLimit.deleteMany({}), AdminSettings.updateMany({}, { $unset: { twoStep: 1 } })]); });

const signIn = (agent = browser(app), body: object = {}, status = 200) => agent.post('/api/auth/admin/login').set(header).send({ ...credentials, ...body }).expect(status);
const signedIn = async (agent: ReturnType<typeof browser>) => (await agent.get(url)).status === 200;
/** What the phone's app does with the letters: back to bytes, then the code for a half minute (0 is now, 1 the next). */
const phone = (key: string) => {
  const bits = [...key].map((letter) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(letter).toString(2).padStart(5, '0')).join('');
  const secret = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  return (ahead = 0) => codeFor(secret, stepAt() + ahead);
};
const turnOn = async (agent: ReturnType<typeof browser>, password = credentials.password) => {
  const { key, link } = (await agent.post(`${url}/begin`).set(header).send({ password }).expect(200)).body as { key: string; link: string };
  const code = phone(key);
  const { backupCodes } = (await agent.post(`${url}/enable`).set(header).send({ code: code() }).expect(200)).body as { backupCodes: string[] };
  return { key, link, code, backupCodes };
};

test('the codes are the ones the standard gives (RFC 6238, appendix B)', () => {
  const secret = Buffer.from('12345678901234567890');
  assert.deepEqual([59, 1111111109, 1234567890, 20000000000].map((seconds) => codeFor(secret, stepAt(seconds * 1000))), ['287082', '081804', '005924', '353130']);
});

test('turning it on needs the password and a first code, ends other sign-ins, and stores nothing usable', async () => {
  const owner = browser(app), elsewhere = browser(app);
  await signIn(owner); await signIn(elsewhere);
  await browser(app).get(url).expect(401);
  assert.deepEqual((await owner.get(url).expect(200)).body, { on: false, backupCodesLeft: 0, required: false });
  await owner.post(`${url}/begin`).set(header).send({ password: 'not-the-password' }).expect(400);
  await owner.post(`${url}/enable`).set(header).send({ code: '123456' }).expect(400);
  // Started but not finished: a password is still enough, so nobody is locked out half way.
  await owner.post(`${url}/begin`).set(header).send({ password: credentials.password }).expect(200);
  assert.ok((await signIn()).body.admin);

  const { key, link, backupCodes } = await turnOn(owner);
  assert.match(link, new RegExp(`^otpauth://totp/GreenFarm%3Aowner%40greenfarm\\.test\\?secret=${key}&issuer=GreenFarm$`));
  assert.equal(new Set(backupCodes).size, 10);
  assert.deepEqual((await owner.get(url).expect(200)).body, { on: true, backupCodesLeft: 10, required: false });
  assert.equal(await signedIn(elsewhere), false, 'signed in with a password alone: ended');
  await owner.post(`${url}/begin`).set(header).send({ password: credentials.password }).expect(409);

  const record = JSON.stringify(await AdminSettings.findOne({ email: credentials.email }).select('+twoStep').lean());
  for (const secret of [key, ...backupCodes, ...backupCodes.map((code) => code.replace('-', ''))]) assert.ok(!record.includes(secret));
  assert.doesNotMatch(JSON.stringify((await owner.get('/api/auth/admin/me').expect(200)).body), /twoStep|secret|backup/i);
});

test('a password alone signs nobody in, and each code works once', async () => {
  const owner = browser(app);
  await signIn(owner);
  const { code, backupCodes } = await turnOn(owner);
  const sessions = await Session.countDocuments({ accountType: 'admin' });
  const half = await signIn();
  assert.deepEqual(half.body, { needsCode: true });
  assert.equal(half.headers['set-cookie'], undefined);
  assert.equal(await Session.countDocuments({ accountType: 'admin' }), sessions);
  // A wrong password says so, and never mentions the code.
  assert.equal((await signIn(browser(app), { password: 'wrong-password', code: code(1) }, 401)).body.message, 'Admin email or password is incorrect');
  await signIn(browser(app), { code: code() }, 401); // the one that turned it on

  const next = code(1), both = await Promise.all([1, 2].map(() => browser(app).post('/api/auth/admin/login').set(header).send({ ...credentials, code: next })));
  assert.deepEqual(both.map(({ status }) => status).sort(), [200, 401], 'the same code twice at once');
  await RateLimit.deleteMany({});

  const visitor = browser(app);
  assert.ok((await signIn(visitor, { code: ` ${backupCodes[0]!.toLowerCase()} ` })).body.admin);
  assert.equal((await visitor.get(url).expect(200)).body.backupCodesLeft, 9);
  await signIn(browser(app), { code: backupCodes[0] }, 401);
  for (const odd of [123456, ['1'], { $ne: '' }]) await signIn(browser(app), { code: odd }, 400);
});

test('wrong codes lock the sign-in, and the right password does not reset the count', async () => {
  const owner = browser(app);
  await signIn(owner);
  const { backupCodes } = await turnOn(owner);
  await RateLimit.deleteMany({});
  for (let tries = 0; tries < 5; tries++) { await signIn(browser(app), {}); await signIn(browser(app), { code: 'AAAAA-AAAAA' }, 401); }
  await signIn(browser(app), { code: backupCodes[0] }, 429);
});

test('turning it off needs the password and a code', async () => {
  const owner = browser(app);
  await signIn(owner);
  const { backupCodes } = await turnOn(owner);
  const off = (body: object, status: number) => owner.post(`${url}/disable`).set(header).send(body).expect(status);
  await off({ password: credentials.password }, 400);
  await off({ password: credentials.password, code: '000' }, 400);
  await off({ password: 'not-the-password', code: backupCodes[0] }, 400);
  assert.equal((await owner.get(url)).body.on, true);
  const { admin, ...turnedOff } = (await off({ password: credentials.password, code: backupCodes[0] }, 200)).body;
  assert.deepEqual(turnedOff, { on: false, backupCodesLeft: 0, required: false });
  assert.equal(admin.mustTurnOnSecondStep, false, 'not required in this test app, so nothing is locked');
  assert.ok((await signIn()).body.admin);
});

test('the ways back in: new sign-in details on the server, and a temporary password for other administrators', async () => {
  const owner = browser(app);
  await signIn(owner);
  await turnOn(owner);
  const changed = { ...credentials, password: 'A-new-server-password-1' };
  const restarted = createApp({ ...settings, admin: changed });
  assert.ok((await browser(restarted).post('/api/auth/admin/login').set(header).send(changed).expect(200)).body.admin, 'no code asked for');

  const helper = { email: 'helper@greenfarm.test', password: 'Helper-password-123' };
  const operators = '/api/admin/administrators';
  const made = await owner.post(operators).set(header).send({ email: helper.email, fullName: 'Kofi Helper', temporaryPassword: 'Temporary-pass-123', permissions: ['orders:read'] }).expect(201);
  const kofi = browser(app);
  await signIn(kofi, { email: helper.email, password: 'Temporary-pass-123' });
  await kofi.post(`${url}/begin`).set(header).send({ password: 'Temporary-pass-123' }).expect(403); // that password is changed first
  await kofi.patch('/api/admin/account/password').set(header).send({ currentPassword: 'Temporary-pass-123', newPassword: helper.password, confirmPassword: helper.password }).expect(200);
  await turnOn(kofi, helper.password);
  assert.equal((await owner.get(url).expect(200)).body.on, true, "each administrator's own");
  assert.deepEqual((await signIn(browser(app), helper)).body, { needsCode: true });
  const newKey = createApp({ ...settings, jwtSecret: randomBytes(48).toString('hex'), admin: credentials });
  assert.ok((await browser(newKey).post('/api/auth/admin/login').set(header).send(helper).expect(200)).body.admin, 'a new server secret locks nobody out');
  await owner.patch(`${operators}/${made.body.administrator._id}`).set(header).send({ temporaryPassword: 'Temporary-pass-456' }).expect(200);
  assert.ok((await signIn(browser(app), { email: helper.email, password: 'Temporary-pass-456' })).body.admin);
});
