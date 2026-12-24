/**
 * Selling units, selling options, per-option cart, checkout and stock, admin delivery charges, and the migration,
 * through HTTP against a temporary in-memory replica set (real MongoDB transactions; never the real database).
 *
 * Covers: the managed unit list; creating products with one and several options and every refused input; editing (price,
 * stock, adding, switching off, another seller's product, stock that changed while a form was open); listing review;
 * what shoppers can and can't see; carts holding several options of one product; checking out one seller with the right
 * option's price and stock; order snapshots; restocking the bought option once; many customers racing for the last
 * units; inventory lists, figures and reports per option; carts and orders from before options existed; switching the
 * delivery fee on and off; and the migration with its undo.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { defaultSellingUnits } from '../config/sellingUnits.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import Cart from '../models/Cart.js';
import Category from '../models/Category.js';
import DeliverySettings from '../models/DeliverySettings.js';
import Notification from '../models/Notification.js';
import Order from '../models/Order.js';
import PlatformOperation from '../models/PlatformOperation.js';
import Product from '../models/Product.js';
import VendorActivity from '../models/VendorActivity.js';
import { optionIdentity, optionsOf, readSize, suggestedLabel, summaryOf } from '../models/productOptions.js';
import { applyOptionPlan, planOptions, restoreOptions } from '../services/optionMigration.js';
import { cancelUnconfirmedOrders, restoreStock, transaction } from '../services/orders.js';
import { browser } from './agent.js';
import { header, saveSettingsPage } from './partners.js';

const credentials = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({
  jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: credentials,
  verifySignUps: false, marketplaceCheckout: true,
});
const [admin, catalogue, alice, bob, ama, kofi, visitor] = Array.from({ length: 7 }, () => browser(app)) as [Agent, Agent, Agent, Agent, Agent, Agent, Agent];
type Agent = ReturnType<typeof browser>;
type Option = { _id: string; label: string; price: number; originalPrice: number; discount: number; stock: number; isActive?: boolean; sellingUnit: string; sku?: string };
type Shown = { _id: string; slug: string; price: number; originalPrice: number; discount: number; unit: string; stock: number; updatedAt: string; moderationStatus: string; variants: Option[] };
const password = 'Test-password-123';
const address = { label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' };
const fields = { description: 'Fresh produce', category: 'grains', image: 'https://example.com/fruit.webp' };
const farmA = '/api/vendors/farm-a/products';
let database: MongoMemoryReplSet;
let rice: Shown; // farm-a, two bags and an olonka
let yam: Shown; // GreenFarm, options
let amaAddress: string, kofiAddress: string;

const bag = (size: number, price: number, stock: number, extra: object = {}) =>
  ({ sellingUnit: 'bag', packageQuantity: size, measurementUnit: 'kg', price, stock, ...extra });
const option = (product: Shown, label: string) => {
  const found = product.variants.find((entry) => entry.label === label);
  assert.ok(found, `${label} in ${product.variants.map((entry) => entry.label).join(', ')}`);
  return found;
};
const stored = async (id: string) => optionsOf((await Product.findById(id).lean())!);
const stockOf = async (product: Shown, label: string) => (await stored(product._id)).find((entry) => entry.label === label)?.stock;
const approve = async (product: { _id: string }) =>
  Product.updateOne({ _id: product._id }, { $set: { publicationStatus: 'published', moderationStatus: 'approved' } });
const add = (agent: Agent, productId: string, variantId: string | undefined, quantity: number) =>
  agent.post('/api/cart').set(header).send({ productId, ...(variantId && { variantId }), quantity });
const quoteFor = async (agent: Agent, slug: string, addressId: string) =>
  (await agent.get(`/api/checkout/${slug}/quote?addressId=${addressId}`).expect(200)).body.quote;
async function place(agent: Agent, slug: string, addressId: string, { key = `checkout-${randomBytes(8).toString('hex')}`, expectedTotal }: { key?: string; expectedTotal?: number } = {}) {
  const total = expectedTotal ?? (await quoteFor(agent, slug, addressId)).total;
  return agent.post(`/api/checkout/${slug}/orders`).set(header).set('Idempotency-Key', key).send({ addressId, deliveryInstructions: '', expectedTotal: total });
}
async function customer(name: string) {
  const agent = browser(app);
  await agent.post('/api/auth/register').set(header).send({ fullName: name, email: `${name.replace(/\W/g, '').toLowerCase()}@example.com`, password }).expect(201);
  const home = (await agent.post('/api/addresses').set(header).send({ ...address, fullName: name }).expect(201)).body.addresses[0]._id as string;
  return { agent, home };
}

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_options'));
  await Category.create([{ name: 'Grains', slug: 'grains' }, { name: 'Tubers', slug: 'tubers' }]);
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  for (const [agent, name] of [[alice, 'alice'], [bob, 'bob']] as const) {
    const id = (await agent.post('/api/auth/register').set(header).send({ fullName: `${name} Seller`, email: `${name}@example.test`, password }).expect(201)).body.user._id;
    const slug = name === 'alice' ? 'farm-a' : 'farm-b';
    const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: slug, slug }).expect(201)).body.vendor;
    await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
    await admin.put(`/api/admin/vendors/${vendor._id}/members/${id}`).set(header).send({ active: true }).expect(200);
  }
  await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.com', password }).expect(201);
  amaAddress = (await ama.post('/api/addresses').set(header).send(address).expect(201)).body.addresses[0]._id;
  await kofi.post('/api/auth/register').set(header).send({ fullName: 'Kofi Mensah', email: 'kofi@example.com', password }).expect(201);
  kofiAddress = (await kofi.post('/api/addresses').set(header).send({ ...address, fullName: 'Kofi Mensah' }).expect(201)).body.addresses[0]._id;
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('option rules: sizes are read, never guessed; labels are suggested; equal sizes are the same option', () => {
  assert.deepEqual(readSize('1.5L'), { sellingUnit: 'litre', packageQuantity: 1.5, measurementUnit: 'l' });
  assert.deepEqual(readSize('12pcs'), { sellingUnit: 'piece', packageQuantity: 12, measurementUnit: 'pieces' });
  assert.deepEqual(readSize('500 g'), { sellingUnit: 'gram', packageQuantity: 500, measurementUnit: 'g' });
  assert.deepEqual(readSize('250ml')?.sellingUnit, 'millilitre');
  for (const unclear of ['Cup', 'kg', 'bag of 5', '0kg', '1.5pcs', '']) assert.equal(readSize(unclear), null, unclear);
  const unit = (code: string) => defaultSellingUnits.find((entry) => entry.code === code)!;
  assert.equal(suggestedLabel(unit('bag'), 5, 'kg'), '5kg bag');
  assert.equal(suggestedLabel(unit('basket'), 20, 'kg', true), 'Basket (about 20kg)');
  assert.equal(suggestedLabel(unit('crate'), 30, 'pieces'), 'Crate of 30 pieces');
  assert.equal(suggestedLabel(unit('gram'), 500, 'g'), '500g');
  assert.equal(suggestedLabel(unit('olonka')), 'Olonka');
  const same = (a: object, b: object) => optionIdentity({ label: '', ...a } as never) === optionIdentity({ label: '', ...b } as never);
  assert.ok(same({ sellingUnit: 'kilogram', packageQuantity: 1, measurementUnit: 'kg' }, { sellingUnit: 'gram', packageQuantity: 1000, measurementUnit: 'g' }));
  assert.ok(!same({ sellingUnit: 'bag', packageQuantity: 1, measurementUnit: 'kg' }, { sellingUnit: 'sack', packageQuantity: 1, measurementUnit: 'kg' }), 'containers are never converted into each other');
  assert.ok(!same({ sellingUnit: 'basket', label: 'Small basket' }, { sellingUnit: 'basket', label: 'Large basket' }));
  const id = new mongoose.Types.ObjectId();
  const at = (price: number, stock: number, isActive = true) => ({ _id: id, label: `${price}`, sellingUnit: 'bag', price, stock, isActive });
  assert.deepEqual(summaryOf([at(20, 0), at(45, 3), at(90, 4), at(1, 50, false)]), { price: 45, originalPrice: 45, discount: 0, unit: '45', stock: 7 }, 'the cheapest that can be bought');
  assert.equal(summaryOf([at(45, 0), at(20, 0)]).price, 20, 'the cheapest when everything is sold out');
});

test('the selling unit list: built in, changed only by staff with the categories permission, and recorded', async () => {
  const units = (await visitor.get('/api/selling-units').expect(200)).body.units as { code: string; name: string }[];
  for (const code of ['kilogram', 'gram', 'litre', 'millilitre', 'piece', 'bag', 'sack', 'basket', 'bowl', 'olonka', 'bucket', 'crate', 'carton', 'pack', 'bunch',
    'bundle', 'dozen', 'tray', 'bottle', 'can', 'jar', 'sachet', 'tin', 'tub', 'loaf']) assert.ok(units.some((unit) => unit.code === code), code);
  await visitor.get('/api/admin/selling-units').expect(401);
  await alice.post('/api/admin/selling-units').set(header).send({ name: 'Margarine cup', category: 'market' }).expect(401);
  // Staff who may edit products but not the marketplace's lists.
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Catalogue Staff', email: 'catalogue@greenfarm.test', permissions: ['catalog:read', 'catalog:write'], password: 'Catalogue-staff-123', temporaryPassword: 'Catalogue-staff-123' });
  await catalogue.post('/api/auth/admin/login').set(header).send({ email: 'catalogue@greenfarm.test', password: 'Catalogue-staff-123' });
  assert.ok([401, 403].includes((await catalogue.patch('/api/admin/selling-units/bag').set(header).send({ isActive: false })).status));
  const made = (await admin.post('/api/admin/selling-units').set(header).send({ name: 'Margarine cup', category: 'market' }).expect(201)).body.unit;
  assert.equal(made.code, 'margarine-cup');
  await admin.post('/api/admin/selling-units').set(header).send({ name: 'margarine CUP', category: 'market' }).expect(409);
  await admin.post('/api/admin/selling-units').set(header).send({ name: 'Headpan', category: 'spoons' }).expect(400);
  await admin.post('/api/admin/selling-units').set(header).send({ name: 'Headpan', category: 'market', code: 'x' }).expect(400);
  await admin.patch('/api/admin/selling-units/nothing').set(header).send({ isActive: false }).expect(404);
  await admin.patch('/api/admin/selling-units/finger').set(header).send({ isActive: false }).expect(200);
  const active = (await visitor.get('/api/selling-units').expect(200)).body.units as { code: string }[];
  assert.ok(active.some((unit) => unit.code === 'margarine-cup') && !active.some((unit) => unit.code === 'finger'));
  const all = (await admin.get('/api/admin/selling-units').expect(200)).body.units as { code: string; isActive: boolean; builtIn: boolean }[];
  assert.deepEqual(all.filter((unit) => unit.code === 'finger').map((unit) => [unit.isActive, unit.builtIn]), [[false, true]]);
  assert.equal(await PlatformOperation.countDocuments({ action: 'selling-unit-saved' }), 2);
});

test('a product can be created with one option or several; price, unit and stock follow the options', async () => {
  const single = (await alice.post(farmA).set(header).send({ ...fields, name: 'Gari', variants: [bag(2, 18, 6)] }).expect(201)).body.product as Shown;
  assert.deepEqual([single.price, single.unit, single.stock, single.variants.length], [18, '2kg bag', 6, 1]);
  assert.equal(single.variants[0]!._id, single._id, "the first option has the product's own ID");
  rice = (await alice.post(farmA).set(header).send({ ...fields, name: 'Local rice', vendorId: String(new mongoose.Types.ObjectId()), variants: [
    bag(25, 520, 4, { sku: 'RICE-25', originalPrice: 600 }), bag(5, 110, 10, { sku: 'RICE-5' }), { sellingUnit: 'olonka', price: 45, stock: 8 },
  ] }).expect(201)).body.product;
  assert.deepEqual(rice.variants.map((entry) => entry.label), ['25kg bag', '5kg bag', 'Olonka']);
  assert.deepEqual([rice.price, rice.unit, rice.stock], [45, 'Olonka', 22]);
  assert.equal(option(rice, '25kg bag').discount, 13);
  yam = (await admin.post('/api/products').set(header).send({ ...fields, name: 'Yam', category: 'tubers', variants: [
    { sellingUnit: 'tuber', price: 30, stock: 20 }, { sellingUnit: 'basket', packageQuantity: 20, measurementUnit: 'kg', approximate: true, price: 260, stock: 3 },
  ] }).expect(201)).body.product;
  assert.deepEqual(yam.variants.map((entry) => entry.label), ['Tuber', 'Basket (about 20kg)']);
  // What the product form sends for fields left empty.
  const blank = (await alice.post(farmA).set(header).send({ ...fields, name: 'Millet', variants: [
    { label: '', sellingUnit: 'olonka', packageQuantity: null, measurementUnit: null, approximate: false, sku: null, price: 20, originalPrice: null, stock: 3, isActive: true },
  ] }).expect(201)).body.product as Shown;
  assert.deepEqual([blank.variants[0]!.label, blank.variants[0]!.sku ?? null, blank.price, blank.originalPrice], ['Olonka', null, 20, 20]);
  await Product.deleteOne({ _id: blank._id });
  // The fields older forms send still make a product with one option.
  const old = (await alice.post(farmA).set(header).send({ ...fields, name: 'Beans', price: 12, unit: '1kg', stock: 5 }).expect(201)).body.product as Shown;
  assert.deepEqual([old.variants.length, old.variants[0]!._id, old.variants[0]!.label, old.variants[0]!.sellingUnit], [1, old._id, '1kg', 'kilogram']);
});

test('bad options are refused with a reason, and nothing is saved', async () => {
  const count = await Product.countDocuments();
  const refused: [string, object[], RegExp][] = [
    ['no options', [], /at least one selling option/],
    ['unknown unit', [{ sellingUnit: 'spaceship', price: 5, stock: 1 }], /from the list/],
    ['no unit', [{ price: 5, stock: 1 }], /selling unit/],
    ['a unit that was switched off', [{ sellingUnit: 'finger', price: 5, stock: 1 }], /can't be used/],
    ['no price', [{ sellingUnit: 'bag', stock: 1 }], /price/i],
    ['negative price', [{ sellingUnit: 'bag', price: -5, stock: 1 }], /zero or more/],
    ['free', [{ sellingUnit: 'bag', price: 0, stock: 1 }], /above zero/],
    ['negative stock', [{ sellingUnit: 'bag', price: 5, stock: -1 }], /zero or more/],
    ['part of a unit in stock', [{ sellingUnit: 'bag', price: 5, stock: 1.5 }], /whole number/],
    ['zero package size', [bag(0, 5, 1)], /package size/],
    ['negative package size', [bag(-5, 5, 1)], /package size/],
    ['size without a measurement', [{ sellingUnit: 'bag', packageQuantity: 5, price: 5, stock: 1 }], /measured in/],
    ['measurement without a size', [{ sellingUnit: 'bag', measurementUnit: 'kg', price: 5, stock: 1 }], /size of the bag/],
    ['a weight with no amount', [{ sellingUnit: 'kilogram', price: 5, stock: 1 }], /how many kilograms/],
    ['half a piece', [{ sellingUnit: 'piece', packageQuantity: 1.5, price: 5, stock: 1 }], /whole number/],
    ['unknown measurement', [{ sellingUnit: 'bag', packageQuantity: 5, measurementUnit: 'stone', price: 5, stock: 1 }], /Choose kg/],
    ['"was" below the price', [bag(5, 50, 1, { originalPrice: 40 })], /original price/],
    ['the same size twice', [bag(5, 50, 1), bag(5, 60, 1)], /same selling option/],
    ['the same size in other words', [{ sellingUnit: 'kilogram', packageQuantity: 1, price: 5, stock: 1 }, { sellingUnit: 'gram', packageQuantity: 1000, price: 6, stock: 1 }], /same selling option/],
    ['the same label without a size', [{ sellingUnit: 'bowl', price: 5, stock: 1 }, { sellingUnit: 'bowl', price: 6, stock: 1 }], /same selling option/],
    ['one SKU twice', [bag(5, 50, 1, { sku: 'A1' }), bag(10, 60, 1, { sku: 'a1' })], /SKU/],
    ['an unsafe SKU', [bag(5, 50, 1, { sku: '<b>' })], /SKU/],
    ['everything switched off', [bag(5, 50, 1, { isActive: false })], /at least one selling option on/],
    ['an ID on a new product', [bag(5, 50, 1, { _id: String(new mongoose.Types.ObjectId()) })], /not part of this product/],
    ['too many', Array.from({ length: 13 }, (_, index) => bag(index + 1, 50, 1)), /up to 12/],
  ];
  for (const [name, variants, message] of refused) {
    const response = await alice.post(farmA).set(header).send({ ...fields, name: `Bad ${name}`, variants });
    assert.ok(response.status === 400 || response.status === 404, `${name}: ${response.status}`);
    assert.match(response.body.message, message, name);
  }
  assert.equal(await Product.countDocuments(), count);
});

test("editing options: only the one sent changes, others and IDs stay, and another seller can't touch them", async () => {
  const five = option(rice, '5kg bag');
  const url = `${farmA}/${rice._id}`;
  let saved = (await alice.patch(url).set(header).send({ variants: [{ _id: five._id, price: 115 }] }).expect(200)).body.product as Shown;
  assert.deepEqual(saved.variants.map((entry) => entry.price), [520, 115, 45]);
  saved = (await alice.patch(url).set(header).send({ variants: [{ _id: five._id, stock: 12, expectedStock: 10 }] }).expect(200)).body.product;
  assert.deepEqual([option(saved, '5kg bag').stock, option(saved, '5kg bag').price, saved.stock], [12, 115, 24]);
  saved = (await alice.patch(url).set(header).send({ variants: [bag(50, 990, 2)] }).expect(200)).body.product;
  assert.deepEqual(saved.variants.map((entry) => entry._id).slice(0, 3), rice.variants.map((entry) => entry._id), 'adding one leaves the others alone');
  const fifty = option(saved, '50kg bag');
  saved = (await alice.patch(url).set(header).send({ variants: [{ _id: fifty._id, isActive: false }] }).expect(200)).body.product;
  assert.deepEqual([saved.variants.length, saved.stock, option(saved, '50kg bag').isActive], [4, 24, false], 'switched off, kept, and not counted');
  assert.match((await alice.patch(url).set(header).send({ variants: [bag(50, 900, 2)] }).expect(400)).body.message, /switched off/);
  // Fields that can only mean one option are refused on a product with several.
  assert.match((await alice.patch(url).set(header).send({ stock: 99 }).expect(409)).body.message, /several selling options/);
  await alice.patch(url).set(header).send({ price: 1 }).expect(409);
  await alice.patch(url).set(header).send({ variants: [{ _id: yam._id, price: 1 }] }).expect(404);
  await bob.patch(`/api/vendors/farm-b/products/${rice._id}`).set(header).send({ variants: [{ _id: five._id, price: 1 }] }).expect(404);
  await bob.patch(url).set(header).send({ variants: [{ _id: five._id, price: 1 }] }).expect(404);
  await visitor.patch(url).set(header).send({ variants: [{ _id: five._id, price: 1 }] }).expect(401);
  assert.equal((await stored(rice._id)).find((entry) => String(entry._id) === five._id)?.price, 115);
  const log = (await VendorActivity.find({ targetProductId: rice._id }).sort({ _id: 1 }).lean()).map((event) => event.reason);
  assert.deepEqual(log, [undefined, '5kg bag: price 110 to 115', '5kg bag: stock 10 to 12', '50kg bag: added', '50kg bag: switched off']);
  rice = (await alice.get(url).expect(200)).body.product;
});

test('changing the options shoppers read goes back to review; price and stock changes do not', async () => {
  const url = `${farmA}/${rice._id}`;
  const status = async (variants: object[]) => {
    await approve(rice);
    return ((await alice.patch(url).set(header).send({ variants }).expect(200)).body.product as Shown).moderationStatus;
  };
  const id = option(rice, '5kg bag')._id;
  assert.equal(await status([{ _id: id, price: 110, stock: 10 }]), 'approved');
  assert.equal(await status([{ _id: option(rice, '50kg bag')._id, isActive: true }]), 'approved');
  assert.equal(await status([{ _id: option(rice, '50kg bag')._id, isActive: false }]), 'approved');
  assert.equal(await status([{ _id: id, label: 'Five kilo bag' }]), 'pending');
  assert.equal(await status([{ _id: id, label: '' }]), 'pending');
  assert.equal(await status([{ sellingUnit: 'bowl', price: 12, stock: 1 }]), 'pending');
  const bowl = option((await alice.get(url).expect(200)).body.product, 'Bowl')._id;
  await alice.patch(url).set(header).send({ variants: [{ _id: bowl, isActive: false }] }).expect(200);
  await approve(rice);
  await approve(yam);
  rice = (await alice.get(url).expect(200)).body.product;
  assert.equal(option(rice, '5kg bag').price, 110);
});

test('stock typed over a figure that changed since the form opened is refused; leaving stock out keeps it', async () => {
  const beans = (await alice.get(`${farmA}?q=Beans`).expect(200)).body.products[0] as Shown;
  await Product.updateOne({ _id: beans._id }, { $inc: { stock: -3 } });
  const late = await alice.patch(`${farmA}/${beans._id}`).set(header).send({ stock: 9, expectedStock: 5 }).expect(409);
  assert.deepEqual([late.body.code, late.body.stock], ['stock_changed', 2]);
  await alice.patch(`${farmA}/${beans._id}`).set(header).send({ variants: [{ _id: beans._id, stock: 9, expectedStock: 5 }] }).expect(409);
  await alice.patch(`${farmA}/${beans._id}`).set(header).send({ description: 'New wording', price: 13 }).expect(200);
  assert.equal((await stored(beans._id))[0]!.stock, 2);
  const tuber = option(yam, 'Tuber')._id;
  assert.equal((await admin.patch(`/api/products/${yam._id}`).set(header).send({ variants: [{ _id: tuber, stock: 50, expectedStock: 19 }] }).expect(409)).body.stock, 20);
  // A price or stock change alone doesn't ask an older product for its selling unit; a full edit saves the option.
  assert.equal((await Product.findById(beans._id).lean())!.variants, undefined);
  const full = (await alice.patch(`${farmA}/${beans._id}`).set(header).send({ variants: [
    { _id: beans._id, label: '1kg', sellingUnit: 'kilogram', packageQuantity: 1, price: 13 }, bag(10, 120, 4),
  ] }).expect(200)).body.product as Shown;
  assert.deepEqual(full.variants.map((entry) => [entry.label, entry.stock]), [['1kg', 2], ['10kg bag', 4]]);
});

test("shoppers see the options on sale with their own stock, never a SKU or a switched-off option", async () => {
  const { product } = (await visitor.get(`/api/products/${rice.slug}`).expect(200)).body;
  assert.deepEqual(product.variants.map((entry: Option) => [entry.label, entry.price, entry.stock]), [['25kg bag', 520, 4], ['5kg bag', 110, 10], ['Olonka', 45, 8]]);
  assert.ok(!JSON.stringify(product).includes('RICE-'));
  assert.deepEqual([product.optionCount, product.priceVaries, product.price], [3, true, 45]);
  const cards = (await visitor.get('/api/products?view=card').expect(200)).body.products as (Shown & { optionCount: number })[];
  const card = cards.find((entry) => entry._id === rice._id)!;
  assert.deepEqual([card.optionCount, card.unit, card.variants], [3, 'Olonka', undefined]);
  assert.deepEqual((await visitor.get(`/api/products/${yam._id}`).expect(200)).body.product.variants.map((entry: Option) => entry.stock), [20, 3], "GreenFarm's own stock is public, as before");
  for (const query of ['stock=low&lowStockBelow=5', 'stock=restock&lowStockBelow=11', 'stock=low&lowStockBelow=9'])
    assert.ok((await visitor.get(`/api/products?${query}`).expect(200)).body.products.every((entry: Shown) => entry._id !== rice._id || entry.stock === 1), query);
});

test('the cart keeps two options of one product apart and changes only the one named', async () => {
  const [big, small, olonka] = ['25kg bag', '5kg bag', 'Olonka'].map((label) => option(rice, label)._id) as [string, string, string];
  assert.match((await add(ama, rice._id, undefined, 1).expect(400)).body.message, /Choose how you want to buy/);
  await add(ama, rice._id, big, 2).expect(200);
  await add(ama, rice._id, small, 1).expect(200);
  await add(ama, yam._id, option(yam, 'Tuber')._id, 3).expect(200);
  let cart = (await add(ama, rice._id, small, 2).expect(200)).body;
  const lines = () => cart.items.map((item: { variant: Option; quantity: number; product: Shown; lineTotal: number }) => [item.variant.label, item.quantity, item.product.price, item.lineTotal]);
  assert.deepEqual(lines(), [['25kg bag', 2, 520, 1040], ['5kg bag', 3, 110, 330], ['Tuber', 3, 30, 90]]);
  assert.deepEqual(cart.groups.map((group: { productIds: string[]; subtotal: number }) => [group.productIds.length, group.subtotal]), [[1, 1370], [1, 90]]);
  assert.ok(!JSON.stringify(cart).includes('RICE-'));
  cart = (await ama.patch(`/api/cart/${rice._id}/${small}`).set(header).send({ quantity: 1 }).expect(200)).body;
  assert.deepEqual(lines().map((line: unknown[]) => line[1]), [2, 1, 3]);
  // A page from before options existed names only the product: refused while that could mean either size.
  await ama.patch(`/api/cart/${rice._id}`).set(header).send({ quantity: 5 }).expect(409);
  await ama.patch(`/api/cart/${rice._id}/${olonka}`).set(header).send({ quantity: 5 }).expect(404);
  await add(ama, rice._id, String(new mongoose.Types.ObjectId()), 1).expect(409);
  await add(ama, rice._id, option(rice, '50kg bag')._id, 1).expect(409);
  assert.equal((await add(ama, rice._id, big, 20).expect(200)).body.items[0].quantity, 4, "capped at that option's stock");
  cart = (await ama.delete(`/api/cart/${rice._id}/${big}`).set(header).expect(200)).body;
  assert.deepEqual(lines().map((line: unknown[]) => line[0]), ['5kg bag', 'Tuber']);
  assert.deepEqual([await stockOf(rice, '25kg bag'), await stockOf(rice, '5kg bag')], [4, 10], 'a cart takes no stock');
  // An option switched off leaves the cart; it is never swapped for another.
  await alice.patch(`${farmA}/${rice._id}`).set(header).send({ variants: [{ _id: small, isActive: false }] }).expect(200);
  cart = (await ama.get('/api/cart').expect(200)).body;
  assert.deepEqual(lines().map((line: unknown[]) => line[0]), ['Tuber']);
  await alice.patch(`${farmA}/${rice._id}`).set(header).send({ variants: [{ _id: small, isActive: true }] }).expect(200);
  assert.equal((await ama.get('/api/cart').expect(200)).body.items.length, 2);
});

let order: { _id: string; items: Record<string, unknown>[]; subtotal: number };
test("checkout charges and reserves exactly the chosen option of one seller, and keeps the other sellers' lines", async () => {
  const small = option(rice, '5kg bag')._id;
  await add(ama, rice._id, option(rice, 'Olonka')._id, 2).expect(200);
  await ama.patch(`/api/cart/${rice._id}/${small}`).set(header).send({ quantity: 2 }).expect(200);
  const quote = await quoteFor(ama, 'farm-a', amaAddress);
  assert.deepEqual(quote.items.map((item: { unit: string; price: number; quantity: number }) => [item.unit, item.price, item.quantity]), [['5kg bag', 110, 2], ['Olonka', 45, 2]]);
  assert.ok(!JSON.stringify(quote).includes('RICE-5'));
  // The seller changes the price after the customer saw the total: the order stops instead of charging the new one.
  await alice.patch(`${farmA}/${rice._id}`).set(header).send({ variants: [{ _id: small, price: 120 }] }).expect(200);
  assert.equal((await place(ama, 'farm-a', amaAddress, { expectedTotal: quote.total })).body.code, 'total_changed');
  const key = 'checkout-option-0001';
  const total = (await quoteFor(ama, 'farm-a', amaAddress)).total;
  const [first, second] = await Promise.all([place(ama, 'farm-a', amaAddress, { key, expectedTotal: total }), place(ama, 'farm-a', amaAddress, { key, expectedTotal: total })]);
  assert.ok([first, second].every((result) => result.status === 200 || result.status === 201), JSON.stringify([first.body, second.body]));
  assert.equal(first.body.order._id, second.body.order._id, 'a double click places one order');
  order = first.body.order;
  assert.equal(order.subtotal, 2 * 120 + 2 * 45);
  assert.deepEqual(order.items.map((item) => [item.unit, item.variant, item.sellingUnit, item.packageQuantity, item.measurementUnit, item.quantity, item.price, item.sku]),
    [['5kg bag', small, 'bag', 5, 'kg', 2, 120, undefined], ['Olonka', option(rice, 'Olonka')._id, 'olonka', undefined, undefined, 2, 45, undefined]]);
  assert.equal((await Order.findById(order._id).lean())!.items[0]!.sku, 'RICE-5', 'the seller and GreenFarm keep the stock code');
  assert.deepEqual([await stockOf(rice, '25kg bag'), await stockOf(rice, '5kg bag'), await stockOf(rice, 'Olonka')], [4, 8, 6], 'two bags, not ten kilograms');
  assert.equal((await Product.findById(rice._id).lean())!.stock, 18);
  const left = (await ama.get('/api/cart').expect(200)).body.items.map((item: { variant: Option }) => item.variant.label);
  assert.deepEqual(left, ['Tuber'], "GreenFarm's line stays");
  // Later edits never reach the placed order.
  await alice.patch(`${farmA}/${rice._id}`).set(header).send({ variants: [{ _id: small, price: 110, label: 'Family bag' }] }).expect(200);
  const again = (await ama.get(`/api/orders/${order._id}`).expect(200)).body.order;
  assert.deepEqual([again.items[0].unit, again.items[0].price], ['5kg bag', 120]);
  await alice.patch(`${farmA}/${rice._id}`).set(header).send({ variants: [{ _id: small, label: '' }] }).expect(200);
  await approve(rice);
});

test('a cancelled order puts its stock back on the same option once, even one switched off since', async () => {
  const small = option(rice, '5kg bag')._id;
  await alice.patch(`${farmA}/${rice._id}`).set(header).send({ variants: [{ _id: small, isActive: false }] }).expect(200);
  await Promise.all([1, 2, 3].map(() => ama.post(`/api/orders/${order._id}/cancel`).set(header).send({})));
  assert.equal((await Order.findById(order._id).lean())!.status, 'Cancelled');
  const document = (await Order.findById(order._id))!;
  assert.equal(await transaction((session) => restoreStock(document, session)), false, 'a second restore changes nothing');
  assert.deepEqual([await stockOf(rice, '25kg bag'), await stockOf(rice, '5kg bag'), await stockOf(rice, 'Olonka')], [4, 10, 8]);
  assert.equal((await Product.findById(rice._id).lean())!.stock, 12, 'an option that is off is not counted as on sale');
  await alice.patch(`${farmA}/${rice._id}`).set(header).send({ variants: [{ _id: small, isActive: true }] }).expect(200);
  assert.equal((await Product.findById(rice._id).lean())!.stock, 22);
});

test('many customers racing for the last units: none oversold, the other option untouched, cards move to what is left', async () => {
  const eggs = (await alice.post(farmA).set(header).send({ ...fields, name: 'Eggs', variants: [{ sellingUnit: 'tray', packageQuantity: 30, measurementUnit: 'pieces', price: 60, stock: 5 }, { sellingUnit: 'crate', price: 300, stock: 7 }] }).expect(201)).body.product as Shown;
  await approve(eggs);
  const tray = option(eggs, 'Tray of 30 pieces')._id;
  const shoppers = await Promise.all(Array.from({ length: 8 }, (_, index) => customer(`Racer ${index}`)));
  for (const { agent } of shoppers) await add(agent, eggs._id, tray, 1).expect(200);
  const results = await Promise.all(shoppers.map(({ agent, home }) => place(agent, 'farm-a', home)));
  const placed = results.filter((result) => result.status === 201);
  assert.equal(placed.length, 5, JSON.stringify(results.map((result) => [result.status, result.body.message])));
  for (const result of results) assert.ok(result.status === 201 || result.status === 409, String(result.status));
  assert.deepEqual((await stored(eggs._id)).map((entry) => entry.stock), [0, 7]);
  const product = (await Product.findById(eggs._id).lean())!;
  assert.deepEqual([product.stock, product.price, product.unit], [7, 300, 'Crate'], 'the card shows the option that can still be bought');
  assert.equal(await Order.countDocuments({ 'items.product': eggs._id }), 5);
  assert.ok(await Notification.exists({ title: 'Out of stock', message: 'Eggs (Tray of 30 pieces) has sold out.' }));
  // Two customers want more than is left between them.
  const crate = option(eggs, 'Crate')._id;
  const [one, two] = [shoppers.at(-1)!, shoppers.at(-2)!];
  for (const { agent } of [one, two]) { await agent.delete('/api/cart').set(header).expect(200); await add(agent, eggs._id, crate, 5).expect(200); }
  const pair = await Promise.all([place(one.agent, 'farm-a', one.home), place(two.agent, 'farm-a', two.home)]);
  assert.deepEqual(pair.map((result) => result.status).sort(), [201, 409]);
  assert.deepEqual((await stored(eggs._id)).map((entry) => entry.stock), [0, 2]);
  const sold = (await visitor.get(`/api/products/${eggs._id}`).expect(200)).body.product.variants as Option[];
  assert.deepEqual(sold.map((entry) => entry.stock), [0, 2], 'the sold-out option is still listed, as sold out; the other keeps its real stock');
  // Orders nobody confirms are cancelled by the server, and each tray goes back on the tray option.
  const orders = await Order.find({ 'items.product': eggs._id }).select('_id').lean();
  await Order.collection.updateMany({ _id: { $in: orders.map((entry) => entry._id) } }, { $set: { createdAt: new Date(Date.now() - 30 * 3_600_000) } });
  assert.equal(await cancelUnconfirmedOrders(), 6);
  assert.deepEqual((await stored(eggs._id)).map((entry) => entry.stock), [5, 7]);
  assert.deepEqual([(await Product.findById(eggs._id).lean())!.price, (await Product.findById(eggs._id).lean())!.stock], [60, 12]);
});

test('a checkout that fails on one line gives back what the other line took', async () => {
  const [tuber, basket] = [option(yam, 'Tuber')._id, option(yam, 'Basket (about 20kg)')._id];
  await kofi.delete('/api/cart').set(header).expect(200);
  await add(kofi, yam._id, tuber, 5).expect(200);
  await add(kofi, yam._id, basket, 3).expect(200);
  const { total } = await quoteFor(kofi, 'greenfarm', kofiAddress);
  await admin.patch(`/api/products/${yam._id}`).set(header).send({ variants: [{ _id: basket, stock: 2, expectedStock: 3 }] }).expect(200);
  const response = await place(kofi, 'greenfarm', kofiAddress, { expectedTotal: total });
  assert.equal(response.status, 409);
  assert.deepEqual(response.body.problems, [{ productId: yam._id, variantId: basket, name: 'Yam (Basket (about 20kg))', reason: 'insufficient_stock', available: 2 }]);
  assert.deepEqual((await stored(yam._id)).map((entry) => entry.stock), [20, 2]);
  assert.equal((await kofi.get('/api/cart').expect(200)).body.items.length, 2, 'the basket is kept');
  await admin.patch(`/api/products/${yam._id}`).set(header).send({ variants: [{ _id: basket, stock: 3 }] }).expect(200);
});

test('inventory lists, figures and reports work per option', async () => {
  const list = async (stock: string) => ((await alice.get(`${farmA}?stock=${stock}&lowStockBelow=5&limit=50`).expect(200)).body.products as { name: string }[]).map((entry) => entry.name).sort();
  assert.deepEqual(await list('low'), ['Beans', 'Local rice'], 'four 25kg bags are low although the product has plenty');
  const eggs = (await alice.get(`${farmA}?q=Eggs`).expect(200)).body.products[0] as Shown;
  await alice.patch(`${farmA}/${eggs._id}`).set(header).send({ variants: [{ _id: option(eggs, 'Crate')._id, stock: 0 }] }).expect(200);
  assert.deepEqual(await list('out'), ['Eggs']);
  const searched = (await alice.get(`${farmA}?stock=low&lowStockBelow=5&q=rice`).expect(200)).body.products as Shown[];
  assert.deepEqual(searched.map((entry) => entry.variants.length), [5], 'a search and a stock filter work together, and every option is listed');
  const { stats } = (await alice.get(`${farmA}/stats?lowStockBelow=5`).expect(200)).body;
  assert.deepEqual([stats.lowStock, stats.outOfStock], [2, 1]);
  const value = (await Product.find({ name: { $in: ['Gari', 'Local rice', 'Beans', 'Eggs'] } }).lean())
    .flatMap((product) => optionsOf(product)).filter((entry) => entry.isActive !== false).reduce((sum, entry) => sum + entry.price * entry.stock, 0);
  assert.equal(stats.inventoryValue, value);
  const overview = (await alice.get('/api/vendors/farm-a/overview').expect(200)).body.products;
  assert.equal(overview.outOfStock, 1);
  // Revenue per option.
  await add(kofi, rice._id, option(rice, '25kg bag')._id, 1).expect(200);
  await add(kofi, rice._id, option(rice, 'Olonka')._id, 1).expect(200);
  assert.equal((await place(kofi, 'farm-a', kofiAddress)).status, 201);
  const rows = ((await admin.get('/api/admin/orders/products').expect(200)).body.products as { product: string; unit: string; units: number; stock: number }[]).filter((row) => row.product === rice._id);
  assert.deepEqual(rows.map((row) => [row.unit, row.units, row.stock]), [['25kg bag', 1, 3], ['Olonka', 1, 7]]);
});

test('carts and orders from before options existed mean the product\'s first option', async () => {
  const oil = await Product.create({ ...fields, name: 'Palm oil', price: 30, unit: '1L', stock: 6, vendorId: GREENFARM_VENDOR_ID });
  const id = String(oil._id);
  const shopper = await customer('Old Tab');
  const user = (await shopper.agent.get('/api/auth/me').expect(200)).body.user._id;
  await Cart.collection.updateOne({ user: new mongoose.Types.ObjectId(user as string) }, { $set: { items: [{ product: oil._id, quantity: 2 }], __v: 0 } }, { upsert: true });
  // The product gets more options while the old cart line waits.
  await admin.patch(`/api/products/${id}`).set(header).send({ variants: [{ _id: id, sellingUnit: 'litre', packageQuantity: 1 }, { sellingUnit: 'gallon', price: 110, stock: 4 }] }).expect(200);
  let cart = (await shopper.agent.get('/api/cart').expect(200)).body;
  assert.deepEqual(cart.items.map((item: { variant: Option; quantity: number }) => [item.variant.label, item.quantity]), [['1L', 2]]);
  cart = (await shopper.agent.patch(`/api/cart/${id}`).set(header).send({ quantity: 3 }).expect(200)).body;
  assert.equal(cart.items[0].quantity, 3);
  const placed = await place(shopper.agent, 'greenfarm', shopper.home);
  assert.equal(placed.status, 201, JSON.stringify(placed.body));
  assert.equal((await shopper.agent.get('/api/cart').expect(200)).body.items.length, 0, 'the old line is removed once bought');
  assert.deepEqual((await stored(id)).map((entry) => entry.stock), [3, 4]);
  // An order written before options existed has no option on its items.
  await Order.collection.updateOne({ _id: new mongoose.Types.ObjectId(placed.body.order._id as string) }, { $unset: { 'items.$[].variant': '' } });
  await shopper.agent.post(`/api/orders/${placed.body.order._id}/cancel`).set(header).send({}).expect(200);
  assert.deepEqual((await stored(id)).map((entry) => entry.stock), [6, 4]);
  // The older place-order endpoint, with and without an option.
  const items = [{ productId: id, quantity: 1 }, { productId: id, variantId: String((await stored(id))[1]!._id), quantity: 2 }];
  const { quote } = (await visitor.post('/api/orders/quote').set(header).send({ items }).expect(200)).body;
  assert.equal(quote.subtotal, 250);
  await shopper.agent.post('/api/orders').set(header).send({ addressId: shopper.home, paymentMethod: 'cash', items }).expect(201);
  assert.deepEqual((await stored(id)).map((entry) => entry.stock), [5, 2]);
});

test('administrators switch the delivery fee off and on and change it; orders follow at once and keep what they paid', async () => {
  const save = (body: object) => saveSettingsPage(admin, 'delivery/settings', body);
  const start = { feeEnabled: true, deliveryFee: 23, freeDeliveryEnabled: true, freeDeliveryOver: 250 };
  const settings = async () => (await admin.get('/api/admin/delivery/rates').expect(200)).body.settings;
  // extraPickupFee: the charge for each extra seller in one delivery (one checkout, since 2026-12-22); 0 until set.
  assert.deepEqual(await settings(), { ...start, extraPickupFee: 0, version: null, updatedBy: null, updatedAt: null, history: [] });
  await alice.put('/api/admin/delivery/settings').set(header).send(start).expect(401);
  for (const bad of [{ ...start, deliveryFee: -1 }, { ...start, deliveryFee: 5.555 }, { ...start, deliveryFee: 5000 }, { ...start, freeDeliveryOver: '250' }, { ...start, feeEnabled: 'yes' }, { ...start, taxRate: 0 }, { feeEnabled: false }])
    await save(bad).expect(400);
  const tuber = option(yam, 'Tuber')._id;
  await kofi.delete('/api/cart').set(header).expect(200);
  await add(kofi, yam._id, tuber, 1).expect(200);
  const fee = async () => [(await kofi.get('/api/cart').expect(200)).body.totals.deliveryFee, (await quoteFor(kofi, 'greenfarm', kofiAddress)).deliveryFee];
  assert.deepEqual(await fee(), [23, 23]);
  const seen = (await quoteFor(kofi, 'greenfarm', kofiAddress)).total;
  await save({ ...start, deliveryFee: 35.5 }).expect(200);
  assert.deepEqual(await fee(), [35.5, 35.5]);
  assert.equal((await place(kofi, 'greenfarm', kofiAddress, { expectedTotal: seen })).body.code, 'total_changed', 'a fee changed mid-checkout is shown before it is charged');
  const paid = (await place(kofi, 'greenfarm', kofiAddress)).body.order;
  assert.equal(paid.deliveryFee, 35.5);
  await add(kofi, yam._id, tuber, 10).expect(200);
  assert.deepEqual(await fee(), [0, 0], 'over the free-delivery level');
  await save({ ...start, freeDeliveryEnabled: false }).expect(200);
  assert.deepEqual(await fee(), [23, 23], 'free delivery switched off');
  await kofi.patch(`/api/cart/${yam._id}/${tuber}`).set(header).send({ quantity: 1 }).expect(200);
  // A route's own rate is also free while the fee is off.
  await admin.put('/api/admin/delivery/rates').set(header).send({ fromRegion: 'Greater Accra', toRegion: 'Greater Accra', fee: 60, active: true }).expect(200);
  assert.equal((await fee())[1], 60);
  await save({ ...start, feeEnabled: false }).expect(200);
  assert.deepEqual(await fee(), [0, 0]);
  const { pricing } = (await visitor.get('/api/orders/pricing').expect(200)).body;
  assert.deepEqual([pricing.feeEnabled, pricing.deliveryFee], [false, 0]);
  assert.equal((await kofi.get(`/api/orders/${paid._id}`).expect(200)).body.order.deliveryFee, 35.5, 'a placed order keeps its fee');
  const after = await settings();
  assert.deepEqual([after.feeEnabled, after.deliveryFee, after.history.length, after.updatedBy], [false, 23, 3, credentials.email], 'the amount is remembered for when the fee is switched back on');
  assert.equal((await save({ ...start, feeEnabled: false }).expect(200)).body.message, 'Nothing changed');
  await save(start).expect(200);
  assert.equal((await fee())[1], 60);
  assert.equal(await PlatformOperation.countDocuments({ action: 'delivery-settings-saved' }), 4);
  assert.equal(await DeliverySettings.countDocuments(), 1);
});

test('the migration gives older products their own option, changes nothing else, flags unclear units and can be undone', async () => {
  const vendorId = GREENFARM_VENDOR_ID;
  const [flour, cup] = await Product.create([
    { ...fields, vendorId, name: 'Wheat Flour 5kg', unit: '5kg', price: 90, originalPrice: 100, stock: 7 },
    { ...fields, vendorId, name: 'Rice by the cup', unit: 'Cup', price: 6, stock: 40 },
  ]);
  const snapshot = async () => (await Product.find().sort({ _id: 1 }).select('-variants').lean()).map((product) => JSON.stringify(product));
  const before = await snapshot();
  const plan = await planOptions();
  assert.deepEqual(plan.review.map((item) => item.name), ['Rice by the cup']);
  assert.ok(plan.options.some((item) => item.id === String(flour!._id) && item.sellingUnit === 'kilogram' && item.packageQuantity === 5));
  assert.deepEqual(await snapshot(), before);
  assert.equal(await Product.countDocuments({ _id: flour!._id, variants: { $exists: true } }), 0, 'planning writes nothing');
  // Something sold between the plan and the change: the whole run stops.
  await Product.updateOne({ _id: flour!._id }, { $inc: { stock: -1 } });
  await assert.rejects(applyOptionPlan(plan), /changed since the plan/);
  await Product.updateOne({ _id: flour!._id }, { $inc: { stock: 1 } });
  const ready = await snapshot();
  const record = await applyOptionPlan(await planOptions());
  assert.deepEqual(record.before, record.after);
  assert.deepEqual(await snapshot(), ready, 'names, prices, stock, review state and dates are untouched');
  const [saved] = (await Product.findById(flour!._id).lean())!.variants!;
  assert.deepEqual([String(saved!._id), saved!.label, saved!.sellingUnit, saved!.packageQuantity, saved!.price, saved!.discount, saved!.stock], [String(flour!._id), '5kg', 'kilogram', 5, 90, 10, 7]);
  assert.equal((await Product.findById(cup!._id).lean())!.variants, undefined);
  assert.deepEqual((await planOptions()).options, [], 'running it again finds nothing to do');
  // Sales after the migration survive undoing it.
  await kofi.delete('/api/cart').set(header).expect(200);
  await add(kofi, String(flour!._id), undefined, 2).expect(200);
  assert.equal((await place(kofi, 'greenfarm', kofiAddress)).status, 201);
  const undone = await restoreOptions(record);
  assert.deepEqual([undone.restored, undone.kept], [record.options.length, []]);
  const back = (await Product.findById(flour!._id).lean())!;
  assert.deepEqual([back.variants, back.stock, back.price], [undefined, 5, 90]);
  await assert.rejects(restoreOptions({ ...record, database: 'another' }), /another/);
});
