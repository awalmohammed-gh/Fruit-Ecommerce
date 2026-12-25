/**
 * The second sign-in step is required (security audit GF-02): on the live site the super admin, and administrators with
 * money, seller or customer duties, work only once it is on. Covers: it is on by itself in production; until the step is
 * on every management address but the administrator's own account refuses with a clear reason; turning it on opens the
 * dashboard at once; staff without those duties aren't asked; turning it off locks again; and the way back in after
 * losing the phone (new ADMIN_PSD) works, tells the owner once by bell and email, and asks for the step again.
 * Isolated in-memory MongoDB, never the real database.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import AdminSettings from '../models/AdminSettings.js';
import Notification from '../models/Notification.js';
import { codeFor, stepAt } from '../services/twoStep.js';
import type { OutgoingEmail } from '../services/smtp.js';
import { browser } from './agent.js';

const owner = { email: 'owner@greenfarm.test', password: 'Owner-password-123' };
const jwtSecret = randomBytes(48).toString('hex');
const outbox: OutgoingEmail[] = [];
const email = { from: 'GreenFarm <no-reply@greenfarm.test>', transport: { name: 'memory', send: async (message: OutgoingEmail) => { outbox.push(message); } } };
const settings = { jwtSecret, email, authLimit: 100_000, requireAdminTwoStep: true };
const app = createApp({ ...settings, admin: owner });
const header = { 'X-GreenFarm-Request': 'true' };
const twoStep = '/api/admin/account/two-step';
type Agent = ReturnType<typeof browser>;
let db: MongoMemoryReplSet;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(db.getUri('require_two_step_test'));
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

/** Every management address, read from the route files like tests/route-guards.test.ts does. */
const routes = [
  ...[...readFileSync('routes/adminRoutes.ts', 'utf8').matchAll(/\brouter\.(get|post|put|patch|delete)\('([^']+)'/g)]
    .map(([, method, path]) => ({ method: method as 'get', path: `/api/admin${path === '/' ? '' : path}` })),
  ...[...readFileSync('routes/notificationRoutes.ts', 'utf8').matchAll(/\brouter\.(get|post|put|patch|delete)\('([^']+)'/g)]
    .map(([, method, path]) => ({ method: method as 'get', path: `/api/admin/notifications${path === '/' ? '' : path}` })),
];
/** What stays open meanwhile: the administrator's own account and settings, and a dashboard with nothing in it. */
const OWN_ACCOUNT = /^\/api\/admin\/(account|preferences|overview)(\/|$)/;

/** Every locked address that doesn't refuse with "turn on the second step", as "GET /api/admin/orders 200". */
async function notRefused(agent: Agent) {
  const found: string[] = [];
  for (const route of routes.filter(({ path }) => !OWN_ACCOUNT.test(path))) {
    const response = await agent[route.method](route.path.replace(/:\w+/g, String(new mongoose.Types.ObjectId()))).set(header);
    if (response.status !== 403 || response.body.code !== 'two-step-needed') found.push(`${route.method.toUpperCase()} ${route.path} ${response.status}`);
  }
  return found;
}

/** What the phone's app does with the letters: back to bytes, then the code for this half minute (or the next ones). */
const phone = (key: string) => {
  const bits = [...key].map((letter) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(letter).toString(2).padStart(5, '0')).join('');
  const secret = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  return (ahead = 0) => codeFor(secret, stepAt() + ahead);
};
async function turnOn(agent: Agent, password: string) {
  const { key } = (await agent.post(`${twoStep}/begin`).set(header).send({ password }).expect(200)).body as { key: string };
  const code = phone(key);
  const { body } = await agent.post(`${twoStep}/enable`).set(header).send({ code: code() }).expect(200);
  return { code, body };
}
const signIn = (agent: Agent, login: object) => agent.post('/api/auth/admin/login').set(header).send(login).expect(200);

// The owner's backup codes: an app code works only once per half minute, and these tests sign in several times in one.
let ownerBackups: string[] = [];
const ownerAgent = browser(app);

test('production requires the step by itself; a development computer and tests only when they ask', async () => {
  const live = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, authLimit: 1000, admin: owner, secureCookies: true });
  assert.equal((await browser(live).post('/api/auth/admin/login').set(header).send(owner).expect(200)).body.admin.mustTurnOnSecondStep, true);
  const local = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, authLimit: 1000, admin: owner });
  assert.equal((await browser(local).post('/api/auth/admin/login').set(header).send(owner).expect(200)).body.admin.mustTurnOnSecondStep, false);
  await AdminSettings.deleteMany({});
});

