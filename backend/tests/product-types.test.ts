/**
 * Product types: the built-in list, its management, and the rules a type puts on selling options, through HTTP against a
 * temporary in-memory replica set (never the real database).
 *
 * Covers: the 24 subcategories inside the 11 categories; that nothing built in contradicts itself; labels for packs and
 * size names; different rules inside one category; nested packs; containers without a standard size; every refused
 * combination; changing a category or type; listings from before types existed; review; administrators' changes; the
 * basket, checkout and order of a nested pack; pre-orders; and that another seller can't reach any of it.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { mainCategories, mainCategorySlugs } from '../config/mainCategories.js';
import { defaultProductTypes, defaultSubcategories, otherTypeCode } from '../config/productTypes.js';
import { defaultSellingUnits } from '../config/sellingUnits.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import Category from '../models/Category.js';
import Order from '../models/Order.js';
import PlatformOperation from '../models/PlatformOperation.js';
import Product from '../models/Product.js';
import ProductType from '../models/ProductType.js';
import Vendor from '../models/Vendor.js';
import { optionIdentity, optionsOf, suggestedLabel } from '../models/productOptions.js';
import { misfit } from '../services/productTypes.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const credentials = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({
  jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: credentials,
  verifySignUps: false, marketplaceCheckout: true,
});
type Agent = ReturnType<typeof browser>;
const [admin, staff, alice, bob, ama, visitor] = Array.from({ length: 6 }, () => browser(app)) as [Agent, Agent, Agent, Agent, Agent, Agent];
type Option = { _id: string; label: string; price: number; stock: number; itemCount?: number; itemUnit?: string };
type Shown = { _id: string; productType?: string; stock: number; moderationStatus: string; variants: Option[] };
const password = 'Test-password-123';
const farmA = '/api/vendors/farm-a/products', farmB = '/api/vendors/farm-b/products';
const base = { description: 'Fresh from the farm', image: 'https://example.com/fruit.webp' };
const units = new Map(defaultSellingUnits.map((unit) => [unit.code, unit]));
const sized = (sellingUnit: string, extra: object = {}) => ({ sellingUnit, price: 10, stock: 5, ...extra });
const kg = (amount: number, extra: object = {}) => sized('kilogram', { packageQuantity: amount, ...extra });
const list = (agent: Agent, url: string, name: string, category: string, productType: unknown, variants: object[], extra: object = {}) =>
  agent.post(url).set(header).send({ ...base, name, category, ...(productType !== undefined && { productType }), variants, ...extra });
const labels = (product: Shown) => product.variants.map((option) => option.label);
let database: MongoMemoryReplSet;
let amaAddress: string;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_product_types'));
  await Category.create([...mainCategories.map(({ slug, name }) => ({ slug, name })), { slug: 'gift-hampers', name: 'Gift hampers' }]);
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  for (const [agent, name, slug] of [[alice, 'alice', 'farm-a'], [bob, 'bob', 'farm-b']] as const) {
    const id = (await agent.post('/api/auth/register').set(header).send({ fullName: `${name} Seller`, email: `${name}@example.test`, password }).expect(201)).body.user._id;
    const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: slug, slug }).expect(201)).body.vendor;
    await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
    await admin.put(`/api/admin/vendors/${vendor._id}/members/${id}`).set(header).send({ active: true }).expect(200);
  }
  await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.com', password }).expect(201);
  amaAddress = (await ama.post('/api/addresses').set(header)
    .send({ label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' }).expect(201)).body.addresses[0]._id;
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('the built-in list: 24 subcategories inside the 11 categories, and nothing in it contradicts itself', () => {
  const codes = new Set(defaultSubcategories.map((entry) => entry.code));
  assert.deepEqual([defaultSubcategories.length, codes.size], [24, 24]);
  assert.deepEqual(new Set(defaultSubcategories.map((entry) => entry.category)), new Set(mainCategorySlugs), 'every category has at least one, and no other category is named');
  const named = defaultProductTypes.filter((type) => !codes.has(type.code.replace(/-other$/, '')) || !type.code.endsWith('-other'));
  assert.equal(named.length, 89);
  assert.equal(new Set(defaultProductTypes.map((type) => type.code)).size, defaultProductTypes.length, 'codes are unique');
  assert.ok(units.has('box') && units.has('cup'));
  const words = new Map<string, string>();
  for (const type of defaultProductTypes) {
    assert.ok(codes.has(type.subcategory), type.code);
    for (const code of type.units) {
      assert.ok(units.has(code), `${type.code} recommends ${code}`);
      assert.equal(misfit({ sellingUnit: code }, type, units), null, `${type.code} recommends ${code}, which it refuses`);
    }
    for (const preset of type.presets) {
      const what = `${type.code}: ${JSON.stringify(preset)}`;
      const unit = units.get(preset.sellingUnit);
      assert.ok(unit, what);
      assert.equal(misfit(preset, type, units), null, what);
      assert.ok(!preset.itemUnit || preset.itemUnit === type.item || units.has(preset.itemUnit), what);
      // Without the cut-off, a label that is too long would end in half a word.
      assert.ok(suggestedLabel(unit, preset.packageQuantity, preset.measurementUnit, preset.approximate,
        { ...preset, itemName: preset.itemUnit && (units.get(preset.itemUnit)?.name.toLowerCase() ?? preset.itemUnit), noun: units.has(type.item) ? undefined : type.item }).length < 40, what);
    }
    for (const word of type.words) {
      assert.equal(words.get(word), undefined, `"${word}" names two types`);
      words.set(word, type.code);
    }
  }
});

test('labels say what a pack holds and what is only roughly known, and different packs are different options', () => {
  const unit = (code: string) => units.get(code)!;
  const pack = (itemCount: number, itemName: string) => ({ itemCount, itemName });
  assert.equal(suggestedLabel(unit('carton'), 500, 'ml', false, pack(12, 'bottle')), 'Carton of 12 × 500ml bottles');
  assert.equal(suggestedLabel(unit('tray'), null, null, false, pack(30, 'egg')), 'Tray of 30 eggs');
  assert.equal(suggestedLabel(unit('bundle'), 2, 'kg', true, pack(3, 'tuber')), 'Bundle of 3 tubers (about 2kg each)');
  assert.equal(suggestedLabel(unit('crate'), null, null, false, pack(24, 'bunch')), 'Crate of 24 bunches');
  assert.equal(suggestedLabel(unit('basket'), null, null, false, { sizeName: 'small' }), 'Small basket');
  assert.equal(suggestedLabel(unit('basket'), 20, 'kg', true, { sizeName: 'large' }), 'Large basket (about 20kg)');
  assert.equal(suggestedLabel(unit('piece'), 6, 'pieces', false, { noun: 'egg' }), '6 eggs');
  assert.equal(suggestedLabel(unit('piece'), 1, 'pieces', false, { noun: 'egg' }), '1 egg');
  assert.equal(suggestedLabel(unit('container'), 500, 'ml', true, { sizeName: 'medium', ...pack(120, 'bottle') }), 'Medium container of 120 bottles', 'a rough size is left out, not cut in half');
  const same = (a: object, b: object) => optionIdentity({ label: '', ...a } as never) === optionIdentity({ label: '', ...b } as never);
  const carton = { sellingUnit: 'carton', itemUnit: 'bottle', packageQuantity: 500, measurementUnit: 'ml' };
  assert.ok(!same({ ...carton, itemCount: 12 }, { ...carton, itemCount: 24 }));
  assert.ok(!same({ ...carton, itemCount: 12 }, { sellingUnit: 'carton', packageQuantity: 500, measurementUnit: 'ml' }));
  assert.ok(!same({ ...carton, itemCount: 12 }, { ...carton, itemCount: 12, itemUnit: 'sachet' }));
  assert.ok(same({ ...carton, itemCount: 12 }, { ...carton, itemCount: 12, packageQuantity: 0.5, measurementUnit: 'l' }));
  assert.ok(same({ sellingUnit: 'tray', itemCount: 30, itemUnit: 'piece' }, { sellingUnit: 'tray', packageQuantity: 30, measurementUnit: 'pieces' }), 'a tray saved before packs existed');
});

test('the form gets every subcategory and type in one answer, without administrators\' figures', async () => {
  const { subcategories, types } = (await visitor.get('/api/product-types').expect(200)).body;
  assert.deepEqual([subcategories.length, types.length], [24, defaultProductTypes.length]);
  const eggs = types.find((type: { code: string }) => type.code === 'eggs');
  assert.deepEqual([eggs.sizes, eggs.item], [['count'], 'egg']);
  assert.equal(subcategories.find((entry: { code: string }) => entry.code === eggs.subcategory).category, 'dairy-eggs');
  for (const key of ['productCount', 'isActive', 'builtIn', '_id']) assert.ok(!(key in eggs), key);
  for (const agent of [visitor, alice, ama]) await agent.get('/api/admin/product-types').expect(401);
});

test('products in one category follow their own rules: eggs are counted, milk is poured', async () => {
  const eggs = (await list(alice, farmA, 'Farm eggs', 'dairy-eggs', 'eggs', [
    sized('piece', { packageQuantity: 1 }), sized('piece', { packageQuantity: 6 }), sized('tray', { itemCount: 15, itemUnit: 'egg' }), sized('tray', { itemCount: 30, itemUnit: 'egg', price: 60 }),
  ]).expect(201)).body.product as Shown;
  assert.deepEqual([eggs.productType, labels(eggs)], ['eggs', ['1 egg', '6 eggs', 'Tray of 15 eggs', 'Tray of 30 eggs']]);
  const milk = (await list(alice, farmA, 'Fresh milk', 'dairy-eggs', 'liquid-milk', [
    sized('bottle', { packageQuantity: 500, measurementUnit: 'ml' }), sized('litre', { packageQuantity: 1 }), sized('carton', { itemCount: 12, itemUnit: 'bottle', packageQuantity: 1, measurementUnit: 'l' }),
  ]).expect(201)).body.product as Shown;
  assert.deepEqual(labels(milk), ['500ml bottle', '1L', 'Carton of 12 × 1L bottles']);
  for (const option of [sized('litre', { packageQuantity: 1 }), sized('tray', { packageQuantity: 2, measurementUnit: 'l' }), kg(1)])
    assert.match((await list(alice, farmA, 'Odd eggs', 'dairy-eggs', 'eggs', [option]).expect(400)).body.message, /"Eggs" is sold by number of pieces/);
  // Milk is poured, and evaporated milk comes in tins sold by weight.
  const tin = (await list(alice, farmA, 'Evaporated milk', 'dairy-eggs', 'liquid-milk', [sized('tin', { packageQuantity: 160, measurementUnit: 'g' })]).expect(201)).body.product as Shown;
  assert.deepEqual(labels(tin), ['160g tin']);
  await list(alice, farmA, 'Heavy oil', 'cooking-ingredients', 'cooking-oil', [kg(1)]).expect(400);
});

test('the examples in the brief can be listed, each option with its own price and stock', async () => {
  const bottled = { itemUnit: 'bottle', packageQuantity: 500, measurementUnit: 'ml' };
  const cases: [string, string, string, object[], string[]][] = [
    ['Local rice', 'grains-cereals-legumes', 'rice', [kg(1, { price: 20, stock: 100 }), sized('bag', { packageQuantity: 5, measurementUnit: 'kg', price: 95, stock: 30 }),
      sized('bag', { packageQuantity: 25, measurementUnit: 'kg', price: 450 }), sized('sack', { packageQuantity: 50, measurementUnit: 'kg' }), sized('cup'), sized('olonka')],
    ['1kg', '5kg bag', '25kg bag', '50kg sack', 'Cup', 'Olonka']],
    ['Tomatoes', 'vegetables-herbs', 'tomatoes', [kg(1), sized('basket', { sizeName: 'small' }), sized('basket', { sizeName: 'medium' }), sized('basket', { sizeName: 'large' }), sized('crate', { packageQuantity: 10, measurementUnit: 'kg' })],
      ['1kg', 'Small basket', 'Medium basket', 'Large basket', '10kg crate']],
    ['Bottled water', 'beverages', 'water', [sized('bottle', { packageQuantity: 500, measurementUnit: 'ml' }), sized('pack', { ...bottled, itemCount: 12 }), sized('carton', { ...bottled, itemCount: 24 })],
      ['500ml bottle', 'Pack of 12 × 500ml bottles', 'Carton of 24 × 500ml bottles']],
    ['Pona yam', 'tubers-roots-plantain', 'yam', [sized('tuber'), sized('bundle', { itemCount: 3, itemUnit: 'tuber' }), sized('bundle', { itemCount: 5, itemUnit: 'tuber' }), kg(5)],
      ['Tuber', 'Bundle of 3 tubers', 'Bundle of 5 tubers', '5kg']],
    ['Cooking oil', 'cooking-ingredients', 'cooking-oil', [sized('bottle', { packageQuantity: 500, measurementUnit: 'ml' }), sized('bottle', { packageQuantity: 1, measurementUnit: 'l' }), sized('container', { packageQuantity: 25, measurementUnit: 'l' })],
      ['500ml bottle', '1L bottle', '25L container']],
  ];
  for (const [name, category, type, variants, expected] of cases)
    assert.deepEqual(labels((await list(alice, farmA, name, category, type, variants).expect(201)).body.product), expected, name);
  const rice = (await Product.findOne({ name: 'Local rice' }).lean())!;
  assert.deepEqual(optionsOf(rice).slice(0, 3).map(({ price, stock }) => [price, stock]), [[20, 100], [95, 30], [450, 5]]);
});

test('a product needs no description, but a long one is still refused', async () => {
  const rice = (extra: object) => list(alice, farmA, 'Plain rice', 'grains-cereals-legumes', 'rice', [kg(5)], extra);
  const bare = (await rice({ description: undefined }).expect(201)).body.product;
  assert.equal(bare.description, '');
  assert.equal((await rice({ description: '   ' }).expect(201)).body.product.description, '');
  await rice({ description: 'x'.repeat(1001) }).expect(400);
  await rice({ description: { $ne: '' } }).expect(400);
  // Writing one later, and taking it away again.
  const change = (description: string) => alice.patch(`${farmA}/${bare._id}`).set(header).send({ description }).expect(200);
  assert.equal((await change('From Tamale')).body.product.description, 'From Tamale');
  assert.equal((await change('')).body.product.description, '');
  // The name, photo and options are asked for as before.
  await list(alice, farmA, '', 'grains-cereals-legumes', 'rice', [kg(5)]).expect(400);
  await rice({ image: '' }).expect(400);
});

test('a seller may use a unit that is not recommended, but not a size that makes no sense', async () => {
  assert.ok(!defaultProductTypes.find((type) => type.code === 'tomatoes')!.units.includes('bag'));
  const bag = (await list(alice, farmA, 'Tomatoes by the bag', 'vegetables-herbs', 'tomatoes', [sized('bag', { packageQuantity: 8, measurementUnit: 'kg', approximate: true })]).expect(201)).body.product as Shown;
  assert.deepEqual(labels(bag), ['Bag (about 8kg)']);
  await list(alice, farmA, 'Rice cartons', 'grains-cereals-legumes', 'rice', [sized('carton', { itemCount: 10, itemUnit: 'bag', packageQuantity: 1, measurementUnit: 'kg' })]).expect(201);
  const grains = defaultSubcategories.find((entry) => entry.category === 'grains-cereals-legumes')!.code;
  await list(alice, farmA, 'Something else', 'grains-cereals-legumes', otherTypeCode(grains), [sized('litre', { packageQuantity: 2 }), sized('dozen')]).expect(201);

  const count = await Product.countDocuments();
  const water = { packageQuantity: 500, measurementUnit: 'ml' };
  const refused: [string, string, unknown, object, RegExp][] = [
    ['yam by the litre', 'tubers-roots-plantain', 'yam', sized('litre', { packageQuantity: 1 }), /"Yam" is sold by weight or number of pieces/],
    ['a tuber of rice', 'grains-cereals-legumes', 'rice', sized('tuber'), /sold by weight/],
    ['a dozen rice', 'grains-cereals-legumes', 'rice', sized('dozen'), /sold by weight/],
    ['a carton of 10 pieces of rice', 'grains-cereals-legumes', 'rice', sized('carton', { itemCount: 10, itemUnit: 'piece' }), /such as bags or packs/],
    ['a carton of 10 bags of unknown size', 'grains-cereals-legumes', 'rice', sized('carton', { itemCount: 10, itemUnit: 'bag' }), /size of each bag/],
    ['a basket of any size', 'vegetables-herbs', 'tomatoes', sized('basket'), /small, medium or large/],
    ['a gallon of any size', 'cooking-ingredients', 'palm-oil', sized('gallon'), /small, medium or large/],
    ['a count without its thing', 'beverages', 'water', sized('carton', { itemCount: 12, ...water }), /what the carton holds/],
    ['a thing without a count', 'beverages', 'water', sized('carton', { itemUnit: 'bottle', ...water }), /how many are in the carton/],
    ['an invented thing', 'beverages', 'water', sized('carton', { itemCount: 12, itemUnit: 'gadget' }), /from the list/],
    ['kilograms as things', 'beverages', 'water', sized('carton', { itemCount: 12, itemUnit: 'kilogram' }), /from the list/],
    ['a pack of one', 'beverages', 'water', sized('pack', { itemCount: 1, itemUnit: 'bottle' }), /from 2 to/],
    ['half a bottle', 'beverages', 'water', sized('pack', { itemCount: 2.5, itemUnit: 'bottle' }), /whole number/],
    ['counted twice', 'dairy-eggs', 'eggs', sized('tray', { itemCount: 30, itemUnit: 'egg', packageQuantity: 30, measurementUnit: 'pieces' }), /already says how many/],
    ['a kilogram of 12 things', 'tubers-roots-plantain', 'yam', kg(1, { itemCount: 12, itemUnit: 'tuber' }), /can't hold separate items/],
    ['a small kilogram', 'tubers-roots-plantain', 'yam', kg(1, { sizeName: 'small' }), /sold by the kilogram/],
    ['an invented size name', 'vegetables-herbs', 'tomatoes', sized('basket', { sizeName: 'huge' }), /small, medium or large/],
    ['an unknown type', 'vegetables-herbs', 'spaceships', kg(1), /from the list/],
    ['a type of another category', 'vegetables-herbs', 'eggs', kg(1), /isn't in this category/],
    ['a type that is not text', 'vegetables-herbs', { $ne: 1 }, kg(1), /isn't valid/],
  ];
  for (const [name, category, type, option, message] of refused) {
    const response = await list(alice, farmA, name, category, type, [option]);
    assert.equal(response.status, 400, `${name}: ${response.status}`);
    assert.match(response.body.message, message, name);
  }
  assert.equal(await Product.countDocuments(), count, 'nothing was saved');
});

test('listings from before types existed keep selling, and can be given a type without a new review', async () => {
  // Saved straight to the database, as they were before: the forms can't make a listing without a type any more.
  const vendorId = (await Product.findOne({ productType: 'eggs' }).lean())!.vendorId!;
  const earlier = async (fields: object) => { const { _id } = await Product.create({ ...base, vendorId, ...fields }); return { _id: String(_id) }; };
  const old = await earlier({ name: 'Old rice', category: 'grains-cereals-legumes', price: 18, unit: 'Cup', stock: 9 });
  const url = `${farmA}/${old._id}`;
  await Product.updateOne({ _id: old._id }, { $set: { publicationStatus: 'published', moderationStatus: 'approved' } });
  const edit = async (body: object, status = 200) => (await alice.patch(url).set(header).send(body).expect(status)).body.product as Shown;
  let saved = await edit({ variants: [{ _id: old._id, price: 20, stock: 8, expectedStock: 9 }] });
  assert.deepEqual([saved.productType, saved.moderationStatus, labels(saved)], [undefined, 'approved', ['Cup']]);
  saved = await edit({ productType: 'rice' });
  assert.deepEqual([saved.productType, saved.moderationStatus, labels(saved)], ['rice', 'approved', ['Cup']], 'saying what it is changes nothing shoppers read');
  await edit({ productType: null }, 400);
  saved = await edit({ productType: 'maize' });
  assert.deepEqual([saved.productType, saved.moderationStatus], ['maize', 'pending'], 'changing it afterwards does go to review');

  // A basket saved before sizes were asked for can be given a type, repriced and restocked, but not resized to another mystery.
  const basket = await earlier({ name: 'Old basket', category: 'vegetables-herbs', price: 40, unit: 'Basket', stock: 5 });
  await Product.updateOne({ _id: basket._id }, { $set: { variants: [{ _id: basket._id, label: 'Basket', sellingUnit: 'basket', price: 40, originalPrice: 40, stock: 5, isActive: true }] } });
  const change = (body: object) => alice.patch(`${farmA}/${basket._id}`).set(header).send(body);
  await change({ productType: 'tomatoes', variants: [{ _id: basket._id, price: 44 }] }).expect(200);
  await change({ variants: [{ _id: basket._id, stock: 2, expectedStock: 5 }] }).expect(200);
  assert.match((await change({ variants: [{ _id: basket._id, sellingUnit: 'sack' }] }).expect(400)).body.message, /say how big it is/);
});

test('a new product must say what it is, where its category has product types', async () => {
  for (const type of [undefined, null, '']) assert.match((await list(alice, farmA, 'What is it', 'vegetables-herbs', type, [kg(1)]).expect(400)).body.message, /Choose the product type/);
  assert.match((await list(admin, '/api/products', 'What is it', 'vegetables-herbs', undefined, [kg(1)]).expect(400)).body.message, /Choose the product type/);
  // The older single price and unit keep working without a type; one that is sent is still checked.
  const older = { ...base, category: 'beverages', price: 5, unit: '500ml', stock: 3 };
  const made = (await alice.post(farmA).set(header).send({ ...older, name: 'Older form' }).expect(201)).body.product as Shown;
  assert.deepEqual([made.productType, made.moderationStatus], [undefined, 'pending']);
  assert.match((await alice.post(farmA).set(header).send({ ...older, name: 'Older form', productType: 'eggs' }).expect(400)).body.message, /isn't in this category/);
  const water = (await alice.post(farmA).set(header).send({ ...base, name: 'Plain water', category: 'beverages', productType: 'water', price: 5, unit: '500ml', stock: 3 }).expect(201)).body.product as Shown;
  assert.deepEqual([water.productType, labels(water)], ['water', ['500ml']]);
  // A category without subcategories asks for nothing.
  const hamper = (await list(alice, farmA, 'Plain hamper', 'gift-hampers', undefined, [sized('basket')]).expect(201)).body.product as Shown;
  assert.equal(hamper.productType, undefined);
});

test('changing the category or type never corrupts saved options: what no longer fits must be put right first', async () => {
  const yam = (await list(alice, farmA, 'Yam or oil', 'tubers-roots-plantain', 'yam', [sized('tuber'), kg(5)]).expect(201)).body.product as Shown;
  const url = `${farmA}/${yam._id}`;
  const edit = (body: object) => alice.patch(url).set(header).send(body);
  assert.match((await edit({ category: 'cooking-ingredients' }).expect(400)).body.message, /isn't in this category/);
  assert.match((await edit({ category: 'cooking-ingredients', productType: 'palm-oil' }).expect(400)).body.message, /^Tuber: "Palm oil" is sold by/);
  const unchanged = (await Product.findById(yam._id).lean())!;
  assert.deepEqual([unchanged.category, unchanged.productType, unchanged.variants?.length], ['tubers-roots-plantain', 'yam', 2], 'nothing was half saved');
  // Saved options are never deleted: the old ones are switched off and the new one is added.
  const moved = (await edit({ category: 'cooking-ingredients', productType: 'palm-oil', variants: [
    ...yam.variants.map((option) => ({ _id: option._id, isActive: false })), sized('bottle', { packageQuantity: 1, measurementUnit: 'l' }),
  ] }).expect(200)).body.product as Shown;
  assert.deepEqual(labels(moved), ['Tuber', '5kg', '1L bottle']);
  assert.match((await edit({ variants: [{ _id: yam._id, isActive: true }] }).expect(400)).body.message, /^Tuber: /, "one that no longer fits can't be switched back on");
  // A category without subcategories has no types to choose.
  const hamper = (await edit({ category: 'gift-hampers' }).expect(200)).body.product as Shown;
  assert.equal(hamper.productType, undefined);
  await edit({ productType: 'palm-oil' }).expect(400);
});

test('administrators manage the list; everyone else is refused, and every change is recorded', async () => {
  const url = '/api/admin/product-types';
  const seafood = defaultSubcategories.find((entry) => entry.category === 'fish-seafood')!.code;
  const added = { name: 'Snails', subcategory: seafood, units: ['piece', 'basket'], sizes: ['weight', 'count'], item: 'snail', words: ['Giant snail', ' giant snail ', 'nwa'], presets: [{ sellingUnit: 'basket', itemCount: 12, itemUnit: 'snail' }] };
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Catalogue Staff', email: 'catalogue@greenfarm.test', permissions: ['catalog:read', 'catalog:write'], password: 'Catalogue-staff-123', temporaryPassword: 'Catalogue-staff-123' });
  await staff.post('/api/auth/admin/login').set(header).send({ email: 'catalogue@greenfarm.test', password: 'Catalogue-staff-123' }).expect(200);
  // Their own password first: until then everything is refused, whatever they may do.
  await staff.patch('/api/admin/account/password').set(header).send({ currentPassword: 'Catalogue-staff-123', newPassword: 'Catalogue-staff-456', confirmPassword: 'Catalogue-staff-456' }).expect(200);
  await staff.get('/api/products/stats').expect(200);
  assert.equal((await staff.get(url)).status, 403, 'staff who may edit products may not read or change the rules');
  assert.equal((await staff.patch('/api/admin/selling-units/box').set(header).send({ isActive: false })).status, 403);
  for (const agent of [visitor, ama, alice, staff]) {
    for (const response of [await agent.post(url).set(header).send(added), await agent.patch(`${url}/eggs`).set(header).send({ isActive: false }),
      await agent.post(`${url}/subcategories`).set(header).send({ name: 'Mine', category: 'beverages' }), await agent.patch(`${url}/subcategories/${seafood}`).set(header).send({ isActive: false })])
      assert.equal(response.status, agent === staff ? 403 : 401);
  }
  const { type } = (await admin.post(url).set(header).send(added).expect(201)).body;
  assert.deepEqual([type.code, type.words], ['snails', ['giant snail', 'nwa']]);
  await admin.post(url).set(header).send(added).expect(409);
  const listed = (await list(alice, farmA, 'Snails', 'fish-seafood', 'snails', [sized('basket', { itemCount: 12, itemUnit: 'snail' }), sized('piece', { packageQuantity: 1 })]).expect(201)).body.product as Shown;
  assert.deepEqual(labels(listed), ['Basket of 12 snails', '1 snail']);
  const wrong: [object, RegExp][] = [
    [{ name: 'A', subcategory: 'nowhere' }, /subcategory/], [{ name: 'B', units: ['litre'] }, /Litre can't be recommended/], [{ name: 'C', units: ['spaceship'] }, /selling units list/],
    [{ name: 'D', sizes: [] }, /Choose weight/], [{ name: 'E', sizes: ['length'] }, /Choose weight/], [{ name: 'F', vendorId: '1' }, /cannot change/],
    [{ name: 'G', presets: [{ sellingUnit: 'bottle', packageQuantity: 1, measurementUnit: 'l' }] }, /Example 1/], [{ name: '' }, /name/i],
  ];
  for (const [body, message] of wrong) assert.match((await admin.post(url).set(header).send({ ...added, ...body }).expect(400)).body.message, message);

  // A built-in type is renamed and widened, and keeps its code.
  const eggs = (await admin.patch(`${url}/eggs`).set(header).send({ name: 'Eggs and egg powder', sizes: ['count', 'weight'] }).expect(200)).body.type;
  assert.deepEqual([eggs.code, eggs.name, eggs.item], ['eggs', 'Eggs and egg powder', 'egg']);
  await list(alice, farmA, 'Egg powder', 'dairy-eggs', 'eggs', [kg(1)]).expect(201);
  assert.match((await admin.patch(`${url}/eggs`).set(header).send({ sizes: ['volume'] }).expect(400)).body.message, /can't be recommended/);
  await admin.patch(`${url}/eggs`).set(header).send({ code: 'omelettes' }).expect(400);
  await admin.patch(`${url}/${otherTypeCode(seafood)}`).set(header).send({ isActive: false }).expect(400);
  await admin.patch(`${url}/nothing`).set(header).send({ isActive: false }).expect(404);
  assert.equal(await ProductType.countDocuments(), 2, 'only differences from the built-in list are stored');

  // Switched off: the product that has it carries on, and even gets new options; new listings can't choose it.
  await admin.patch(`${url}/snails`).set(header).send({ isActive: false }).expect(200);
  await alice.patch(`${farmA}/${listed._id}`).set(header).send({ variants: [{ _id: listed._id, price: 33 }, sized('piece', { packageQuantity: 5 })] }).expect(200);
  assert.match((await list(alice, farmA, 'More snails', 'fish-seafood', 'snails', [sized('piece', { packageQuantity: 1 })]).expect(400)).body.message, /can't be chosen any more/);

  // Subcategories: one for a category that had none, and a built-in one renamed and switched off.
  const hampers = (await admin.post(`${url}/subcategories`).set(header).send({ name: 'Fruit hampers', category: 'gift-hampers' }).expect(201)).body.subcategory;
  assert.equal(hampers.code, 'fruit-hampers');
  await admin.post(`${url}/subcategories`).set(header).send({ name: 'fruit HAMPERS', category: 'gift-hampers' }).expect(409);
  await admin.post(`${url}/subcategories`).set(header).send({ name: 'Lost', category: 'nowhere' }).expect(400);
  await list(alice, farmA, 'Hamper', 'gift-hampers', otherTypeCode('fruit-hampers'), [sized('basket', { sizeName: 'large' })]).expect(201);
  await admin.patch(`${url}/subcategories/${seafood}`).set(header).send({ name: 'From the sea', isActive: false }).expect(200);
  const shown = (await visitor.get('/api/product-types').expect(200)).body as { subcategories: { code: string }[]; types: { code: string; subcategory: string }[] };
  assert.ok(shown.subcategories.some((entry) => entry.code === 'fruit-hampers') && !shown.subcategories.some((entry) => entry.code === seafood));
  assert.ok(!shown.types.some((entry) => entry.subcategory === seafood));
  const all = (await admin.get(url).expect(200)).body as { types: { code: string; productCount: number; builtIn: boolean }[]; withoutType: number };
  assert.deepEqual(all.types.filter((entry) => ['snails', 'eggs'].includes(entry.code)).map((entry) => [entry.code, entry.builtIn, entry.productCount]).sort(), [['eggs', true, 2], ['snails', false, 1]]);
  assert.equal(all.withoutType, await Product.countDocuments({ productType: { $exists: false } }));
  assert.deepEqual([await PlatformOperation.countDocuments({ action: 'product-type-saved' }), await PlatformOperation.countDocuments({ action: 'subcategory-saved' })], [3, 2]);
});

test('two administrators saving subcategories of one category at once keep both', async () => {
  const save = (name: string) => admin.post('/api/admin/product-types/subcategories').set(header).send({ name, category: 'gift-hampers' });
  const made = await Promise.all([save('Wine hampers'), save('Baby hampers')]);
  assert.deepEqual(made.map((response) => response.status), [201, 201]);
  const { subcategories } = (await visitor.get('/api/product-types').expect(200)).body;
  assert.deepEqual(subcategories.filter((entry: { category: string }) => entry.category === 'gift-hampers').map((entry: { code: string }) => entry.code).sort(), ['baby-hampers', 'fruit-hampers', 'wine-hampers']);
});

test('a nested pack goes through the shop, basket, checkout and order exactly as chosen', async () => {
  const bottled = { packageQuantity: 500, measurementUnit: 'ml' };
  const water = (await list(admin, '/api/products', 'Spring water', 'beverages', 'water', [
    sized('bottle', { ...bottled, price: 4, stock: 50 }), sized('carton', { ...bottled, itemCount: 12, itemUnit: 'bottle', price: 40, stock: 3 }),
  ]).expect(201)).body.product as Shown;
  const [bottle, carton] = water.variants as [Option, Option];
  const page = (await visitor.get(`/api/products/${water._id}`).expect(200)).body.product as Shown;
  assert.deepEqual(page.variants.map(({ label, itemCount, itemUnit }) => [label, itemCount, itemUnit]), [['500ml bottle', undefined, undefined], ['Carton of 12 × 500ml bottles', 12, 'bottle']]);
  assert.ok(!('productType' in page), 'shoppers are not sent the type');
  await ama.post('/api/cart').set(header).send({ productId: water._id, variantId: carton._id, quantity: 2 }).expect(200);
  const { quote } = (await ama.get(`/api/checkout/greenfarm/quote?addressId=${amaAddress}`).expect(200)).body;
  assert.deepEqual(quote.items.map((item: { unit: string; price: number; quantity: number }) => [item.unit, item.price, item.quantity]), [['Carton of 12 × 500ml bottles', 40, 2]]);
  const { order } = (await ama.post('/api/checkout/greenfarm/orders').set(header).set('Idempotency-Key', `checkout-${randomBytes(8).toString('hex')}`)
    .send({ addressId: amaAddress, deliveryInstructions: '', expectedTotal: quote.total }).expect(201)).body;
  const line = (await Order.findById(order._id).lean())!.items[0]!;
  assert.deepEqual([line.unit, line.itemCount, line.itemUnit, line.packageQuantity, line.measurementUnit, line.price], ['Carton of 12 × 500ml bottles', 12, 'bottle', 500, 'ml', 40]);
  const stored = optionsOf((await Product.findById(water._id).lean())!);
  assert.deepEqual(stored.map((option) => [String(option._id), option.stock]), [[bottle._id, 50], [carton._id, 1]], 'cartons are counted, not bottles');
});

test('a type works the same for an option on pre-order, whose places stay apart from stock', async () => {
  const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const later = { stock: 0, availability: 'pre-order', preorder: { expectedFrom: day(20), closesAt: day(10), limit: 10, perCustomer: 2 } };
  const rice = (await list(alice, farmA, 'Harvest rice', 'grains-cereals-legumes', 'rice', [
    kg(1, { stock: 100 }), sized('bag', { packageQuantity: 25, measurementUnit: 'kg', ...later }),
  ]).expect(201)).body.product as Shown;
  assert.deepEqual([rice.stock, labels(rice)], [100, ['1kg', '25kg bag']]);
  assert.match((await list(alice, farmA, 'Poured rice', 'grains-cereals-legumes', 'rice', [sized('litre', { packageQuantity: 1, ...later })]).expect(400)).body.message, /sold by weight/);
});

test("another seller can't read or change a listing's type, and a seller can't choose the owner", async () => {
  const mine = (await list(alice, farmA, 'My onions', 'vegetables-herbs', 'onions', [kg(1)], { vendorId: String(GREENFARM_VENDOR_ID) }).expect(201)).body.product as Shown;
  await bob.patch(`${farmB}/${mine._id}`).set(header).send({ productType: 'tomatoes' }).expect(404);
  assert.ok([401, 403, 404].includes((await bob.patch(`${farmA}/${mine._id}`).set(header).send({ productType: 'tomatoes' })).status));
  await bob.patch(`/api/products/${mine._id}`).set(header).send({ productType: 'tomatoes' }).expect(401);
  const stored = (await Product.findById(mine._id).lean())!;
  assert.ok(stored.productType === 'onions' && stored.vendorId && !stored.vendorId.equals(GREENFARM_VENDOR_ID));
});

test('the shop lists one subcategory or product type, finding older listings by their names', async () => {
  const live = { ...base, vendorId: (await Vendor.findOne({ slug: 'farm-a' }).orFail())._id, price: 5, unit: 'kg', stock: 3, publicationStatus: 'published' as const, moderationStatus: 'approved' as 'approved' | 'pending' };
  const grains = 'grains-cereals-legumes', sea = 'fish-seafood';
  const made = await Product.create([
    { ...live, name: 'Menu golden grains', category: grains, productType: 'rice' },
    { ...live, name: 'Menu local RICE 5kg', category: grains },
    { ...live, name: 'Menu white maize', category: grains },
    { ...live, name: 'Menu black-eyed beans', category: grains },
    { ...live, name: 'Menu licorice', category: grains },
    // Says rice, but its seller said it is something else.
    { ...live, name: 'Menu rice husks', category: grains, productType: 'rice-grains-other' },
    { ...live, name: 'Menu rice crackers', category: 'bakery-snacks' },
    { ...live, name: 'Menu rice in review', category: grains, moderationStatus: 'pending' },
    { ...live, name: 'Menu smoked fish', category: sea },
    { ...live, name: 'Menu red fish', category: sea },
  ]);
  const shown = async (query: string) => {
    const { body } = await visitor.get(`/api/products?q=menu&sort=name&view=card&${query}`).expect(200);
    assert.equal(body.pagination.total, body.products.length);
    return body.products.map((product: { name: string }) => product.name.replace('Menu ', ''));
  };
  assert.deepEqual(await shown('type=rice'), ['golden grains', 'local RICE 5kg']);
  assert.deepEqual(await shown(`category=${grains}&type=rice`), ['golden grains', 'local RICE 5kg'], 'the same inside its category');
  assert.deepEqual(await shown('category=dairy-eggs&type=rice'), [], 'and nothing in another');
  assert.deepEqual(await shown('subcategory=rice-grains'), ['golden grains', 'local RICE 5kg', 'rice husks', 'white maize']);
  assert.deepEqual(await shown('subcategory=beans-legumes'), ['black-eyed beans'], 'written with a hyphen');
  assert.deepEqual(await shown('subcategory=beans-legumes&type=rice'), []);
  assert.deepEqual(await shown('type=fresh-fish'), ['red fish'], 'smoked fish has its own type');
  assert.deepEqual(await shown('type=dried-fish'), ['smoked fish']);
  assert.deepEqual(await shown('type=rice&maxPrice=1'), [], 'the other filters still apply');
  assert.deepEqual(await shown('type=nothing-like-it'), []);
  assert.deepEqual(await shown('type=.*'), []);
  assert.equal((await Product.findById(made[1]!._id).lean())!.productType, undefined, 'looking never changes a listing');
  // The menu's counts are what a shopper then finds, whether or not the listings have a type.
  const counted = async () => (await visitor.get('/api/product-types/summary').expect(200)).body.subcategories as Record<string, { count: number }>;
  const summary = await counted();
  assert.deepEqual(Object.keys(summary).sort(), (await visitor.get('/api/product-types').expect(200)).body.subcategories.map((entry: { code: string }) => entry.code).sort());
  for (const [code, { count }] of Object.entries(summary))
    assert.equal(count, (await visitor.get(`/api/products?subcategory=${code}&limit=1`).expect(200)).body.pagination.total, code);
  assert.deepEqual(summary['frozen-foods'], { count: 0 });
  // The same for each type on the Categories page; a type without products is left out.
  const byType = (await visitor.get('/api/product-types/summary').expect(200)).body.types as Record<string, { count: number; image: string }>;
  for (const code of ['rice', 'maize'])
    assert.equal(byType[code]!.count, (await visitor.get(`/api/products?type=${code}&limit=1`).expect(200)).body.pagination.total, code);
  assert.equal(byType.rice!.image, live.image, "the photo is a product's own");
  assert.equal(byType['frozen-vegetables'], undefined);
  assert.equal(byType['fresh-fish'], undefined, 'nor one whose subcategory is switched off');
  await Product.updateOne({ _id: made[3]!._id }, { $set: { publicationStatus: 'draft' } });
  assert.equal((await counted())['beans-legumes']!.count, summary['beans-legumes']!.count - 1, 'a draft is not counted');
  // An administrator's own subcategory and type, with words that mean something in a pattern.
  await Category.updateOne({ slug: 'gift-hampers' }, { $set: { subcategories: [{ code: 'party-hampers', name: 'Party hampers' }] } });
  await ProductType.create({ code: 'big-hampers', name: 'Big hampers', subcategory: 'party-hampers', units: ['piece'], sizes: ['count'], item: 'hamper', words: ['hamper (xl)'], presets: [] });
  await Product.create({ ...live, name: 'Menu hamper (XL)', category: 'gift-hampers' });
  assert.deepEqual(await shown('type=big-hampers'), ['hamper (XL)']);
});
