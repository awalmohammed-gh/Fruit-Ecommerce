/**
 * The home page's discovery rows (2026-12-22 redesign) and the real stock on cards. Through HTTP against a temporary
 * in-memory replica set.
 *
 * Covers: cards carry every seller's real stock and the stock of the option they show (never the total of several
 * sizes); Affordable Finds (the admin's price range, in stock only, shared fairly between sellers, rotating daily);
 * Popular Products (units on delivered orders in the last 30 days, never cancelled or old ones, at most three per
 * seller first, then the best rated); current cards by ID in the order asked, leaving out what isn't public; two
 * categories in one list; and the Homepage sections settings (saved by the admin, checked, sent to the storefront).
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import { forgetPopular, takeInTurns } from '../services/homeDiscovery.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
let database: MongoMemoryReplSet;
let admin: ReturnType<typeof browser>;
let visitor: ReturnType<typeof browser>;
let app: ReturnType<typeof createApp>;
const administration = (city: string, region: string) => ({ phone: '0201234567', address: '12 Market Road', city, region, digitalAddress: 'GA-123-4567' });
const listing = { description: 'Fresh from the farm', image: 'https://example.com/item.png', unit: '1kg', publicationStatus: 'published', moderationStatus: 'approved' } as const;
type Card = { _id: string; name: string; price: number; stock: number; unitStock: number; seller: { slug: string } };
const names = (cards: Card[]) => cards.map((card) => card.name);
const ids: Record<string, mongoose.Types.ObjectId> = {};

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('home_discovery'));
  app = createApp({
    jwtSecret: randomBytes(48).toString('hex'), origins: ['https://shop.greenfarm.test'], authLimit: 10_000,
    secureCookies: false, sameSite: 'lax', admin: adminLogin, verifySignUps: false, marketplaceCheckout: true,
    email: { from: 'GreenFarm <orders@greenfarm.test>', transport: { name: 'memory', send: async () => {} } },
  });
  admin = browser(app);
  visitor = browser(app);
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  const [accra, lake, closed] = await Vendor.create([
    { name: 'Accra Fresh', slug: 'accra-fresh', status: 'approved', administration: administration('Accra', 'Greater Accra') },
    { name: 'Lake Farm', slug: 'lake-farm', status: 'approved', administration: administration('Koforidua', 'Eastern') },
    { name: 'Closed Farm', slug: 'closed-farm', status: 'suspended', administration: administration('Ho', 'Volta') },
  ]);
  const make = async (name: string, vendorId: mongoose.Types.ObjectId, price: number, stock: number, category = 'vegetables-herbs', extra = {}) => {
    ids[name] = (await Product.create({ ...listing, name, vendorId, price, stock, category, ...extra }))._id;
  };
  // Accra Fresh has four cheap items, Lake Farm two: a fair row alternates them.
  await make('Tomato', accra!._id, 10, 18);
  await make('Onion', accra!._id, 12, 3);
  await make('Pepper', accra!._id, 8, 40);
  await make('Garden egg', accra!._id, 9, 7);
  ids.lakeVendor = lake!._id;
  await make('Avocado', lake!._id, 20, 30, 'fresh-fruits');
  await make('Mango', lake!._id, 15, 0, 'fresh-fruits');
  await make('Pineapple', lake!._id, 25, 12, 'fresh-fruits');
  await make('Goat meat', lake!._id, 120, 6, 'meat-poultry');
  await make('Tilapia', accra!._id, 60, 9, 'fish-seafood');
  await make('Closed okra', closed!._id, 6, 50);
  await make('Draft kale', accra!._id, 7, 50, 'vegetables-herbs', { publicationStatus: 'draft' });
  // Sizes: the card shows the cheapest in-stock size, with that size's own stock.
  // Lake Farm's rice in three sizes. The listing's summary is the cheapest size in stock (1kg, 30), as the forms save it.
  ids.Rice = (await Product.create({ ...listing, name: 'Rice', vendorId: lake!._id, category: 'grains-cereals-legumes', unit: '1kg', price: 30, stock: 30, variants: [
    { label: '1kg', sellingUnit: 'kilogram', packageQuantity: 1, price: 30, stock: 20 },
    { label: '5kg bag', sellingUnit: 'bag', packageQuantity: 5, measurementUnit: 'kg', price: 140, stock: 8 },
    { label: '25kg bag', sellingUnit: 'bag', packageQuantity: 25, measurementUnit: 'kg', price: 600, stock: 2 },
  ] }))._id;
});

after(async () => {
  await mongoose.disconnect();
  await database.stop();
});

test('cards carry every seller\'s real stock and the stock of the size they show', async () => {
  const cards = (await visitor.get('/api/products?view=card&limit=50').expect(200)).body.products as Card[];
  const card = (name: string) => cards.find((entry) => entry.name === name)!;
  assert.deepEqual([card('Tomato').stock, card('Onion').stock, card('Avocado').stock], [18, 3, 30]);
  assert.equal(card('Rice').price, 30);
  assert.equal(card('Rice').unitStock, 20, 'the 1kg size the card shows, not 30 across all sizes');
  assert.equal(card('Rice').stock, 30);
  assert.equal(card('Tomato').unitStock, 18);
  assert.ok(!names(cards).includes('Closed okra') && !names(cards).includes('Draft kale'));
});

test('two categories can be listed together, and nothing else is', async () => {
  const both = (await visitor.get('/api/products?view=card&category=meat-poultry,fish-seafood').expect(200)).body.products as Card[];
  assert.deepEqual(names(both).sort(), ['Goat meat', 'Tilapia']);
  const one = (await visitor.get('/api/products?view=card&category=fish-seafood').expect(200)).body.products as Card[];
  assert.deepEqual(names(one), ['Tilapia']);
});

test('turns take one card from each seller in turn, starting with a different seller each day', () => {
  const card = (name: string, slug: string) => ({ name, seller: { slug } });
  const cards = [card('a1', 'a'), card('a2', 'a'), card('a3', 'a'), card('b1', 'b'), card('c1', 'c'), card('c2', 'c')];
  assert.deepEqual(takeInTurns(cards, 6, 0).map((entry) => entry.name), ['a1', 'b1', 'c1', 'a2', 'c2', 'a3']);
  assert.deepEqual(takeInTurns(cards, 4, 1).map((entry) => entry.name), ['b1', 'c1', 'a1', 'c2']);
  assert.deepEqual(takeInTurns(cards, 3, 5).map((entry) => entry.name), ['c1', 'a1', 'b1']);
  assert.deepEqual(takeInTurns([], 4, 3), []);
});

test("affordable finds keep to the admin's range, leave out what can't be bought, and share the row", async () => {
  const row = (await visitor.get('/api/home/affordable?limit=12').expect(200)).body as { products: Card[]; range: { min: number; max: number } };
  assert.deepEqual(row.range, { min: 5, max: 50 });
  assert.deepEqual(names(row.products).sort(), ['Avocado', 'Garden egg', 'Onion', 'Pepper', 'Pineapple', 'Rice', 'Tomato']);
  assert.ok(row.products.every((card) => card.price >= 5 && card.price <= 50 && card.stock > 0));
  // One card from each seller before either gets a second.
  const sellers = row.products.map((card) => card.seller.slug);
  assert.equal(new Set(sellers.slice(0, 2)).size, 2, `turns: ${sellers.join(',')}`);
  assert.equal(new Set(sellers.slice(2, 4)).size, 2, `turns: ${sellers.join(',')}`);

  const content = (await admin.get('/api/admin/content').expect(200)).body.content;
  await admin.put('/api/admin/content/home').set(header).send({ ...content.home, affordableMin: 9, affordableMax: 12 }).expect(200);
  const narrow = (await visitor.get('/api/home/affordable?limit=12').expect(200)).body as { products: Card[] };
  assert.deepEqual(names(narrow.products).sort(), ['Garden egg', 'Onion', 'Tomato']);
  await admin.put('/api/admin/content/home').set(header).send(content.home).expect(200);
});

test('popular products are what customers received in the last 30 days, then the best rated', async () => {
  const user = new mongoose.Types.ObjectId();
  const line = (name: string, quantity: number) => ({ product: ids[name], quantity, name, price: 1 });
  const day = 24 * 60 * 60 * 1000;
  // Written straight to the collection: only status, date and lines matter to the ranking.
  await Order.collection.insertMany([
    { user, status: 'Delivered', createdAt: new Date(Date.now() - 2 * day), items: [line('Pineapple', 9), line('Onion', 2)] },
    { user, status: 'Delivered', createdAt: new Date(Date.now() - 5 * day), items: [line('Tomato', 6)] },
    { user, status: 'Delivered', createdAt: new Date(Date.now() - 8 * day), items: [line('Pepper', 5), line('Garden egg', 4), line('Tilapia', 1)] },
    { user, status: 'Cancelled', createdAt: new Date(Date.now() - day), items: [line('Avocado', 50)] },
    { user, status: 'Delivered', createdAt: new Date(Date.now() - 60 * day), items: [line('Goat meat', 99)] },
    { user, status: 'Delivered', createdAt: new Date(Date.now() - 3 * day), items: [line('Mango', 30)] },
  ]);
  forgetPopular();
  const row = (await visitor.get('/api/home/popular?limit=8').expect(200)).body.products as Card[];
  // Mango sold most but is out of stock; Accra Fresh's 4th and 5th best sellers (Onion, Tilapia) wait behind others.
  assert.deepEqual(names(row).slice(0, 6), ['Pineapple', 'Tomato', 'Pepper', 'Garden egg', 'Onion', 'Tilapia']);
  assert.equal(row.length, 8, 'the places left are filled by rating');
  assert.ok(!names(row).includes('Goat meat') || names(row).indexOf('Goat meat') >= 6, 'an old sale counts for nothing');
  assert.ok(!names(row).includes('Mango') && !names(row).includes('Closed okra'));
  assert.ok(!JSON.stringify(row).includes('units'), 'no sales counts are sent');
});

test('current cards by ID come back in the order asked, without products that are no longer public', async () => {
  const asked = [ids.Avocado, ids['Draft kale'], ids.Tomato, new mongoose.Types.ObjectId(), ids['Closed okra'], ids.Rice].map(String);
  const { products } = (await visitor.get(`/api/home/products?ids=${[...asked, 'not-an-id', String(ids.Avocado)].join(',')}`).expect(200)).body as { products: Card[] };
  assert.deepEqual(names(products), ['Avocado', 'Tomato', 'Rice']);
  await Product.updateOne({ _id: ids.Tomato }, { $set: { price: 11, stock: 2 } });
  const fresh = (await visitor.get(`/api/home/products?ids=${ids.Tomato}`).expect(200)).body.products as Card[];
  assert.deepEqual([fresh[0]!.price, fresh[0]!.stock], [11, 2], 'always the current price and stock');
  assert.deepEqual((await visitor.get('/api/home/products').expect(200)).body.products, []);
});

test('homepage section settings are checked, saved and sent to the storefront', async () => {
  const content = (await admin.get('/api/admin/content').expect(200)).body.content;
  assert.deepEqual(content.home, { lowStockAt: 5, affordableMin: 5, affordableMax: 50, perSection: 12, hidden: [] });
  const save = (home: object) => admin.put('/api/admin/content/home').set(header).send({ ...content.home, ...home });
  await save({ affordableMin: 60, affordableMax: 10 }).expect(400);
  await save({ lowStockAt: 0 }).expect(400);
  await save({ perSection: 50 }).expect(400);
  await save({ hidden: ['nonsense'] }).expect(400);
  await save({ lowStockAt: 3, hidden: ['explore', 'explore'] }).expect(200);
  const site = (await visitor.get('/api/content').expect(200)).body;
  assert.deepEqual([site.home.lowStockAt, site.home.hidden], [3, ['explore']]);
  await visitor.put('/api/admin/content/home').set(header).send(content.home).expect(401);
  await save({}).expect(200);
});

test('Recently Viewed: a signed-in customer\'s own list, newest first, at most 20, current cards only', async () => {
  await visitor.get('/api/home/recent').expect(401);
  await visitor.post('/api/home/recent').set(header).send({ ids: [String(ids.Tomato)] }).expect(401);
  const ama = browser(app), kofi = browser(app);
  await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama.recent@example.com', password: 'Test-password-123' }).expect(201);
  await kofi.post('/api/auth/register').set(header).send({ fullName: 'Kofi Mensah', email: 'kofi.recent@example.com', password: 'Test-password-123' }).expect(201);
  const list = async (agent = ama) => {
    const answer = await agent.get('/api/home/recent').expect(200);
    assert.match(answer.headers['cache-control'] ?? '', /private, no-store/);
    return names(answer.body.products as Card[]);
  };
  assert.deepEqual(await list(), []);
  // A guest's browser list on sign-in (newest first), then two product pages opened.
  await ama.post('/api/home/recent').set(header).send({ ids: [String(ids.Onion), String(ids.Tomato)] }).expect(204);
  await ama.post('/api/home/recent').set(header).send({ ids: [String(ids.Avocado)] }).expect(204);
  await ama.post('/api/home/recent').set(header).send({ ids: [String(ids.Tomato)] }).expect(204);
  assert.deepEqual(await list(), ['Tomato', 'Avocado', 'Onion'], 'newest first, no repeats');
  // Unknown and hidden products: an unknown ID is not stored; a product that isn't public is left out of the cards.
  await ama.post('/api/home/recent').set(header).send({ ids: [String(new mongoose.Types.ObjectId()), String(ids['Draft kale'])] }).expect(204);
  assert.deepEqual(await list(), ['Tomato', 'Avocado', 'Onion']);
  for (const bad of [{}, { ids: [] }, { ids: ['nope'] }, { ids: Array.from({ length: 21 }, () => String(new mongoose.Types.ObjectId())) }])
    await ama.post('/api/home/recent').set(header).send(bad).expect(400);
  // Each customer sees only their own.
  assert.deepEqual(await list(kofi), []);
  // At most 20 are kept.
  const many = await Product.insertMany(Array.from({ length: 22 }, (_, index) => ({ ...listing, name: `Bulk ${index}`, vendorId: ids.lakeVendor, price: 3, stock: 5, category: 'vegetables-herbs' })));
  for (const product of many) await ama.post('/api/home/recent').set(header).send({ ids: [String(product._id)] }).expect(204);
  const kept = await list();
  assert.equal(kept.length, 20);
  assert.equal(kept[0], 'Bulk 21');
  await Product.deleteMany({ _id: { $in: many.map((product) => product._id) } });
  // Clear.
  await ama.delete('/api/home/recent').set(header).expect(204);
  assert.deepEqual(await list(), []);
});