test('SUPER_ADMIN_TWO_STEP=later lets only the super admin in without it; money staff still need it', async () => {
  const later = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, authLimit: 1000, admin: owner, requireAdminTwoStep: true, superAdminTwoStepLater: true });
  const boss = browser(later);
  assert.equal((await signIn(boss, owner)).body.admin.mustTurnOnSecondStep, false);
  await boss.get('/api/admin/orders').expect(200);
  const temporaryPassword = 'Temporary-pass-123', login = { email: 'later@greenfarm.test', password: 'Later-Pass-12345' };
  await boss.post('/api/admin/administrators').set(header).send({ fullName: 'Later Staff', email: login.email, temporaryPassword, permissions: ['finance:write'] }).expect(201);
  const staff = browser(later);
  await signIn(staff, { email: login.email, password: temporaryPassword });
  const changed = await staff.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: login.password, confirmPassword: login.password }).expect(200);
  assert.equal(changed.body.admin?.mustTurnOnSecondStep ?? (await staff.get('/api/auth/admin/me').expect(200)).body.admin.mustTurnOnSecondStep, true);
  assert.equal((await staff.get('/api/admin/finance/overview').expect(403)).body.code, 'two-step-needed');
  await AdminSettings.deleteMany({});
});

test('until the step is on, the super admin reaches only their own account, with the reason', async () => {
  const { body } = await signIn(ownerAgent, owner);
  assert.equal(body.admin.mustTurnOnSecondStep, true);
  assert.equal((await ownerAgent.get('/api/auth/admin/me').expect(200)).body.admin.mustTurnOnSecondStep, true);
  assert.deepEqual(await notRefused(ownerAgent), []);
  const refused = await ownerAgent.get('/api/admin/finance/overview').expect(403);
  assert.equal(refused.body.message, 'Turn on the second sign-in step first, under Settings, Security');
  // Their own pages answer, and the dashboard is empty: no figures, counts or work.
  assert.equal((await ownerAgent.get(twoStep).expect(200)).body.required, true);
  await ownerAgent.get('/api/admin/preferences').expect(200);
  assert.deepEqual(Object.keys((await ownerAgent.get('/api/admin/overview').expect(200)).body.overview), ['generatedAt']);
  assert.deepEqual((await ownerAgent.get('/api/admin/overview/badges').expect(200)).body.badges, {});
});

test('turning it on opens the dashboard at once, and later sign-ins with a code open it too', async () => {
  const { code, body } = await turnOn(ownerAgent, owner.password);
  ownerBackups = body.backupCodes;
  assert.equal(body.admin.mustTurnOnSecondStep, false, 'the dashboard opens without signing in again');
  assert.equal(body.backupCodes.length, 10);
  await ownerAgent.get('/api/admin/orders').expect(200);
  await ownerAgent.get('/api/admin/finance/overview').expect(200);
  const elsewhere = browser(app);
  assert.equal((await signIn(elsewhere, owner)).body.needsCode, true);
  const signedIn = await signIn(elsewhere, { ...owner, code: code(1) });
  assert.equal(signedIn.body.admin.mustTurnOnSecondStep, false);
  await elsewhere.get('/api/admin/orders').expect(200);
});

