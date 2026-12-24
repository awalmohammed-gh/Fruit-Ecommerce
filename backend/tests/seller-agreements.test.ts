/**
 * New wording of the seller agreements for businesses that already sell (controllers/sellerAgreementController.ts,
 * services/vendorAgreements.ts). Covers: the public terms page says what the agreements say; only the owner accepts, all
 * of it, at the version on screen; earlier acceptances are kept; the Super Admin sees who is missing and reminds them.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { COMMISSION_NOTICE_DAYS, PAYMENT_DAYS, SELLER_AGREEMENTS } from '../config/sellerAgreements.js';
import { SELLER_TERMS_VERSION } from '../config/sellerTerms.js';
import Notification from '../models/Notification.js';
import Vendor from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import VendorMembership from '../models/VendorMembership.js';
import type { OutgoingEmail } from '../services/smtp.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const outbox: OutgoingEmail[] = [];
const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({
  jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin, origins: ['https://shop.greenfarm.test'],
  verifySignUps: false, email: { from: 'GreenFarm <orders@greenfarm.test>', transport: { name: 'memory', send: async (message: OutgoingEmail) => { outbox.push(message); } } },
});
const admin = browser(app), owner = browser(app), manager = browser(app), stranger = browser(app);
let database: MongoMemoryReplSet, lakeId: mongoose.Types.ObjectId;
const old = new Date('2026-12-19T10:00:00Z');
const all = SELLER_AGREEMENTS.map(({ key, version }) => ({ key, version }));
const unchanged = SELLER_AGREEMENTS.filter(({ version }) => version === '2026-12-19').map(({ key }) => key);
const accept = (accepted: unknown, agent = owner) => agent.post('/api/vendors/lake-farm/agreements').set(header).send({ accepted });
const list = async (agent = owner) => (await agent.get('/api/vendors/lake-farm/agreements').expect(200)).body as { canAccept: boolean; agreements: { key: string; acceptedAt: string | null }[] };
const asked = async (agent = owner) => (await agent.get('/api/vendors/mine').expect(200)).body.vendors[0];

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_seller_agreements_test'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  const join = async (agent: typeof admin, name: string, email: string) => (await agent.post('/api/auth/register').set(header).send({ fullName: name, email, password: 'Test-password-123' }).expect(201)).body.user._id;
  const esi = await join(owner, 'Esi Lake', 'esi@example.com');
  // Accepted everything as it read on 19 December, when the business applied.
  lakeId = (await Vendor.create({ name: 'Lake Farm Produce', slug: 'lake-farm', status: 'approved', ownerId: esi, administration: { phone: '0200000001', termsVersion: '2026-12-19', termsAcceptedAt: old,
    agreements: [...unchanged, 'seller-terms', 'fees', 'cancellations-refunds'].map((key) => ({ key, version: '2026-12-19', acceptedAt: old })) } }))._id;
  await Vendor.create({ name: 'Hill Farm', slug: 'hill-farm', status: 'approved' });
  await Vendor.create({ name: 'Not yet', slug: 'not-yet', status: 'pending' });
  for (const [userId, role] of [[esi, 'owner'], [await join(manager, 'Kofi Helper', 'kofi@example.com'), 'manager']]) await VendorMembership.create({ vendorId: lakeId, userId, role, status: 'active' });
  await join(stranger, 'Other Person', 'other@example.com');
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('the public terms page says the same as the agreements about money', () => {
  const page = readFileSync(new URL('../../frontend/src/pages/sellerCenter/SellerTerms.tsx', import.meta.url), 'utf8');
  assert.ok(page.includes(`TERMS_UPDATED = "${SELLER_TERMS_VERSION}"`));
  for (const { key, points } of SELLER_AGREEMENTS.filter((entry) => ['your-money', 'fees', 'payments', 'cancellations-refunds'].includes(entry.key)))
    for (const point of points) assert.ok(page.includes(JSON.stringify(point)), `${key}: ${point}`);
  assert.deepEqual([COMMISSION_NOTICE_DAYS, PAYMENT_DAYS], [7, 7]);
  assert.doesNotMatch(JSON.stringify(SELLER_AGREEMENTS), /no seller fees|no commission/i);
});

test('the owner is asked for what changed, and only the owner can accept it', async () => {
  const changed = SELLER_AGREEMENTS.length - unchanged.length;
  assert.equal(changed, 5);
  const mine = await asked();
  assert.deepEqual([mine.agreementsToAccept, 'administration' in mine, JSON.stringify(mine).includes('0200000001')], [changed, false, false]);
  assert.equal('agreementsToAccept' in (await asked(manager)), false);
  const seen = await list();
  assert.deepEqual([seen.canAccept, seen.agreements.filter((entry) => !entry.acceptedAt).length], [true, changed]);
  assert.equal((await list(manager)).canAccept, false);
  await accept(all, manager).expect(403);
  await accept(all, stranger).expect(404);
  await stranger.get('/api/vendors/lake-farm/agreements').expect(404);
  for (const wrong of [undefined, 'all', [], all.slice(1), [null]]) await accept(wrong).expect(400);
  assert.match((await accept(all.map((entry) => (entry.key === 'fees' ? { ...entry, version: '2026-12-19' } : entry))).expect(409)).body.message, /changed while you were reading/);
  assert.equal((await asked()).agreementsToAccept, changed);
});

test('the Super Admin sees who is missing and reminds them once a day', async () => {
  const progress = (await admin.get('/api/admin/finance/agreements').expect(200)).body;
  assert.deepEqual([progress.sellers, progress.accepted, progress.waiting.map((entry: { name: string }) => entry.name), 'waitingIds' in progress], [2, 0, ['Hill Farm', 'Lake Farm Produce'], false], 'a business still under review is not counted');
  await owner.get('/api/admin/finance/agreements').expect(401);
  const remind = (seller?: unknown) => admin.post('/api/admin/finance/agreements/remind').set(header).send({ seller });
  const askedNames = async () => (await admin.get('/api/admin/finance/agreements').expect(200)).body.waiting.filter((entry: { asked: boolean }) => entry.asked).map((entry: { name: string }) => entry.name);
  outbox.length = 0;
  // One seller on their own first; asking everyone after that leaves them out, so nobody is asked twice a day.
  const [hill] = progress.waiting;
  await remind('hill-farm').expect(400);
  assert.match((await remind(String(new mongoose.Types.ObjectId())).expect(409)).body.message, /has accepted/);
  assert.equal((await remind(hill._id).expect(200)).body.message, 'Hill Farm was asked to read the agreement');
  assert.match((await remind(hill._id).expect(409)).body.message, /This seller was already reminded today/);
  assert.deepEqual(await askedNames(), ['Hill Farm']);
  assert.equal((await remind().expect(200)).body.message, '1 seller asked to read the agreement');
  assert.match((await remind().expect(409)).body.message, /Sellers were already reminded today/);
  assert.deepEqual(await askedNames(), ['Hill Farm', 'Lake Farm Produce']);
  for (const end = Date.now() + 5000; Date.now() < end && outbox.length < 2;) await new Promise((resolve) => setTimeout(resolve, 25));
  assert.match(outbox[0]!.text, /\/seller\/lake-farm\/agreements|accept it in Seller Center/);
  const notice = await Notification.findOne({ vendorId: lakeId, title: 'Please read the new seller agreement' }).lean();
  assert.equal(notice?.link, '/seller/lake-farm/agreements');
  const sees = async (agent: typeof admin) => (await agent.get('/api/vendors/lake-farm/notifications').expect(200)).body.notifications.length;
  assert.deepEqual([await sees(owner), await sees(manager)], [1, 0]);
});

test('accepting is saved once, beside what was accepted before', async () => {
  const both = await Promise.all([accept(all), accept(all)]);
  assert.deepEqual(both.map(({ status }) => status), [200, 200], 'a second tap changes nothing');
  const stored = (await Vendor.findById(lakeId).select('+administration').lean())!.administration!;
  assert.equal(stored.agreements!.length, unchanged.length + 3 + 5, 'the old versions stay on record');
  assert.deepEqual(stored.agreements!.filter((entry) => entry.key === 'fees').map((entry) => [entry.version, !!entry.acceptedBy]), [['2026-12-19', false], ['2026-12-23', true]]);
  assert.deepEqual([stored.termsVersion, stored.phone], [SELLER_TERMS_VERSION, '0200000001']);
  assert.equal(await VendorActivity.countDocuments({ vendorId: lakeId, action: 'agreements-accepted' }), 1);
  assert.equal((await asked()).agreementsToAccept, 0);
  assert.ok((await list()).agreements.every((entry) => entry.acceptedAt));
  const progress = (await admin.get('/api/admin/finance/agreements').expect(200)).body;
  assert.deepEqual([progress.accepted, progress.waiting.map((entry: { name: string }) => entry.name)], [1, ['Hill Farm']]);
});
