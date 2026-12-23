/**
 * The search box's suggestions (GET /api/search/suggestions), through HTTP against a temporary in-memory replica set.
 * Covers: the order of matches, limits, plain words (accents, symbols, odd input), only public products and
 * stores, fresh prices and stock with names kept for a minute, "nothing" meaning the full search finds nothing either,
 * and that private fields never leave the server.
 * Paid spots (2026-12-23): only running boosts bought for the search box, at most 4 before typing and 2 while typing,
 * only when the name fits, at most half for one seller, never shown twice, and the search working without them.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import type { BoostPlace } from '../config/boostPlaces.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import ProductBoost from '../models/ProductBoost.js';
import StoreBoost from '../models/StoreBoost.js';
import { fairShare, forgetSpots } from '../services/searchSponsored.js';
import { forgetSuggestions, sponsoredStart, suggestions } from '../services/searchSuggestions.js';
import { best, fit, plain, soundsLike } from '../services/searchText.js';

let database: MongoMemoryReplSet;
let app: ReturnType<typeof createApp>;
const administration = { phone: '0201234567', address: '12 Market Road', city: 'Accra', region: 'Greater Accra', digitalAddress: 'GA-123-4567' };
const listing = { description: 'From the farm', image: 'https://example.com/item.png', unit: '1kg', category: 'vegetables-herbs', publicationStatus: 'published', moderationStatus: 'approved', price: 10, stock: 5 } as const;
const ask = async (q: string) => (await request(app).get('/api/search/suggestions').query({ q }).expect(200)).body as { products: { name: string; price: number; stock: number }[]; stores: { slug: string }[] };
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

test('how a name sounds', () => {
  const heard = (name: string, ...typed: string[]) => typed.map((query) => soundsLike(plain(name), plain(query)));
  assert.deepEqual(heard('Phone holder', 'fone', 'phon', 'phnoe holdr', 'fone stand'), [4, 4, null, null], 'two slips in a short word are too many');
  assert.deepEqual(heard('Fresh tomatoes', 'tomatto', 'tometo', 'tomatos', 'frsh tomatto'), [4, 4, 4, 4]);
  assert.deepEqual(heard('Cassava', 'kasava', 'casava', 'cassv'), [4, 4, 4], 'also before the word is finished');
  assert.deepEqual([...heard('Corn', 'cord', 'yarn'), ...heard('Yam', 'yaz', 'jam'), ...heard('Mango', 'onion', 'tango'), ...heard('Rice', ''), ...heard('Salt', 'zzzz')], [4, null, null, null, null, null, null, null], '"zzzz" is one sound, too little to go by');
});

test('the best names first, in stock before sold out', async () => {
  assert.deepEqual(await products('tomato'), ['Tomato', 'Tomato leaves', 'Tomato seeds', 'Tomato paste', 'Big red tomato', 'Cherry tomato', 'Supertomatoes']);
  assert.deepEqual(await products('TOM red'), ['Big red tomato']);
  assert.deepEqual(await products('supert'), ['Supertomatoes']);
  assert.deepEqual(await products('creme fr'), ['Crème fraîche']);
});

test('only public products and open stores', async () => {
  for (const hidden of ['draft', 'waiting', 'closed']) assert.deepEqual(await ask(hidden), { sponsored: [], products: [], stores: [] }, hidden);
  const farm = await ask('farm');
  assert.deepEqual(farm.stores, [{ slug: 'lake-farm', name: 'Lake Farm', logo: '' }, { slug: 'greenfarm', name: 'GreenFarm', logo: '' }]);
});

test('nothing here means nothing in the full search either', async () => {
  assert.deepEqual(await products('somanya'), ['Mango'], 'found by its description');
  for (const q of ['zzzz', 'somanya', '(100%)', '.*', '$ne']) {
    const full = (await request(app).get('/api/products').query({ q }).expect(200)).body.products as unknown[];
    assert.equal((await products(q)).length > 0, full.length > 0, q);
  }
});

test('short, long and odd input is safe', async () => {
  const none = { sponsored: [], products: [], stores: [] };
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

// ---------- Paid spots ----------
const HOUR = 3_600_000;
type Spot = { kind: string; product?: { name: string; stock: number }; store?: { slug: string; name: string } };
const spotNames = (spots: unknown) => (spots as Spot[]).map((spot) => spot.product?.name ?? `store ${spot.store!.name}`);
const typed = async (q: string) => { forgetSuggestions(); const answer = await ask(q) as unknown as { sponsored: Spot[]; products: { name: string }[]; stores: { name: string }[] }; return { paid: spotNames(answer.sponsored), products: answer.products.map((entry) => entry.name), stores: answer.stores.map((entry) => entry.name) }; };
const start = async () => { forgetSpots(); return spotNames((await request(app).get('/api/search/sponsored').expect(200)).body.sponsored); };
let minute = 0;
async function boost(name: string, change: Record<string, unknown> = {}, places: BoostPlace[] | null = ['suggest']) {
  const store = await Vendor.findOne({ name }).lean(), product = store ? null : await Product.findOne({ name }).lean();
  // Each a minute after the one before, so their order is known.
  const fields = { vendorId: (store?._id ?? product!.vendorId)!, package: { name: 'Week', days: 7, price: 40, ...(places && { places }) }, status: 'active' as const, open: true, by: 'x',
    startsAt: new Date(Date.now() - HOUR + ++minute * 1000), endsAt: new Date(Date.now() + 24 * HOUR), payment: { method: 'momo' as const, paidAt: new Date() }, ...change };
  return store ? StoreBoost.create({ ...fields, storeName: name }) : ProductBoost.create({ ...fields, product: product!._id, productName: name });
}
const clear = () => Promise.all([ProductBoost.deleteMany({}), StoreBoost.deleteMany({})]);

test('one seller gets at most half of the spots while another seller could be shown', () => {
  const spots = (...sellers: string[]) => sellers.map((seller, id) => ({ seller, id }));
  assert.deepEqual(fairShare(spots('a', 'a', 'a', 'b', 'c', 'b'), 4).map((spot) => spot.id), [0, 1, 3, 4]);
  assert.deepEqual(fairShare(spots('a', 'a', 'a', 'b'), 4).map((spot) => spot.id), [0, 1, 3], 'a spot stays empty instead');
  assert.deepEqual(fairShare(spots('a', 'a', 'a', 'a', 'a'), 4).length, 4, 'nobody else is waiting');
  assert.deepEqual(fairShare(spots('a', 'a', 'b'), 2).map((spot) => spot.id), [0, 2]);
  assert.deepEqual(fairShare([], 4), []);
});

test('while typing: up to two paid ones that fit, never repeated below, and the rest in the same order', async () => {
  await clear();
  const before = await typed('tomato');
  assert.deepEqual([before.paid, before.products], [[], ['Tomato', 'Tomato leaves', 'Tomato seeds', 'Tomato paste', 'Big red tomato', 'Cherry tomato', 'Supertomatoes']]);
  await boost('Tomato seeds');
  assert.deepEqual(await typed('tomato'), { paid: ['Tomato seeds'], products: ['Tomato', 'Tomato leaves', 'Tomato paste', 'Big red tomato', 'Cherry tomato', 'Supertomatoes'], stores: [] });
  assert.deepEqual((await typed('mango')).paid, [], 'only when the name fits');
  assert.deepEqual((await typed('somanya')).paid, []);
  await boost('Big red tomato'); await boost('Tomato');
  assert.deepEqual((await typed('tomato')).paid, ['Tomato', 'Tomato seeds'], 'two at most, the best matches');
  assert.deepEqual((await typed('red')).paid, ['Big red tomato']);
  // A product the names list doesn't have yet still isn't lost, and a paid store leaves the list below.
  await boost('Lake Farm');
  assert.deepEqual(await typed('lake'), { paid: ['store Lake Farm'], products: [], stores: [] });
  assert.deepEqual((await typed('farm')).stores, ['GreenFarm']);
  await clear();
});

test('a slip of the finger still finds it, paid or not, but only when nothing else fits', async () => {
  await clear();
  assert.deepEqual((await typed('mengo')).products, ['Mango']);
  await boost('Mango');
  assert.deepEqual(await typed('mengo'), { paid: ['Mango'], products: [], stores: [] });
  await boost('Tomato seeds');
  assert.deepEqual((await typed('tomatto')).paid, ['Tomato seeds']);
  // "Mangrow" fits by itself, so what only sounds like it stays away, paid or not.
  const own = await Product.create({ ...listing, name: 'Mangrow', vendorId: (await Vendor.findOne({ slug: 'lake-farm' }).lean())!._id });
  assert.deepEqual(await typed('mangr'), { paid: [], products: ['Mangrow'], stores: [] });
  await Product.deleteOne({ _id: own._id });
  await clear();
});

test('only running boosts bought for the search box, of what shoppers can buy', async () => {
  await clear();
  await boost('Tomato', {}, null);
  await boost('Tomato leaves', {}, ['home', 'category', 'search']);
  await boost('Tomato seeds', { endsAt: new Date(Date.now() - 1000) });
  await boost('Cherry tomato', { startsAt: new Date(Date.now() + HOUR) });
  await boost('Big red tomato', { status: 'stopped', open: false });
  await boost('Supertomatoes', { status: 'awaiting-payment' });
  for (const hidden of ['Tomato paste', 'Draft tomato', 'Waiting tomato', 'Closed tomato', 'Closed Farm']) await boost(hidden);
  assert.deepEqual([await start(), (await typed('tomato')).paid, (await typed('closed')).paid], [[], [], []], 'older boosts never get this place');
  await clear();
  await boost('Lake Farm');
  await Product.updateMany({ stock: 5 }, { $set: { stock: 0 } });
  assert.deepEqual(await start(), [], 'a store with nothing in stock');
  await Product.updateMany({ stock: 0, name: { $ne: 'Tomato paste' } }, { $set: { stock: 5 } });
  assert.deepEqual(await start(), ['store Lake Farm']);
  await clear();
});

test('before typing: four at most, in turns, kept by the CDN for a moment, with only what the box shows', async () => {
  await clear();
  const names = ['Tomato', 'Tomato leaves', 'Mango', 'Cherry tomato', 'Big red tomato'];
  for (const name of names) await boost(name);
  const seen = new Set<string>();
  // Whole turns, from the start of one.
  const at = Math.floor(Date.now() / 600_000) * 600_000 + 1;
  for (let turn = 0; turn < 5; turn += 1) {
    forgetSpots();
    const shown = spotNames(await sponsoredStart(at + turn * 600_000));
    assert.equal(shown.length, 4);
    assert.equal(new Set(shown).size, 4);
    seen.add(shown[0]!);
  }
  assert.deepEqual([...seen].sort(), [...names].sort(), 'each is first once');
  const answer = await request(app).get('/api/search/sponsored').expect(200);
  assert.match(String(answer.headers['cdn-cache-control']), /max-age=30/);
  assert.deepEqual(Object.keys(answer.body), ['sponsored']);
  for (const spot of answer.body.sponsored) assert.deepEqual([Object.keys(spot).sort(), Object.keys(spot.product).filter((key) => /vendorId|boost|package|payment/i.test(key))], [['kind', 'product'], []]);
  await clear();
  // GreenFarm's own store competes like any other: two of four for Lake Farm.
  const own = await Product.create({ ...listing, name: 'House honey', vendorId: (await Vendor.findOne({ slug: 'greenfarm' }).lean())!._id });
  for (const name of [...names, 'House honey']) await boost(name);
  forgetSpots();
  const shared = spotNames(await sponsoredStart());
  assert.deepEqual([shared.length, shared.includes('House honey')], [3, true]);
  await Product.deleteOne({ _id: own._id });
  await clear();
});

test('a boost that ends is gone at once, one that sells out too, and the search works when boosts can\'t be read', async (t) => {
  await clear(); forgetSuggestions();
  const now = Date.now();
  await boost('Mango', { endsAt: new Date(now + 5000) });
  assert.deepEqual(spotNames(await sponsoredStart(now)), ['Mango']);
  assert.deepEqual(await sponsoredStart(now + 6000), [], 'although the list is still kept');
  await clear(); forgetSpots();
  await boost('Mango');
  assert.deepEqual(spotNames(await sponsoredStart(now)), ['Mango']);
  await Product.updateOne({ name: 'Mango' }, { $set: { stock: 0 } });
  assert.deepEqual(await sponsoredStart(now + 1000), []);
  const sold = await suggestions('mango', now + 1000);
  assert.deepEqual([sold.sponsored, sold.products.map((product) => product.name)], [[], ['Mango']], 'back among the others, sold out');
  await Product.updateOne({ name: 'Mango' }, { $set: { stock: 5 } });

  forgetSuggestions();
  const logged = t.mock.method(console, 'error', () => undefined);
  const broken = t.mock.method(ProductBoost, 'find', () => { throw new Error('boosts are down'); });
  assert.deepEqual([(await ask('mango')).products.map((product) => product.name), (await request(app).get('/api/search/sponsored').expect(200)).body], [['Mango'], { sponsored: [] }]);
  assert.ok(logged.mock.callCount() >= 1);
  broken.mock.restore(); logged.mock.restore();
  forgetSuggestions();
  assert.deepEqual(spotNames(await sponsoredStart()), ['Mango'], 'read again once it works');
  await clear();
});