test('staff with money, seller or customer duties need it; staff with other duties do not', async () => {
  // A fresh owner sign-in, so the password was typed within the last few minutes.
  const boss = browser(app);
  await signIn(boss, { ...owner, code: ownerBackups.shift() });
  const temporaryPassword = 'Temporary-pass-123';
  const staff = async (who: string, permissions: string[]) => {
    const login = { email: `${who}@greenfarm.test`, password: `${who}-Pass-12345` };
    await boss.post('/api/admin/administrators').set(header).send({ fullName: `${who} Staff`, email: login.email, temporaryPassword, permissions }).expect(201);
    const agent = browser(app);
    await signIn(agent, { email: login.email, password: temporaryPassword });
    // The temporary password comes first, as before; the password change then says the step is still to do.
    const refused = await agent.get('/api/admin/orders').expect(403);
    assert.equal(refused.body.code, 'password-change-needed');
    const changed = await agent.patch('/api/admin/account/password').set(header)
      .send({ currentPassword: temporaryPassword, newPassword: login.password, confirmPassword: login.password }).expect(200);
    return { agent, login, profile: changed.body.admin as { mustTurnOnSecondStep: boolean } };
  };

  for (const [who, permission, page] of [['Kofi', 'finance:write', '/api/admin/finance/overview'], ['Abena', 'vendors:manage', '/api/admin/vendors'], ['Yaw', 'customers:write', '/api/admin/customers']] as const) {
    const { agent, login, profile } = await staff(who, [permission]);
    assert.equal(profile.mustTurnOnSecondStep, true, `${permission} needs the step`);
    assert.equal((await agent.get(page).expect(403)).body.code, 'two-step-needed');
    assert.equal((await turnOn(agent, login.password)).body.admin.mustTurnOnSecondStep, false);
    await agent.get(page).expect(200);
  }

  const { agent, profile } = await staff('Esi', ['orders:read', 'catalog:write', 'delivery:write']);
  assert.equal(profile.mustTurnOnSecondStep, false, 'orders, products and deliveries alone do not need it');
  assert.equal((await agent.get(twoStep).expect(200)).body.required, false);
  await agent.get('/api/admin/orders').expect(200);
});

test('turning it off where it is required locks the dashboard again until it is back on', async () => {
  const { body } = await ownerAgent.post(`${twoStep}/disable`).set(header).send({ password: owner.password, code: ownerBackups.shift() }).expect(200);
  assert.equal(body.admin.mustTurnOnSecondStep, true);
  assert.equal((await ownerAgent.get('/api/admin/orders').expect(403)).body.code, 'two-step-needed');
  ownerBackups = (await turnOn(ownerAgent, owner.password)).body.backupCodes;
  await ownerAgent.get('/api/admin/orders').expect(200);
});

test('a new ADMIN_PSD still lets the owner in without the phone, tells them once by bell and email, and asks for the step again', async () => {
  const newPassword = { email: owner.email, password: 'Owner-new-password-456' };
  const restarted = createApp({ ...settings, admin: newPassword });
  outbox.length = 0;
  const agent = browser(restarted);
  const { body } = await agent.post('/api/auth/admin/login').set(header).send(newPassword).expect(200);
  assert.equal(body.needsCode, undefined, 'no code is asked: the phone may be lost');
  assert.equal(body.admin.mustTurnOnSecondStep, true);
  assert.equal((await agent.get('/api/admin/orders').expect(403)).body.code, 'two-step-needed');

  const alerts = await Notification.find({ title: 'Second sign-in step switched off' }).lean();
  assert.equal(alerts.length, 1);
  assert.match(alerts[0]!.message, /owner@greenfarm\.test/);
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0]!.to, owner.email);
  assert.equal(outbox[0]!.subject, 'The second sign-in step was switched off');
  // The old step stays for a server that still has the old settings and shares the database: there it still asks the code.
  assert.equal((await browser(app).post('/api/auth/admin/login').set(header).send(owner).expect(200)).body.needsCode, true);
  assert.equal(outbox.length, 1);

  // Once only: signing in again tells nobody again.
  await browser(restarted).post('/api/auth/admin/login').set(header).send(newPassword).expect(200);
  assert.equal(await Notification.countDocuments({ title: 'Second sign-in step switched off' }), 1);
  assert.equal(outbox.length, 1);
  // A wrong password never removes a step or tells anyone.
  await browser(restarted).post('/api/auth/admin/login').set(header).send({ ...newPassword, password: 'Not-the-password-1' }).expect(401);
  assert.equal(outbox.length, 1);
});
