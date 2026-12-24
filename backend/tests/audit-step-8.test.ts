/**
 * Audit step 8 (database, scripts and deployment settings), against an isolated in-memory MongoDB, never the real one:
 * - one collection that can't be prepared doesn't stop the others, and isn't tried again with every visitor's request;
 * - an operator script never changes the store without a saved record to undo it with;
 * - undoing the category change never hides a category that listings were added to since;
 * - lookups on fields that aren't always filled in read only what they find, not the whole collection;
 * - every setting the server reads is explained in .env.example.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { openDatabase, prepareDatabase } from '../config/database.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import Category from '../models/Category.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import Product from '../models/Product.js';
import SiteContent from '../models/SiteContent.js';
import Vendor, { ensureGreenFarmVendor } from '../models/Vendor.js';
import WishlistItem from '../models/WishlistItem.js';
import { settleBoostPayment } from '../services/boosts.js';
import { momoPending, momoPendingFor } from '../services/paystack.js';
import { publicProduct } from '../services/publicCatalogue.js';
import { isTripLead, openParts, tripSummaries } from '../services/trips.js';
import { applyCategoryAdoption, planCategoryAdoption, restoreCategoryAdoption } from '../services/categoryAdoption.js';

const backend = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const listing = { description: 'Fresh', image: 'https://example.com/a.webp', unit: '1 kg', price: 10, originalPrice: 10, stock: 5, vendorId: GREENFARM_VENDOR_ID };
let db: MongoMemoryReplSet;
let folder: string;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'greenfarm-step-8-'));
});
beforeEach(async () => {
  if (mongoose.connection.readyState === mongoose.ConnectionStates.connected) await mongoose.connection.dropDatabase();
});
after(async () => { await mongoose.disconnect(); await db.stop(); fs.rmSync(folder, { recursive: true }); });

/** Two rows the unique index can't accept, as a fault in old data would leave them. */
async function breakWishlistIndex() {
  const twice = { user: new mongoose.Types.ObjectId(), product: new mongoose.Types.ObjectId() };
  await WishlistItem.collection.insertMany([{ ...twice }, { ...twice }]);
}
const indexCount = async (model: mongoose.Model<any>) => (await model.collection.indexes().catch(() => [])).length;

test('one collection that can not be prepared is reported, and all the others still are', async () => {
  await openDatabase(db.getUri('step8'), undefined, { autoIndex: false });
  await breakWishlistIndex();
  // An older product the current rules refuse (no picture), then a good one: neither has a readable address yet.
  await Product.collection.insertMany([
    { name: 'Old yam', price: 5, stock: 1, vendorId: GREENFARM_VENDOR_ID },
    { ...listing, name: 'Sweet mango', category: 'fresh-fruits' },
  ] as never[]);
  await assert.rejects(prepareDatabase(), /WishlistItem/);
  assert.ok(await indexCount(SiteContent) > 1, 'the last collection in the list has its indexes');
  assert.ok((await DeliveryPartner.collection.indexes()).some((index) => index.name === 'one_live_application_per_email'));
  assert.equal((await Product.findOne({ name: 'Sweet mango' }).lean())!.slug, 'sweet-mango');
});

test('on Vercel a failed preparation is tried again later, not with every request', async () => {
  await breakWishlistIndex();
  Object.assign(process.env, { MONGODB_URI: db.getUri('step8'), JWT_SECRET_KEY: randomBytes(32).toString('hex'), VERCEL: '' });
  const { default: server } = await import('../serverless.js');
  const failures: string[] = [];
  const original = console.error;
  console.error = (...parts: unknown[]) => { if (String(parts[0]).startsWith('Unable to prepare')) failures.push(parts.join(' ')); };
  try {
    const visit = () => request(server).get('/api/health').expect(200);
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const started = Date.now();
    await visit();
    while (!failures.length && Date.now() - started < 60_000) await wait(100);
    // A second try would need about as long as the first one took.
    const took = Date.now() - started;
    await visit();
    await wait(took * 2);
    await visit();
  } finally { console.error = original; }
  assert.equal(failures.length, 1);
});

/** Runs an operator script as a person would, but away from backend/ so that no real .env file is read. */
const run = (script: string, ...args: string[]) => new Promise<{ code: number; output: string }>((resolve) => {
  execFile(process.execPath, ['--import', `file:///${path.join(backend, 'node_modules/tsx/dist/loader.mjs').replaceAll('\\', '/')}`, path.join(backend, 'scripts', script), ...args],
    { cwd: folder, env: { ...process.env, NODE_OPTIONS: '', MONGODB_URI: db.getUri('step8'), MONGODB_DB_NAME: 'step8' } },
    (error, stdout, stderr) => resolve({ code: error ? 1 : 0, output: stdout + stderr }));
});

