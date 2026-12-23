/**
 * The search box's suggestions (GET /api/search/suggestions), through HTTP against a temporary in-memory replica set.
 * Covers: the order of matches, limits, plain words (accents, symbols, odd input), only public products, categories and
 * stores, fresh prices and stock with names kept for a minute, "nothing" meaning the full search finds nothing either,
 * and that private fields never leave the server.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import { best, fit, forgetSuggestions, plain, suggestions } from '../services/searchSuggestions.js';

let database: MongoMemoryReplSet;
let app: ReturnType<typeof createApp>;
const administration = { phone: '0201234567', address: '12 Market Road', city: 'Accra', region: 'Greater Accra', digitalAddress: 'GA-123-4567' };
const listing = { description: 'From the farm', image: 'https://example.com/item.png', unit: '1kg', category: 'vegetables-herbs', publicationStatus: 'published', moderationStatus: 'approved', price: 10, stock: 5 } as const;
const ask = async (q: string) => (await request(app).get('/api/search/suggestions').query({ q }).expect(200)).body as { products: { name: string; price: number; stock: number }[]; categories: { slug: string }[]; stores: { slug: string }[] };
const products = async (q: string) => (await ask(q)).products.map((product) => product.name);

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('search_suggestions'));
  app = createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: { email: 'owner@greenfarm.test', password: 'Static-admin-pass' }, marketplaceCheckout: true });
  const [lake, closed] = await Vendor.create([
    { name: 'Lake Farm', slug: 'lake-farm', status: 'approved', administration },
    { name: 'Closed Farm', slug: 'closed-farm', status: 'suspended', administration },
  ]);
  for (const [slug, name, isActive] of [['vegetables-herbs', 'Vegetables & Herbs', true], ['fresh-fruits', 'Fresh Fruits', true], ['farm-tools', 'Farm Tools', true], ['farm-old', 'Farm Old', false]] as const)
    await Category.updateOne({ slug }, { $set: { name, isActive } }, { upsert: true });
  const make = (name: string, extra = {}) => Product.create({ ...listing, name, vendorId: lake!._id, ...extra });
  await make('Tomato');
  await make('Tomato paste', { stock: 0 });
  await make('Tomato seeds');
  await make('Cherry tomato');
  await make('Big red tomato');
  await make('Supertomatoes');
  await make('Tomato leaves');
  await make('Crème fraîche', { category: 'farm-old' });
  await make('Mango', { category: 'fresh-fruits', description: 'Sweet, from Somanya (100%)' });
  await make('Draft tomato', { publicationStatus: 'draft' });
  await make('Waiting tomato', { moderationStatus: 'pending' });
  await make('Closed tomato', { vendorId: closed!._id });
});
beforeEach(forgetSuggestions);
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('how well a name fits', () => {
  assert.equal(plain('  Crème-Fraîche (200g)! '), 'creme fraiche 200g');
  assert.equal(plain('Abɛ ne Kɔntɔmire'), 'abɛ ne kɔntɔmire', 'Twi letters stay');
  assert.deepEqual(['tomato', 'tomato paste', 'cherry tomato', 'supertomatoes', 'onion'].map((name) => fit(name, 'tomato')), [0, 1, 2, 3, null]);
  assert.equal(fit('big red tomato', 'tom red'), 2, 'the words in any order');
  assert.equal(fit('big red tomato', 'tom green'), null);
  assert.equal(fit('anything', ''), null);
  assert.deepEqual(best([{ key: 'b yam' }, { key: 'a yam' }, { key: 'yam' }], 'yam', 2).map((entry) => entry.key), ['yam', 'a yam']);
});

test('the best names first, in stock before sold out, five at most', async () => {
  assert.deepEqual(await products('tomato'), ['Tomato', 'Tomato leaves', 'Tomato seeds', 'Tomato paste', 'Big red tomato']);
  assert.deepEqual(await products('TOM red'), ['Big red tomato']);
  assert.deepEqual(await products('supert'), ['Supertomatoes']);
  assert.deepEqual(await products('creme fr'), ['Crème fraîche']);
});

test('only public products, categories with products and open stores', async () => {
  for (const hidden of ['draft', 'waiting', 'closed']) assert.deepEqual(await ask(hidden), { products: [], categories: [], stores: [] }, hidden);
  const farm = await ask('farm');
  assert.deepEqual([farm.categories, farm.stores], [[], [{ slug: 'lake-farm', name: 'Lake Farm', logo: '' }, { slug: 'greenfarm', name: 'GreenFarm', logo: '' }]], 'an empty or switched-off category would lead nowhere');
  assert.deepEqual((await ask('herb')).categories, [{ slug: 'vegetables-herbs', name: 'Vegetables & Herbs' }]);
});

test('nothing here means nothing in the full search either', async () => {
  assert.deepEqual(await products('somanya'), ['Mango'], 'found by its description');
  for (const q of ['zzzz', 'somanya', '(100%)', '.*', '$ne']) {
    const full = (await request(app).get('/api/products').query({ q }).expect(200)).body.products as unknown[];
    assert.equal((await products(q)).length > 0, full.length > 0, q);
  }
});

test('short, long and odd input is safe', async () => {
  const none = { products: [], categories: [], stores: [] };
  for (const q of ['', ' ', 't', '%%', '..']) assert.deepEqual(await ask(q), none, JSON.stringify(q));
  await request(app).get('/api/search/suggestions').expect(200, none);
  await request(app).get('/api/search/suggestions?q[$ne]=x').expect(200, none);
  await request(app).get('/api/search/suggestions?q=to&q=ma').expect(200, none);
  assert.deepEqual(await ask('x'.repeat(5000)), none);
});

test('names are kept for a minute; price, stock and visibility are read fresh', async () => {
  const at = Date.now(), names = async (q: string, seconds: number) => (await suggestions(q, at + seconds * 1000)).products;
  assert.equal((await names('mango', 0))[0]!.price, 10);
  await Product.updateOne({ name: 'Mango' }, { $set: { price: 12, stock: 2 } });
  assert.equal((await names('mango', 10))[0]!.price, 10, 'the same answer for a few seconds');
  const later = (await names('mango', 25))[0]!;
  assert.deepEqual([later.price, later.stock], [12, 2]);
  await Product.updateOne({ name: 'Mango' }, { $set: { publicationStatus: 'draft' } });
  assert.deepEqual(await names('mang', 26), [], 'gone at once, although its name is still in the list');
  await Product.updateOne({ name: 'Mango' }, { $set: { name: 'Pawpaw', publicationStatus: 'published' } });
  assert.deepEqual((await names('pawp', 61)).map((product) => product.name), ['Pawpaw']);
  await Product.updateOne({ name: 'Pawpaw' }, { $set: { name: 'Mango', price: 10, stock: 5 } });
});

test('only what the search box shows is sent, and it is never cached', async () => {
  const response = await request(app).get('/api/search/suggestions?q=mango').expect(200);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.deepEqual(Object.keys(response.body.products[0]).sort(), ['_id', 'image', 'name', 'price', 'priceVaries', 'seller', 'slug', 'stock', 'unit', 'unitStock']);
  assert.deepEqual(Object.keys(response.body.products[0].seller).sort(), ['name', 'slug']);
});
