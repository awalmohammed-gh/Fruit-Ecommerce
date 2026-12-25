/**
 * The admin Catalogue pages (Products, Stock, Low Stock, Categories) against a temporary in-memory database, never the
 * real one. Covers: the stock figures agree with the lists they open, also when one size is low and another is out;
 * categories say how many products are GreenFarm's own; staff who only look after products get the category list their
 * product form needs, and nothing more; deleting a category leaves no product types behind that belong nowhere.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import ProductType from '../models/ProductType.js';
import Vendor from '../models/Vendor.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const login = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: login, verifySignUps: false, marketplaceCheckout: true });
const admin = browser(app);
let database: MongoMemoryReplSet;

const bag = (kg: number, stock: number, extra: object = {}) => ({ sellingUnit: 'bag', packageQuantity: kg, measurementUnit: 'kg', price: kg * 10, stock, ...extra });
const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const add = (name: string, category: string, productType: string, variants: object[]) => admin.post('/api/products').set(header)
  .send({ name, description: 'Fresh', image: 'https://example.com/a.webp', category, productType, isOrganic: false, variants }).expect(201);

/** A signed-in operator with exactly these permissions, past their temporary password. */
async function operator(email: string, permissions: string[]) {
  const agent = browser(app), first = 'Temporary-operator-123', chosen = 'Chosen-operator-password-123';
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Catalogue Helper', email, temporaryPassword: first, permissions }).expect(201);
  await agent.post('/api/auth/admin/login').set(header).send({ email, password: first }).expect(200);
  await agent.patch('/api/admin/account/password').set(header).send({ currentPassword: first, newPassword: chosen, confirmPassword: chosen }).expect(200);
  return agent;
}

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_catalogue_pages'));
  await admin.post('/api/auth/admin/login').set(header).send(login).expect(200);
  await Category.create([{ name: 'Grains', slug: 'grains-cereals-legumes' }, { name: 'Vegetables', slug: 'vegetables-herbs' }, { name: 'Secret shelf', slug: 'secret-shelf', isActive: false }]);
  await add('Rice', 'grains-cereals-legumes', 'rice', [bag(5, 40), bag(25, 3)]);
  await add('Tomatoes', 'vegetables-herbs', 'tomatoes', [bag(1, 4), bag(5, 0)]); // one size low, the other out
  await add('Onions', 'vegetables-herbs', 'onions', [bag(1, 90)]);
  await add('Maize', 'grains-cereals-legumes', 'maize', [bag(2, 30), bag(10, 0, { availability: 'pre-order', preorder: { expectedFrom: day(20), closesAt: day(10), limit: 5, perCustomer: 1 } })]);
  const farm = await Vendor.create({ name: 'Lake Farm', slug: 'lake-farm', status: 'approved' });
  await Product.create({ name: 'Okro', description: 'Fresh', image: 'https://example.com/o.webp', unit: '1kg', category: 'vegetables-herbs', price: 9, stock: 2, vendorId: farm._id, publicationStatus: 'published', moderationStatus: 'approved' });
});
after(async () => { await mongoose.disconnect(); await database.stop(); });

test('the stock figures count each product once and match the lists they open', async () => {
  const { stats } = (await admin.get('/api/products/stats?lowStockBelow=10').expect(200)).body;
  const total = async (stock: string) => (await admin.get(`/api/products/manage/list?stock=${stock}&lowStockBelow=10`).expect(200)).body.pagination.total as number;
  // Tomatoes are both low and out, so adding the two up would say 3.
  assert.deepEqual([stats.lowStock, stats.outOfStock, stats.needsRestock], [2, 1, 2]);
  assert.deepEqual([stats.lowStock, stats.outOfStock, stats.needsRestock], [await total('low'), await total('out'), await total('restock')]);
  // Six options are sold from stock; the maize on pre-order isn't one of them.
  assert.deepEqual([stats.optionsTotal, stats.optionsLow, stats.optionsOut], [6, 2, 1]);
});

test('categories say how many products are GreenFarm\'s own', async () => {
  const { categories, unlisted } = (await admin.get('/api/categories/manage').expect(200)).body;
  const count = (slug: string) => { const { productCount, ownCount } = categories.find((entry: { slug: string }) => entry.slug === slug); return [productCount, ownCount]; };
  assert.deepEqual([count('vegetables-herbs'), count('grains-cereals-legumes'), count('secret-shelf')], [[3, 2], [2, 2], [0, 0]]);
  assert.deepEqual(unlisted, []);
  // Shoppers aren't told which are whose.
  assert.ok((await browser(app).get('/api/categories').expect(200)).body.categories.every((entry: object) => !('ownCount' in entry)));
});

test('staff who look after products can read every category, but only category staff change them', async () => {
  const writer = await operator('writer@greenfarm.test', ['catalog:write']), reader = await operator('reader@greenfarm.test', ['catalog:read']), other = await operator('orders@greenfarm.test', ['orders:write']);
  for (const agent of [writer, reader]) {
    const { categories } = (await agent.get('/api/categories/manage').expect(200)).body;
    assert.ok(categories.some((entry: { slug: string }) => entry.slug === 'secret-shelf'), 'hidden ones too');
    await agent.post('/api/categories').set(header).send({ name: 'Mine' }).expect(403);
  }
  await other.get('/api/categories/manage').expect(403);
  const { products: [first] } = (await reader.get('/api/products/manage/list').expect(200)).body;
  await reader.patch(`/api/products/${first._id}`).set(header).send({ name: 'Changed' }).expect(403);
});

test('deleting a category takes along the product types added to its own subcategories, and nothing else', async () => {
  const category = (await admin.post('/api/categories').set(header).send({ name: 'Gifts' }).expect(201)).body.category;
  const { subcategory } = (await admin.post('/api/admin/product-types/subcategories').set(header).send({ name: 'Gift hampers', category: 'gifts' }).expect(201)).body;
  await admin.post('/api/admin/product-types').set(header).send({ name: 'Fruit hampers', subcategory: subcategory.code, units: [], sizes: ['count'], item: 'piece', words: [], presets: [], isActive: true }).expect(201);
  await admin.post('/api/admin/product-types').set(header).send({ name: 'Turnips', subcategory: 'vegetables-herbs', units: [], sizes: ['weight'], item: 'piece', words: [], presets: [], isActive: true }).expect(201);
  await admin.delete(`/api/categories/${category._id}`).set(header).expect(200);
  assert.deepEqual((await ProductType.find().select('code').lean()).map((type) => type.code), ['turnips']);
  // A category with products stays, whoever sells them.
  const vegetables = await Category.findOne({ slug: 'vegetables-herbs' });
  assert.match((await admin.delete(`/api/categories/${vegetables!._id}`).set(header).expect(409)).body.message, /3 products/);
  assert.equal(await Product.countDocuments({ vendorId: GREENFARM_VENDOR_ID }), 4);
});