test('the category script changes nothing when it can not save the record that undoes it', async () => {
  await Category.create({ name: 'Fruits & Vegetables', slug: 'fruits-vegetables' });
  const mango = await Product.create({ ...listing, name: 'Mango 1 kg', category: 'fruits-vegetables' });
  const category = async () => (await Product.findById(mango._id).lean())!.category;

  const failed = await run('adoptMainCategories.ts', '--apply', '--backup', path.join(folder, 'no-such-folder', 'record.json'));
  assert.equal(failed.code, 1);
  assert.equal(await category(), 'fruits-vegetables');

  const record = path.join(folder, 'record.json');
  const done = await run('adoptMainCategories.ts', '--apply', '--backup', record);
  assert.equal(done.code, 0, done.output);
  assert.equal(await category(), 'fresh-fruits');
  assert.equal(JSON.parse(fs.readFileSync(record, 'utf8')).createdIds.length, 11);
  const undone = await run('adoptMainCategories.ts', '--restore', record);
  assert.equal(undone.code, 0, undone.output);
  assert.equal(await category(), 'fruits-vegetables');
});

test('undoing the category change keeps a category that new listings use', async () => {
  await Category.create({ name: 'Fruits & Vegetables', slug: 'fruits-vegetables' });
  await Product.create({ ...listing, name: 'Mango 1 kg', category: 'fruits-vegetables' });
  const record = await applyCategoryAdoption(await planCategoryAdoption(), 'GreenFarm category update');
  await Product.create({ ...listing, name: 'Tilapia', category: 'fish-seafood' });
  await restoreCategoryAdoption(record);
  const shown = (await Category.find({ isActive: { $ne: false } }).select('slug').lean()).map((category) => category.slug).sort();
  assert.deepEqual(shown, ['fish-seafood', 'fruits-vegetables']);
});

test('a product by its name, a trip and a payment are found through their index, not by reading everything', async () => {
  await prepareDatabase();
  // What connecting sets up (openDatabase), and emptying the database before this test removed.
  await Vendor.createIndexes();
  await ensureGreenFarmVendor();
  const store = mongoose.connection.db!;
  const ids = Array.from({ length: 60 }, () => new mongoose.Types.ObjectId()), id = ids[59]!, trip = id;
  const owner = { vendorId: GREENFARM_VENDOR_ID, createdAt: new Date() };
  await store.collection('products').insertMany(ids.map((_, n) => ({ ...listing, ...owner, name: `Mango ${n}`, slug: `mango-${n}`, category: 'fresh-fruits', publicationStatus: 'published' })));
  await store.collection('orders').insertMany(ids.map((one, n) => ({ ...owner, number: `N${n}`, user: one, checkoutKey: `k${n}`, trip: one, parentOrderId: one, status: 'Shipped', items: [], total: 10 })));
  await store.collection('momopayments').insertMany(ids.map((one, n) => ({ reference: `R${n}`, order: new mongoose.Types.ObjectId(), trip: one, state: 'pending' })));
  // MongoDB itself writes down how it answered each question.
  await store.setProfilingLevel('all');
  try {
    assert.equal((await publicProduct('mango-30'))?.name, 'Mango 30');
    assert.equal((await openParts(trip, null)).length, 1);
    await isTripLead({ _id: id, trip }, null);
    await tripSummaries([{ trip }]);
    assert.equal(await momoPending(id, null, trip), true);
    await momoPendingFor([id], [trip]);
    await settleBoostPayment('GF-UNKNOWN');
  } finally {
    await store.setProfilingLevel('off');
  }
  const asked = await store.collection('system.profile').find({ op: { $in: ['query', 'command'] }, planSummary: { $exists: true } }).toArray();
  const collections = new Set(asked.map((entry) => String(entry.ns).split('.')[1]));
  for (const name of ['products', 'orders', 'momopayments', 'productboosts', 'storeboosts']) assert.ok(collections.has(name), name);
  const tooMany = asked.filter((entry) => entry.docsExamined > 5 || String(entry.planSummary).includes('COLLSCAN'));
  assert.deepEqual(tooMany.map((entry) => `${entry.ns} read ${entry.docsExamined}: ${entry.planSummary}`), []);
});

test('every setting the server reads is explained in .env.example', () => {
  const files = ['app.ts', 'server.ts', 'serverless.ts', ...['config', 'controllers', 'middleware', 'services'].flatMap((name) =>
    fs.readdirSync(path.join(backend, name)).filter((file) => file.endsWith('.ts')).map((file) => path.join(name, file)))];
  const read = new Set(files.flatMap((file) => [...fs.readFileSync(path.join(backend, file), 'utf8').matchAll(/\benv\.([A-Z][A-Z\d_]+)/g)].map((match) => match[1]!)));
  read.delete('VERCEL'); // Set by Vercel itself.
  const example = fs.readFileSync(path.join(backend, '.env.example'), 'utf8');
  assert.deepEqual([...read].filter((name) => !new RegExp(`\\b${name}\\b`).test(example)), []);
  // Push notifications need three settings that go together, so a person has to be told what they are.
  assert.match(example, /#[^\n]*\n(?:#[^\n]*\n)*VAPID_PUBLIC_KEY=/);
});
