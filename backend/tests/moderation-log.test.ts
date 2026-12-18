/**
 * Phase 10 step 6: the platform moderation log, tested against an isolated in-memory MongoDB replica set (never
 * the real database).
 * Covers: only activity:read (or the super admin) can read it; it gathers seller status and trust decisions (with
 * the stated reason and the operator's account ID), listing review decisions, report dismissals (one entry per
 * dismissal with its count, never the shopper) and campaign history, newest first; the kind and seller filters
 * (an unknown seller is 404, bad input is 400, campaigns drop out under a seller filter); and paging, which keeps
 * every entry that shares the boundary time so none is skipped.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { openDatabase, prepareDatabase } from '../config/database.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import VendorActivity from '../models/VendorActivity.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { browser } from './agent.js';

const credentials = { email: 'platform@example.test', password: 'Vendor-admin-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: credentials });
const header = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app);
const auditor = browser(app);
const catalogue = browser(app);
const seller = browser(app);
const shopper = browser(app);
let db: MongoMemoryReplSet | undefined;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await openDatabase(db.getUri('greenfarm_moderation_log_test'), undefined, { autoIndex: false });
  await prepareDatabase();
  await Category.create([{ name: 'Fruit', slug: 'fruit' }]);
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

const fields = { description: 'Fresh produce', category: 'fruit', unit: 'kg', image: 'https://example.com/fruit.webp', stock: 9 };
type Entry = { key: string; at: string; kind: string; action: string; actor: string; reason?: string; count?: number; status?: string;
  moderationStatus?: string; trusted?: boolean; seller?: { slug: string } | null; product?: { name: string } | null; campaign?: { name: string } };

async function operator(agent: ReturnType<typeof browser>, email: string, permissions: string[]) {
  const temporaryPassword = 'Temporary-operator-123';
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Operator', email, temporaryPassword, permissions }).expect(201);
  await agent.post('/api/auth/admin/login').set(header).send({ email, password: temporaryPassword }).expect(200);
  const chosen = 'Chosen-operator-password-123';
  await agent.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: chosen, confirmPassword: chosen }).expect(200);
}

test('the moderation log gathers every platform decision, newest first', async () => {
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  const sellerId = (await seller.post('/api/auth/register').set(header)
    .send({ fullName: 'Ama Seller', email: 'ama@example.test', password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  await shopper.post('/api/auth/register').set(header).send({ fullName: 'Kofi Shopper', email: 'kofi@example.test', password: 'Shopper-user-123' }).expect(201);
  const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: 'Ama Farm', slug: 'ama-farm' }).expect(201)).body.vendor as { _id: string };
  const other = (await admin.post('/api/admin/vendors').set(header).send({ name: 'Yaw Market', slug: 'yaw-market' }).expect(201)).body.vendor as { _id: string };
  const status = (id: string, body: object) => admin.patch(`/api/admin/vendors/${id}/status`).set(header).send(body).expect(200);
  await status(vendor._id, { status: 'approved' });
  await status(other._id, { status: 'rejected', reason: 'The business address is missing.' });
  await admin.put(`/api/admin/vendors/${vendor._id}/members/${sellerId}`).set(header).send({ active: true }).expect(200);
  const create = async (name: string, extra: object = {}) =>
    (await seller.post('/api/vendors/ama-farm/products').set(header).send({ ...fields, price: 16, originalPrice: 20, ...extra, name, publicationStatus: 'published' }).expect(201)).body.product as { _id: string };
  const decide = async (id: string, body: object) => {
    const { updatedAt } = (await Product.findById(id).select('updatedAt').lean())!;
    await admin.patch(`/api/admin/vendors/${vendor._id}/products/${id}/moderation`).set(header).send({ updatedAt: updatedAt!.toISOString(), ...body }).expect(200);
  };
  const mangoes = await create('Mangoes');
  const pears = await create('Pears');
  await decide(mangoes._id, { moderationStatus: 'approved' });
  await decide(pears._id, { moderationStatus: 'rejected', reason: 'The photo shows apples.' });
  await admin.patch(`/api/admin/vendors/${vendor._id}/trust`).set(header).send({ trusted: true, reason: 'A year of clean listings.' }).expect(200);
  await shopper.post(`/api/products/${mangoes._id}/reports`).set(header).send({ reason: 'unsafe-food', note: 'Private shopper note.' }).expect(201);
  await admin.post(`/api/admin/marketplace/products/${mangoes._id}/reports/dismiss`).set(header).send({ note: 'Checked with the seller.' }).expect(200);
  await Product.create({ ...fields, name: 'GreenFarm Apples', price: 15, originalPrice: 20, vendorId: GREENFARM_VENDOR_ID });
  const campaign = (await admin.post('/api/admin/marketplace/promotions').set(header).send({
    name: 'Fruit Week', headline: '', banner: '', startsAt: new Date(Date.now() - 60_000).toISOString(), endsAt: new Date(Date.now() + 86_400_000).toISOString(),
    mode: 'products', products: [mangoes._id],
  }).expect(201)).body.campaign as { _id: string; updatedAt: string };
  await admin.post(`/api/admin/marketplace/promotions/${campaign._id}/publish`).set(header).send({ updatedAt: campaign.updatedAt }).expect(200);

  // Access: activity:read or the super admin; not catalogue-only operators, sellers or shoppers.
  await operator(auditor, 'auditor@example.test', ['activity:read']);
  await operator(catalogue, 'catalogue@example.test', ['catalog:read', 'catalog:write']);
  await catalogue.get('/api/admin/marketplace/moderation-log').expect(403);
  await seller.get('/api/admin/marketplace/moderation-log').expect(401);
  await shopper.get('/api/admin/marketplace/moderation-log').expect(401);
  const response = await auditor.get('/api/admin/marketplace/moderation-log').expect(200);
  assert.equal(response.headers['cache-control'], 'private, no-store');
  const { entries, nextBefore, seller: filtered } = response.body as { entries: Entry[]; nextBefore: string | null; seller: null };
  assert.equal(nextBefore, null);
  assert.equal(filtered, null);

  // Everything, newest first, each with the admin who decided.
  const line = (entry: Entry) => [entry.action, entry.seller?.slug ?? entry.campaign?.name ?? '', entry.product?.name ?? '', entry.reason ?? ''];
  // Publishing writes the campaign's history and the seller's inclusion in one step, so those two may share a time.
  assert.deepEqual(entries.slice(0, 2).map((entry) => entry.action).sort(), ['campaign-published', 'promotion-included']);
  assert.deepEqual(entries.slice(2).map(line), [
    ['campaign-created', 'Fruit Week', '', ''],
    ['reports-dismissed', 'ama-farm', 'Mangoes', 'Checked with the seller.'],
    ['trust-changed', 'ama-farm', '', 'A year of clean listings.'],
    ['product-moderated', 'ama-farm', 'Pears', 'The photo shows apples.'],
    ['product-moderated', 'ama-farm', 'Mangoes', ''],
    ['status-changed', 'yaw-market', '', 'The business address is missing.'],
    ['status-changed', 'ama-farm', '', ''],
  ]);
  assert.ok(entries.every((entry) => entry.actor === credentials.email));
  assert.ok(entries.slice(1).every((entry, index) => entry.at <= entries[index]!.at));
  assert.match(entries.find((entry) => entry.action === 'promotion-included')!.reason!, /Fruit Week/);
  assert.equal(entries.find((entry) => entry.action === 'promotion-included')!.product!.name, 'Mangoes');
  assert.equal(entries.find((entry) => entry.action === 'reports-dismissed')!.count, 1);
  assert.deepEqual(entries.filter((entry) => entry.action === 'status-changed').map((entry) => entry.status), ['rejected', 'approved']);
  assert.doesNotMatch(JSON.stringify(entries), /Private shopper note|kofi|reporterId/);
  // New status decisions keep the operator's account ID for the record.
  assert.ok(await VendorActivity.exists({ action: 'status-changed', vendorId: other._id, platformActorId: { $exists: true }, reason: 'The business address is missing.' }));

  // Filters: by kind, and by seller (campaigns aren't one seller's, so they drop out).
  const log = async (query: object) => (await admin.get('/api/admin/marketplace/moderation-log').query(query).expect(200)).body as
    { entries: Entry[]; seller: { name: string } | null; nextBefore: string | null };
  assert.deepEqual((await log({ kind: 'listing' })).entries.map((entry) => entry.product?.name), ['Pears', 'Mangoes']);
  assert.deepEqual((await log({ kind: 'report' })).entries.map((entry) => entry.action), ['reports-dismissed']);
  assert.deepEqual((await log({ kind: 'promotion' })).entries.map((entry) => entry.action).sort(), ['campaign-created', 'campaign-published', 'promotion-included']);
  assert.deepEqual((await log({ kind: 'seller' })).entries.map((entry) => entry.action), ['trust-changed', 'status-changed', 'status-changed']);
  const yaw = await log({ seller: 'yaw-market' });
  assert.deepEqual([yaw.seller?.name, yaw.entries.map((entry) => entry.action)], ['Yaw Market', ['status-changed']]);
  assert.deepEqual((await log({ seller: 'ama-farm', kind: 'promotion' })).entries.map((entry) => entry.action), ['promotion-included']);
  await admin.get('/api/admin/marketplace/moderation-log').query({ seller: 'no-such-farm' }).expect(404);
  await admin.get('/api/admin/marketplace/moderation-log').query({ seller: 'Not A Slug!' }).expect(400);
  await admin.get('/api/admin/marketplace/moderation-log').query({ kind: 'everything' }).expect(400);
  await admin.get('/api/admin/marketplace/moderation-log').query({ before: 'yesterday' }).expect(400);

  // Paging: 60 decisions at one moment all stay on the first page, so the next page (strictly older) skips none.
  const moment = new Date(Date.parse(entries.at(-1)!.at) - 60_000);
  await VendorActivity.collection.insertMany(Array.from({ length: 60 }, () => ({
    vendorId: new mongoose.Types.ObjectId(vendor._id), actor: credentials.email, action: 'product-moderated',
    targetProductId: new mongoose.Types.ObjectId(mangoes._id), moderationStatus: 'approved', createdAt: moment,
  })));
  await VendorActivity.collection.insertOne({ vendorId: new mongoose.Types.ObjectId(vendor._id), actor: credentials.email, action: 'trust-changed',
    trusted: true, reason: 'Long record', createdAt: new Date(moment.getTime() - 60_000) });
  const first = await log({});
  assert.equal(first.entries.length, 9 + 60);
  assert.equal(first.nextBefore, moment.toISOString());
  const second = await log({ before: first.nextBefore });
  assert.deepEqual(second.entries.map((entry) => [entry.action, entry.reason]), [['trust-changed', 'Long record']]);
  assert.equal(second.nextBefore, null);
  assert.equal(new Set([...first.entries, ...second.entries].map((entry) => entry.key)).size, 70);
});
