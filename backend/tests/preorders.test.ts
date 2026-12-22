/**
 * Pre-orders from the product form to the customer's door, through HTTP against a temporary in-memory replica set (real
 * MongoDB transactions; never the real database).
 *
 * Covers: the rules about dates and wording; offering one size on pre-order while another is in stock; every refused
 * form; what shoppers, search engines and filters see; baskets split into "now" and "pre-order"; placing a pre-order
 * (dates and terms compared, price and fee fixed, no stock touched, per-customer and total limits, double clicks, the
 * last place raced by many customers); the 24-hour automatic cancel leaving pre-orders alone; arrivals served oldest
 * first and in full, recorded once, with the surplus put on sale; several goods in one order; cancelling before and
 * after goods come; a new date told to everyone; late dates reported once; protected products; seller isolation and
 * permissions; GreenFarm stopping a seller; sales figures; the normal delivery route with the code; and the emails.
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
import Notification from '../models/Notification.js';
import Order, { canTransition } from '../models/Order.js';
import PlatformOperation from '../models/PlatformOperation.js';
import Product from '../models/Product.js';
import StockArrival from '../models/StockArrival.js';
import VendorActivity from '../models/VendorActivity.js';
import VendorMembership from '../models/VendorMembership.js';
import { optionsOf } from '../models/productOptions.js';
import { expectedText, preorderState, type Preorder } from '../models/preorderOptions.js';
import { cancelUnconfirmedOrders } from '../services/orders.js';
import { catchUp, sweepPreorders } from '../services/preorderFulfilment.js';
import type { OutgoingEmail } from '../services/smtp.js';
import { browser } from './agent.js';
import { becomePartner, header } from './partners.js';

const outbox: OutgoingEmail[] = [];
const credentials = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({
  jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: credentials, verifySignUps: false, marketplaceCheckout: true,
  origins: ['https://shop.greenfarm.test'],
  email: { from: 'GreenFarm <orders@greenfarm.test>', transport: { name: 'memory', send: async (message: OutgoingEmail) => { outbox.push(message); } } },
});
type Agent = ReturnType<typeof browser>;
const [admin, alice, bob, visitor] = Array.from({ length: 4 }, () => browser(app)) as [Agent, Agent, Agent, Agent];
const password = 'Test-password-123';
const address = { label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' };
const fields = { description: 'Long grain', category: 'grains', image: 'https://example.com/rice.webp' };
const farmA = '/api/vendors/farm-a';
let database: MongoMemoryReplSet;
let farmAId: string;

/** "2027-01-12", this many days from now. */
const dayFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const offer = (extra: object = {}) => ({ expectedFrom: dayFromNow(20), closesAt: dayFromNow(10), limit: 10, perCustomer: 5, ...extra });
const bag = (size: number, price: number, extra: object = {}) => ({ sellingUnit: 'bag', packageQuantity: size, measurementUnit: 'kg', price, stock: 0, ...extra });
const onPreorder = (size: number, price: number, terms: object = {}, extra: object = {}) => bag(size, price, { availability: 'pre-order', preorder: offer(terms), ...extra });

interface Listing { _id: string; slug: string; variants: { _id: string; label: string }[] }
const optionId = (product: Listing, label: string) => product.variants.find((entry) => entry.label === label)!._id;
/** A live listing of Farm A (or of GreenFarm with `own`). */
async function listing(name: string, variants: object[], own = false): Promise<Listing> {
  const answer = own ? await admin.post('/api/products').set(header).send({ ...fields, name, variants }) : await alice.post(`${farmA}/products`).set(header).send({ ...fields, name, variants });
  assert.equal(answer.status, 201, JSON.stringify(answer.body));
  await Product.updateOne({ _id: answer.body.product._id }, { $set: { publicationStatus: 'published', moderationStatus: 'approved' } });
  return answer.body.product;
}
const stored = async (product: Listing, label: string) => optionsOf((await Product.findById(product._id).lean())!).find((option) => option.label === label)!;
const counts = async (product: Listing, label: string) => {
  const { stock, availability, preorder } = await stored(product, label);
  return { stock, availability: availability ?? 'in-stock', reserved: preorder?.reserved, allocated: preorder?.allocated, held: preorder?.held };
};
let people = 0;
async function customer(name = 'Kojo Asante') {
  const agent = browser(app);
  const email = `customer${++people}@example.com`;
  const id = (await agent.post('/api/auth/register').set(header).send({ fullName: name, email, password }).expect(201)).body.user._id as string;
  const home = (await agent.post('/api/addresses').set(header).send({ ...address, fullName: name }).expect(201)).body.addresses[0]._id as string;
  return { agent, home, id, email };
}
type Customer = Awaited<ReturnType<typeof customer>>;
const add = (who: Customer, product: Listing, label: string, quantity = 1) =>
  who.agent.post('/api/cart').set(header).send({ productId: product._id, variantId: optionId(product, label), quantity });
const quoteFor = async (who: Customer, slug = 'farm-a') => (await who.agent.get(`/api/checkout/${slug}/quote?mode=preorder&addressId=${who.home}`).expect(200)).body.quote;
const newKey = () => `key-${randomBytes(10).toString('hex')}`;
/** Sends a pre-order checkout with what the quote says, unless `body` says otherwise. */
async function send(who: Customer, { slug = 'farm-a', key = newKey(), quote, body = {} }: { slug?: string; key?: string; quote?: { total: number; preorder?: { terms: string } }; body?: object } = {}) {
  const shown = quote ?? await quoteFor(who, slug);
  return who.agent.post(`/api/checkout/${slug}/orders`).set(header).set('Idempotency-Key', key)
    .send({ addressId: who.home, deliveryInstructions: '', mode: 'preorder', acceptedTerms: true, expectedTotal: shown.total, expectedTerms: shown.preorder?.terms ?? 'none', ...body });
}
/** Pre-orders `quantity` and returns the order. */
async function preorder(who: Customer, product: Listing, label: string, quantity = 1, slug = 'farm-a') {
  await add(who, product, label, quantity).expect(200);
  const answer = await send(who, { slug });
  assert.equal(answer.status, 201, JSON.stringify(answer.body));
  return answer.body.order as { _id: string; number: string; total: number; subtotal: number; deliveryFee: number };
}
const arrive = (agent: Agent, product: Listing, label: string, quantity: unknown, key = newKey(), base = farmA) =>
  agent.post(`${base}/preorders/${product._id}/${optionId(product, label)}/arrivals`).set(header).set('Idempotency-Key', key).send({ quantity });
const statusOf = async (order: { _id: string }) => (await Order.findById(order._id).lean())!.status;
async function eventually(check: () => Promise<boolean> | boolean, what: string) {
  const until = Date.now() + 5000;
  while (!await check()) { assert.ok(Date.now() < until, `still waiting: ${what}`); await new Promise((resolve) => setTimeout(resolve, 25)); }
}
const edit = (product: Listing, variants: object[], agent = alice, base = farmA) => agent.patch(`${base}/products/${product._id}`).set(header).send({ variants });

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_preorders'));
  await Category.create([{ name: 'Grains', slug: 'grains' }]);
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  for (const [agent, slug] of [[alice, 'farm-a'], [bob, 'farm-b']] as const) {
    const id = (await agent.post('/api/auth/register').set(header).send({ fullName: `${slug} Seller`, email: `${slug}@example.test`, password }).expect(201)).body.user._id;
    const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: slug, slug }).expect(201)).body.vendor;
    if (slug === 'farm-a') farmAId = vendor._id;
    await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
    await VendorMembership.create({ vendorId: vendor._id, userId: id, role: 'owner', status: 'active' });
  }
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('rules: dates are estimates in words, openness follows the clock, and only arrived goods confirm a pre-order', () => {
  const on = (text: string) => new Date(`${text}T00:00:00Z`);
  assert.equal(expectedText(on('2027-01-12')), 'around 12 January 2027');
  assert.equal(expectedText(on('2027-01-12'), on('2027-01-20')), 'between 12 January and 20 January 2027');
  assert.equal(expectedText(on('2026-12-28'), on('2027-01-04')), 'between 28 December 2026 and 4 January 2027');
  const base = { limit: 5, reserved: 0, allocated: 0, held: 0, opensAt: on('2027-01-02'), closesAt: new Date('2027-01-10T23:59:59.999Z') } as Preorder;
  assert.equal(preorderState(base, on('2027-01-01')), 'upcoming');
  assert.equal(preorderState(base, new Date('2027-01-10T22:00:00Z')), 'open', 'the closing day counts until it is over');
  assert.equal(preorderState(base, on('2027-01-11')), 'closed');
  assert.equal(preorderState({ ...base, reserved: 5 }, on('2027-01-05')), 'full');
  assert.equal(preorderState({ ...base, paused: true }, on('2027-01-05')), 'paused');
  for (const actor of ['customer', 'seller', 'admin', 'rider'] as const) assert.equal(canTransition('Pre-ordered', 'Confirmed', actor), false, actor);
  assert.ok(canTransition('Pre-ordered', 'Confirmed', 'system') && canTransition('Pre-ordered', 'Cancelled', 'customer'));
  for (const status of ['Packed', 'Assigned', 'Delivered'] as const) assert.equal(canTransition('Pre-ordered', status, 'admin'), false);
});

test('one size in stock, another on pre-order: the form is checked, and shoppers see an estimate but no private numbers', async () => {
  for (const [terms, message] of [
    [{ expectedFrom: undefined }, /expected/], [{ expectedFrom: dayFromNow(0) }, /in the future/], [{ expectedFrom: dayFromNow(200) }, /at most 180 days/], [{ expectedFrom: '2027-02-31' }, /isn't a date/],
    [{ closesAt: undefined }, /close/], [{ closesAt: dayFromNow(25) }, /can't close after/], [{ closesAt: dayFromNow(-2) }, /in the past/], [{ opensAt: dayFromNow(12) }, /open before they close/],
    [{ expectedTo: dayFromNow(15) }, /after its start/], [{ limit: 0 }, /whole number/], [{ limit: undefined }, /how many/i], [{ perCustomer: 21 }, /1 to 20/], [{ perCustomer: undefined }, /one customer/],
    [{ limit: 2, perCustomer: 3 }, /more than the total/], [{ price: 0 }, /above zero/], [{ note: 'x'.repeat(301) }, /300/],
  ] as const) {
    const refused = await alice.post(`${farmA}/products`).set(header).send({ ...fields, name: 'Refused', variants: [onPreorder(50, 900, terms)] });
    assert.equal(refused.status, 400, JSON.stringify(terms));
    assert.match(refused.body.message, message);
  }
  await alice.post(`${farmA}/products`).set(header).send({ ...fields, name: 'Refused', variants: [onPreorder(50, 900, {}, { stock: 4 })] }).expect(409);
  await alice.post(`${farmA}/products`).set(header).send({ ...fields, name: 'Refused', variants: [bag(50, 900, { availability: 'soon' })] }).expect(400);

  const rice = await listing('Jasmine rice', [bag(5, 120, { stock: 8 }), onPreorder(50, 900, { price: 850, note: 'From the new harvest', limit: 400, expectedTo: dayFromNow(27) })]);
  const shown = (await visitor.get(`/api/products/${rice.slug}`).expect(200)).body.product;
  const [small, large] = shown.variants;
  assert.deepEqual([shown.price, shown.stock, shown.unitStock, shown.priceVaries, shown.preorder], [120, 8, 8, true, undefined], 'the card shows what can be bought now, never the pre-order places');
  assert.equal(small.preorder, undefined);
  assert.deepEqual([large.availability, large.stock, large.price, large.discount, large.preorder.state, large.preorder.note, large.preorder.perCustomer], ['pre-order', 0, 850, 0, 'open', 'From the new harvest', 5]);
  assert.equal(large.preorder.expectedFrom.slice(0, 10), dayFromNow(20));
  for (const hidden of ['reserved', 'allocated', 'held', 'limit', 'round', 'placesLeft', 'revision']) assert.ok(!(hidden in large.preorder), hidden);

  // Only a pre-order: the card, the filters and the page for search engines all say so.
  const millet = await listing('Millet', [onPreorder(10, 200)]);
  const card = async (query: string) => (await visitor.get(`/api/products?view=card&q=Millet${query}`).expect(200)).body.products;
  const [only] = await card('');
  assert.deepEqual([only.stock, only.preorder.state, only.preorder.placesLeft], [0, 'open', 10], 'few places left are shown');
  assert.equal((await card('&inStock=true')).length, 0);
  assert.equal((await card('&availability=preorder')).length, 1);
  await visitor.get('/api/products?availability=later').expect(400);
  // Neither low nor out of stock: there is nothing to restock.
  const low = (await alice.get(`${farmA}/products?stock=restock`).expect(200)).body.products as { name: string }[];
  assert.ok(!low.some((product) => product.name === 'Millet') && low.some((product) => product.name === 'Jasmine rice'));
  assert.ok(!((await alice.get(`${farmA}/products?stock=out`).expect(200)).body.products as { name: string }[]).some((product) => product.name === 'Millet'));

  // Not open yet, stopped by the seller, unavailable: shown, but not sold.
  const who = await customer();
  await edit(millet, [{ _id: millet.variants[0]!._id, preorder: { opensAt: dayFromNow(2) } }]).expect(200);
  assert.equal((await card(''))[0].preorder.state, 'upcoming');
  assert.match((await add(who, millet, '10kg bag').expect(409)).body.message, /haven't opened/);
  await edit(millet, [{ _id: millet.variants[0]!._id, preorder: { opensAt: null, paused: true } }]).expect(200);
  assert.equal((await card(''))[0].preorder.state, 'closed');
  await add(who, millet, '10kg bag').expect(409);
  await edit(rice, [{ _id: optionId(rice, '5kg bag'), availability: 'unavailable' }]).expect(200);
  const now = (await visitor.get(`/api/products/${rice.slug}`).expect(200)).body.product;
  assert.deepEqual([now.stock, now.variants[0].stock, now.price, now.preorder.state], [0, 0, 850, 'open'], 'the card moves to the pre-order');
  await add(who, rice, '5kg bag').expect(409);
  assert.equal((await counts(rice, '5kg bag')).stock, 8, 'its stock is kept for when it is back');
});

test('a pre-order: split basket, dates accepted, price and fee fixed, places taken and no stock touched', async () => {
  outbox.length = 0;
  const beans = await listing('Cowpeas', [bag(5, 60, { stock: 9 }), onPreorder(25, 300, { limit: 10, perCustomer: 5 })]);
  const who = await customer('Ama Owusu');
  await add(who, beans, '5kg bag', 2).expect(200);
  const cart = (await add(who, beans, '25kg bag', 9).expect(200)).body;
  assert.deepEqual(cart.items.map((item: { mode: string; quantity: number; maxQuantity: number }) => [item.mode, item.quantity, item.maxQuantity]), [['now', 2, 9], ['preorder', 5, 5]], 'capped at the customer limit');
  assert.deepEqual(cart.groups.map((group: { mode: string; subtotal: number }) => [group.mode, group.subtotal]), [['now', 120], ['preorder', 1500]]);
  assert.deepEqual(cart.items.map((item: { product: { preorder?: { expectedFrom: string } } }) => item.product.preorder?.expectedFrom.slice(0, 10)), [undefined, dayFromNow(20)], 'each line has its own option\'s date');
  assert.equal((await counts(beans, '25kg bag')).reserved, 0, 'a basket reserves nothing');

  const quote = await quoteFor(who);
  assert.deepEqual([quote.items.length, quote.subtotal, quote.problems.length, quote.preorder.expectedFrom.slice(0, 10)], [1, 1500, 0, dayFromNow(20)]);
  assert.ok(!('round' in quote.items[0].preorder));
  assert.equal((await who.agent.get(`/api/checkout/farm-a/quote?addressId=${who.home}`).expect(200)).body.quote.subtotal, 120, 'without a mode: goods in stock');
  await who.agent.get('/api/checkout/farm-a/quote?mode=later').expect(400);

  assert.equal((await send(who, { quote, body: { acceptedTerms: false } })).status, 400);
  assert.equal((await send(who, { quote, body: { expectedTerms: 'made-up' } })).body.code, 'terms_changed');
  assert.equal((await send(who, { quote, body: { expectedTotal: 1 } })).body.code, 'total_changed');
  // The seller changes the date while the customer reads the page: nothing is placed unseen.
  await edit(beans, [{ _id: optionId(beans, '25kg bag'), preorder: { expectedFrom: dayFromNow(22) } }]).expect(200);
  const changed = await send(who, { quote });
  assert.deepEqual([changed.status, changed.body.code, changed.body.quote.preorder.expectedFrom.slice(0, 10)], [409, 'terms_changed', dayFromNow(22)]);
  assert.equal(await Order.countDocuments({ user: who.id }), 0);

  const key = newKey();
  const fresh = await quoteFor(who);
  const [one, two] = await Promise.all([send(who, { key, quote: fresh }), send(who, { key, quote: fresh })]);
  assert.ok(one.ok && two.ok, JSON.stringify([one.body, two.body]));
  assert.equal(one.body.order._id, two.body.order._id, 'a double click places one pre-order');
  assert.equal(await Order.countDocuments({ user: who.id }), 1);
  assert.equal((await send(who, { key, quote: fresh })).status, 200, 'and so does sending it again later');
  const order = one.body.order;
  assert.deepEqual([order.status, order.isPaid, order.deliveryOtp, order.preorder.lines.length], ['Pre-ordered', false, undefined, 1]);
  assert.match(order.statusHistory[0].note, /Expected around/);
  assert.deepEqual(await counts(beans, '25kg bag'), { stock: 0, availability: 'pre-order', reserved: 5, allocated: 0, held: 0 });
  assert.equal((await counts(beans, '5kg bag')).stock, 9);
  const left = (await who.agent.get('/api/cart').expect(200)).body.items;
  assert.deepEqual(left.map((item: { mode: string }) => item.mode), ['now'], 'only what was pre-ordered left the basket');

  // Prices and the fee stay as agreed.
  await edit(beans, [{ _id: optionId(beans, '25kg bag'), price: 999 }]).expect(200);
  const later = (await who.agent.get(`/api/orders/${order._id}`).expect(200)).body.order;
  assert.deepEqual([later.total, later.deliveryFee, later.items[0].price], [order.total, order.deliveryFee, 300]);

  // The limit for one customer counts earlier pre-orders; the product still shows what they could take.
  await add(who, beans, '25kg bag', 1).expect(200);
  const again = await quoteFor(who);
  assert.deepEqual([again.problems[0].reason, again.problems[0].available], ['customer_limit', 0]);
  assert.match((await send(who, { quote: again })).body.message, /already pre-ordered/);

  await eventually(() => outbox.length >= 1, 'the receipt');
  assert.match(outbox[0]!.subject, /pre-order/);
  assert.match(outbox[0]!.text, /expected around/);
  assert.match(outbox[0]!.text, /nothing to pay now/);
  assert.doesNotMatch(outbox[0]!.text, /within 24 hours/);
  assert.ok(await Notification.exists({ audience: 'vendor', title: 'New pre-order', message: new RegExp(order.number) }));
});

test('many customers race for the last places: nobody is promised more than the limit', async () => {
  const maize = await listing('White maize', [onPreorder(50, 400, { limit: 3, perCustomer: 1 })]);
  const racers = await Promise.all(Array.from({ length: 8 }, () => customer()));
  for (const racer of racers) await add(racer, maize, '50kg bag').expect(200);
  const quotes = await Promise.all(racers.map((racer) => quoteFor(racer)));
  const answers = await Promise.all(racers.map((racer, index) => send(racer, { quote: quotes[index]! })));
  assert.deepEqual(answers.map((answer) => answer.status).sort(), [201, 201, 201, 409, 409, 409, 409, 409], JSON.stringify(answers.map((answer) => answer.body.message)));
  assert.equal((await counts(maize, '50kg bag')).reserved, 3);
  assert.equal((await visitor.get(`/api/products/${maize.slug}`).expect(200)).body.product.preorder.state, 'full');
});

test('at most five pre-orders wait per customer, and they neither block shopping nor get cancelled after a day', async () => {
  const who = await customer();
  const goods = await Promise.all(Array.from({ length: 6 }, (_, index) => listing(`Sorghum ${index}`, [onPreorder(10, 50)])));
  for (const product of goods.slice(0, 5)) await preorder(who, product, '10kg bag');
  await add(who, goods[5]!, '10kg bag').expect(200);
  const sixth = await send(who);
  assert.deepEqual([sixth.status, sixth.body.code], [409, 'preorder_limit']);
  const salt = await listing('Salt', [bag(1, 5, { stock: 5 })]);
  await add(who, salt, '1kg bag').expect(200);
  const quote = (await who.agent.get(`/api/checkout/farm-a/quote?addressId=${who.home}`).expect(200)).body.quote;
  await who.agent.post('/api/checkout/farm-a/orders').set(header).set('Idempotency-Key', newKey()).send({ addressId: who.home, deliveryInstructions: '', expectedTotal: quote.total }).expect(201);
  // Two days later only the ordinary order is cancelled for want of an answer.
  const cancelled = await cancelUnconfirmedOrders(new Date(Date.now() + 2 * 86_400_000));
  assert.ok(cancelled >= 1);
  const mine = (await who.agent.get('/api/orders').expect(200)).body;
  assert.deepEqual([mine.summary.byStatus['Pre-ordered'], mine.summary.byStatus.Cancelled, mine.summary.spent], [5, 1, 0]);
  assert.equal((await who.agent.get('/api/orders?status=preorders').expect(200)).body.orders.length, 5);
  assert.equal((await counts(salt, '1kg bag')).stock, 5);
});

test('arrivals: oldest first, each order in full or not at all, recorded once, and the surplus goes on sale', async () => {
  outbox.length = 0;
  const groundnuts = await listing('Groundnuts', [onPreorder(20, 100, { limit: 20, perCustomer: 10 })]);
  const label = '20kg bag';
  const [first, second, third] = [await customer('Efua Mensah'), await customer(), await customer()];
  const one = await preorder(first, groundnuts, label, 4), two = await preorder(second, groundnuts, label, 6), three = await preorder(third, groundnuts, label, 1);

  for (const bad of [0, -1, 1.5, '5', null, 1_000_001]) assert.equal((await arrive(alice, groundnuts, label, bad)).status, 400, String(bad));
  const key = newKey();
  const [sent, repeated] = await Promise.all([arrive(alice, groundnuts, label, 5, key), arrive(alice, groundnuts, label, 5, key)]);
  assert.deepEqual([sent.status, repeated.status], [200, 200], JSON.stringify([sent.body, repeated.body]));
  await arrive(alice, groundnuts, label, 5, key).expect(200);
  await arrive(alice, groundnuts, label, 6, key).expect(422);
  assert.equal(await StockArrival.countDocuments({ productId: groundnuts._id }), 1);
  // Four for the first; one is left, but the second waits for six and the third can't jump ahead.
  assert.deepEqual([await statusOf(one), await statusOf(two), await statusOf(three)], ['Confirmed', 'Pre-ordered', 'Pre-ordered']);
  assert.deepEqual(await counts(groundnuts, label), { stock: 0, availability: 'pre-order', reserved: 11, allocated: 4, held: 1 });

  const done = (await arrive(alice, groundnuts, label, 9).expect(200)).body;
  assert.match(done.message, /2 orders are confirmed.*on sale now/);
  assert.deepEqual([await statusOf(two), await statusOf(three)], ['Confirmed', 'Confirmed']);
  assert.deepEqual(await counts(groundnuts, label), { stock: 3, availability: 'in-stock', reserved: 11, allocated: 11, held: 0 }, '14 came, 11 were promised');
  assert.equal((await Product.findById(groundnuts._id).lean())!.stock, 3, 'cards show the stock too');
  assert.match((await arrive(alice, groundnuts, label, 1).expect(409)).body.message, /isn't on pre-order/);
  await eventually(() => outbox.filter((mail) => /has arrived/.test(mail.subject)).length === 3, 'arrival emails');
  assert.ok(await Notification.exists({ recipient: first.id, title: 'Your pre-order has arrived' }));
  assert.ok(await VendorActivity.exists({ action: 'preorder-arrival', targetProductId: groundnuts._id, reason: /20kg bag: 5 arrived/ }));
});

test('several goods in one pre-order are confirmed together, when the last of them comes', async () => {
  const mixed = await listing('Gari', [onPreorder(10, 80), onPreorder(50, 350, { expectedFrom: dayFromNow(40) })]);
  const who = await customer();
  await add(who, mixed, '10kg bag', 2).expect(200);
  await add(who, mixed, '50kg bag').expect(200);
  const quote = await quoteFor(who);
  assert.equal(quote.preorder.expectedFrom.slice(0, 10), dayFromNow(40), 'the later date counts');
  const order = (await send(who, { quote })).body.order;
  await arrive(alice, mixed, '10kg bag', 2).expect(200);
  assert.equal(await statusOf(order), 'Pre-ordered');
  const page = (await alice.get(`${farmA}/preorders`).expect(200)).body;
  const waiting = page.orders.find((entry: { _id: string }) => entry._id === order._id);
  assert.deepEqual(waiting.items.map((item: { ready: boolean }) => item.ready), [true, false]);
  assert.deepEqual(Object.keys(waiting.customer), ['firstName']);
  assert.doesNotMatch(JSON.stringify(page), /Oxford|0241234567|@example/);
  await arrive(alice, mixed, '50kg bag', 1).expect(200);
  assert.equal(await statusOf(order), 'Confirmed');
  const history = (await who.agent.get(`/api/orders/${order._id}`).expect(200)).body.order;
  assert.ok(history.preorder.readyAt);
});

test('cancelling: a place is freed but no stock invented; goods already set aside go to whoever is next', async () => {
  const yam = await listing('Puna yam', [onPreorder(30, 150, { limit: 4, perCustomer: 4 })]);
  const label = '30kg bag';
  const [first, second, third] = [await customer(), await customer(), await customer()];
  const one = await preorder(first, yam, label, 2), two = await preorder(second, yam, label, 2);
  await add(third, yam, label).expect(409);
  await third.agent.post(`/api/orders/${one._id}/cancel`).set(header).expect(404);
  await first.agent.post(`/api/orders/${one._id}/cancel`).set(header).expect(200);
  await first.agent.post(`/api/orders/${one._id}/cancel`).set(header).expect(200);
  assert.deepEqual(await counts(yam, label), { stock: 0, availability: 'pre-order', reserved: 2, allocated: 0, held: 0 });
  const three = await preorder(third, yam, label, 2);
  await arrive(alice, yam, label, 2).expect(200);
  assert.deepEqual([await statusOf(two), await statusOf(three)], ['Confirmed', 'Pre-ordered']);
  // Confirmed but not packed: still free to cancel, and the bags go straight to the next customer.
  await second.agent.post(`/api/orders/${two._id}/cancel`).set(header).expect(200);
  await eventually(async () => await statusOf(three) === 'Confirmed', 'the next customer');
  assert.deepEqual(await counts(yam, label), { stock: 0, availability: 'pre-order', reserved: 2, allocated: 2, held: 0 });
  // Nobody is waiting now: a bag that comes back is kept for the next pre-order and doesn't end this one.
  await third.agent.post(`/api/orders/${three._id}/cancel`).set(header).expect(200);
  await eventually(async () => (await counts(yam, label)).held === 2, 'the returned bags');
  assert.equal((await counts(yam, label)).availability, 'pre-order');
  const fourth = await customer();
  const four = await preorder(fourth, yam, label, 2);
  await eventually(async () => await statusOf(four) === 'Confirmed', 'a customer who pre-orders goods that are already in');
  // A seller who needs no more pre-orders gets returned bags as stock.
  await fourth.agent.post(`/api/orders/${four._id}/cancel`).set(header).expect(200);
  await eventually(async () => (await counts(yam, label)).held === 2, 'the returned bags again');
  await edit(yam, [{ _id: yam.variants[0]!._id, availability: 'in-stock' }]).expect(200);
  assert.deepEqual(await counts(yam, label), { stock: 2, availability: 'in-stock', reserved: 0, allocated: 0, held: 0 });
});

test('a pre-order from an earlier opening never changes the numbers of the next one', async () => {
  const fonio = await listing('Fonio', [onPreorder(5, 90, { limit: 3, perCustomer: 3 })]);
  const who = await customer();
  const order = await preorder(who, fonio, '5kg bag', 1);
  await arrive(alice, fonio, '5kg bag', 1).expect(200);
  // Everyone is supplied, so a new date is a new opening with its own counts.
  await edit(fonio, [{ _id: fonio.variants[0]!._id, preorder: offer({ expectedFrom: dayFromNow(60), limit: 2, perCustomer: 2 }) }]).expect(200);
  assert.equal((await counts(fonio, '5kg bag')).reserved, 0);
  await who.agent.post(`/api/orders/${order._id}/cancel`).set(header).expect(200);
  assert.deepEqual(await counts(fonio, '5kg bag'), { stock: 0, availability: 'pre-order', reserved: 0, allocated: 0, held: 1 });
});

test('a new date: everyone waiting is told once, with the reason; a late date is reported once; nothing is cancelled', async () => {
  outbox.length = 0;
  const cocoa = await listing('Cocoa powder', [onPreorder(1, 70)]);
  const label = '1kg bag';
  const waiting = [await customer(), await customer()];
  const orders = [await preorder(waiting[0]!, cocoa, label), await preorder(waiting[1]!, cocoa, label)];
  const move = (body: object, agent = alice) => agent.patch(`${farmA}/preorders/${cocoa._id}/${cocoa.variants[0]!._id}/date`).set(header).send(body);
  assert.match((await edit(cocoa, [{ _id: cocoa.variants[0]!._id, preorder: { expectedFrom: dayFromNow(30) } }]).expect(409)).body.message, /Pre-orders page/);
  await move({ expectedFrom: dayFromNow(30) }).expect(400);
  await move({ expectedFrom: dayFromNow(300), reason: 'Late ship' }).expect(400);
  await move({ expectedFrom: dayFromNow(20), reason: 'Same day' }).expect(400);
  const done = (await move({ expectedFrom: dayFromNow(30), expectedTo: dayFromNow(35), reason: 'The ship is late' }).expect(200)).body;
  assert.match(done.message, /have been told/);
  for (const [index, order] of orders.entries()) {
    const now = (await waiting[index]!.agent.get(`/api/orders/${order._id}`).expect(200)).body.order;
    assert.deepEqual([now.preorder.agreedFrom.slice(0, 10), now.preorder.expectedFrom.slice(0, 10), now.preorder.changes.length, now.preorder.changes[0].reason, now.total], [dayFromNow(20), dayFromNow(30), 1, 'The ship is late', order.total]);
    assert.equal(await Notification.countDocuments({ recipient: waiting[index]!.id, title: 'New expected date' }), 1);
  }
  await eventually(() => outbox.filter((mail) => /New expected date/.test(mail.subject)).length === 2, 'the date emails');
  assert.match(outbox.find((mail) => /New expected date/.test(mail.subject))!.text, /The ship is late[\s\S]*cancel it free of charge/);

  const late = new Date(Date.now() + 40 * 86_400_000);
  assert.equal(await sweepPreorders(new Date()), 0);
  const [a, b] = await Promise.all([sweepPreorders(late), sweepPreorders(late)]);
  assert.ok(a + b >= 1);
  assert.equal(await sweepPreorders(late), 0, 'reported once');
  assert.equal(await Notification.countDocuments({ audience: 'vendor', title: 'Pre-order is late', message: /Cocoa powder/ }), 1);
  assert.equal(await statusOf(orders[0]!), 'Pre-ordered');
  await catchUp(new mongoose.Types.ObjectId(farmAId), new mongoose.Types.ObjectId(cocoa._id), new mongoose.Types.ObjectId(cocoa.variants[0]!._id));
  assert.equal(await Notification.countDocuments({ recipient: waiting[0]!.id, title: 'New expected date' }), 1, 'running it again tells nobody twice');
});

test('a product customers wait for can\'t be deleted, archived, switched off or restocked around them', async () => {
  const teff = await listing('Teff', [onPreorder(5, 90, { limit: 8 }), bag(1, 20, { stock: 3 })]);
  const oats = await listing('Oats', [onPreorder(5, 90)], true);
  const who = await customer();
  const order = await preorder(who, teff, '5kg bag', 3);
  const id = optionId(teff, '5kg bag');
  for (const change of [{ availability: 'in-stock' }, { availability: 'unavailable' }, { isActive: false }, { preorder: { limit: 2 } }, { stock: 5 }]) assert.equal((await edit(teff, [{ _id: id, ...change }])).status, 409, JSON.stringify(change));
  await alice.delete(`${farmA}/products/${teff._id}`).set(header).expect(409);
  await alice.patch(`${farmA}/products/${teff._id}`).set(header).send({ publicationStatus: 'archived' }).expect(409);
  const allowed = await edit(teff, [{ _id: id, preorder: { limit: 3, perCustomer: 3, paused: true } }, { _id: optionId(teff, '1kg bag'), stock: 7, expectedStock: 3 }]);
  assert.equal(allowed.status, 200, JSON.stringify(allowed.body));
  // GreenFarm's own products are deleted for good, so the same rule matters most there.
  const own = await preorder(who, oats, '5kg bag', 1, 'greenfarm');
  await admin.delete(`/api/products/${oats._id}`).set(header).expect(409);
  await admin.patch(`/api/admin/orders/${own._id}/status`).set(header).send({ status: 'Confirmed' }).expect(409);
  await admin.patch(`/api/admin/orders/${own._id}/status`).set(header).send({ status: 'Cancelled' }).expect(200);
  await admin.delete(`/api/products/${oats._id}`).set(header).expect(200);
  // The seller can't confirm by hand either, and has to say why when cancelling.
  const change = (body: object) => alice.patch(`${farmA}/orders/${order._id}/status`).set(header).send(body);
  await change({ status: 'Confirmed' }).expect(409);
  await change({ status: 'Cancelled' }).expect(400);
  await change({ status: 'Cancelled', reason: 'bored' }).expect(400);
  await change({ status: 'Cancelled', reason: 'not-supplied' }).expect(200);
  const cancelled = (await who.agent.get(`/api/orders/${order._id}`).expect(200)).body.order;
  assert.deepEqual([cancelled.cancelReason, cancelled.cancelCode, cancelled.paymentStatus], ["the goods couldn't be supplied", 'seller', 'void']);
  assert.deepEqual(await counts(teff, '5kg bag'), { stock: 0, availability: 'pre-order', reserved: 0, allocated: 0, held: 0 });
  assert.ok(await Notification.exists({ recipient: who.id, message: /The seller cancelled your pre-order .*couldn't be supplied/ }));
  await alice.delete(`${farmA}/products/${teff._id}`).set(header).expect(200);
});

test('another seller, staff without permission and customers can\'t reach a seller\'s pre-orders', async () => {
  const shea = await listing('Shea butter', [onPreorder(2, 45)]);
  const who = await customer();
  const order = await preorder(who, shea, '2kg bag');
  const path = `preorders/${shea._id}/${shea.variants[0]!._id}`;
  await bob.get(`${farmA}/preorders`).expect(404);
  await arrive(bob, shea, '2kg bag', 5).expect(404);
  await arrive(bob, shea, '2kg bag', 5, newKey(), '/api/vendors/farm-b').expect(404);
  await bob.patch(`/api/vendors/farm-b/${path}/date`).set(header).send({ expectedFrom: dayFromNow(50), reason: 'Mine now' }).expect(404);
  await bob.patch(`/api/vendors/farm-b/orders/${order._id}/status`).set(header).send({ status: 'Cancelled', reason: 'other' }).expect(404);
  assert.deepEqual((await bob.get('/api/vendors/farm-b/preorders').expect(200)).body.options, []);
  await arrive(who.agent, shea, '2kg bag', 5).expect(404);
  await visitor.get(`${farmA}/preorders`).expect(401);
  // GreenFarm's routes are for its own products only.
  await arrive(admin, shea, '2kg bag', 5, newKey(), '/api/admin').expect(404);
  await who.agent.get('/api/admin/preorders').expect(401);
  // Packing staff may look, but recording goods changes the listing too.
  const helper = browser(app);
  const helperId = (await helper.post('/api/auth/register').set(header).send({ fullName: 'Helper', email: 'helper@example.test', password }).expect(201)).body.user._id;
  await admin.put(`/api/admin/vendors/${farmAId}/members/${helperId}`).set(header).send({ active: true, role: 'fulfilment' }).expect(200);
  await helper.get(`${farmA}/preorders`).expect(200);
  await arrive(helper, shea, '2kg bag', 5).expect(403);
  assert.deepEqual(await counts(shea, '2kg bag'), { stock: 0, availability: 'pre-order', reserved: 1, allocated: 0, held: 0 });
});

test('GreenFarm sees every seller, and can stop a seller\'s new pre-orders without touching the ones placed', async () => {
  const honey = await listing('Honey', [onPreorder(1, 65)]);
  const [who, other] = [await customer(), await customer()];
  const order = await preorder(who, honey, '1kg bag');
  await add(other, honey, '1kg bag').expect(200);
  const quote = await quoteFor(other);
  const stop = (body: object, agent = admin, id = farmAId) => agent.patch(`/api/admin/vendors/${id}/preorders`).set(header).send(body);
  await stop({ suspended: true }).expect(400);
  await stop({ suspended: true, reason: 'x' }, alice).expect(401);
  await stop({ suspended: true, reason: 'x' }, admin, String(GREENFARM_VENDOR_ID)).expect(404);
  await stop({ suspended: true, reason: 'Two late deliveries.' }).expect(200);
  await stop({ suspended: true, reason: 'Two late deliveries.' }).expect(200);
  assert.equal(await VendorActivity.countDocuments({ action: 'preorders-suspended' }), 1);
  assert.equal((await visitor.get(`/api/products/${honey.slug}`).expect(200)).body.product.preorder.state, 'closed');
  assert.equal((await other.agent.get('/api/cart').expect(200)).body.items[0].maxQuantity, 0);
  assert.equal((await send(other, { quote })).status, 409);
  const page = (await alice.get(`${farmA}/preorders`).expect(200)).body;
  assert.equal(page.suspended.reason, 'Two late deliveries.');
  assert.ok(!('by' in page.suspended), "the administrator's address stays with GreenFarm");
  await arrive(alice, honey, '1kg bag', 1).expect(200);
  assert.equal(await statusOf(order), 'Confirmed', 'a placed pre-order is still supplied');
  const all = (await admin.get('/api/admin/preorders?state=open').expect(200)).body;
  assert.ok(all.options.every((row: { seller: { name: string } }) => row.seller.name));
  assert.ok(all.figures.orders > 0);
  assert.equal((await admin.get(`/api/admin/preorders?vendor=${GREENFARM_VENDOR_ID}`).expect(200)).body.options.length, 0);
  await admin.get('/api/admin/preorders?state=lost').expect(400);
  const log = (await admin.get('/api/admin/marketplace/moderation-log').expect(200)).body.entries as { action: string }[];
  assert.ok(log.some((entry) => entry.action === 'preorders-suspended'));
  await stop({ suspended: false, reason: 'Back on time.' }).expect(200);
  assert.equal((await visitor.get(`/api/products/${honey.slug}`).expect(200)).body.product.preorder.state, 'open');
});

test('goods that haven\'t come are no sale; once they have, the normal route delivers them against the code', async () => {
  const figures = async () => {
    const [platform, seller, summary] = [
      (await admin.get('/api/admin/overview').expect(200)).body.overview.sales.allTime, (await alice.get(`${farmA}/overview`).expect(200)).body, (await admin.get('/api/admin/orders/summary').expect(200)).body.summary,
    ];
    return { platform: platform.grossSales, seller: seller.sales.grossSales, waiting: seller.orders.preorders, revenue: summary.allTime.revenue, stage: summary.stages.preorders };
  };
  const rice = await listing('Brown rice', [onPreorder(5, 100)]);
  const who = await customer('Yaw Boateng');
  const was = await figures();
  const order = await preorder(who, rice, '5kg bag', 2);
  const placed = await figures();
  assert.deepEqual(placed, { ...was, waiting: was.waiting + 1, stage: was.stage + 1 });
  const partnerId = await becomePartner(admin, browser(app), 'rider-preorder@example.com', 'Yaw Rider');
  const assign = () => admin.patch(`/api/admin/orders/${order._id}/partner`).set(header).send({ partnerId });
  await assign().expect(409);
  await who.agent.put(`/api/orders/${order._id}/pickup`).set(header).send({ riderName: 'Kofi', riderPhone: '0240000000' }).expect(409);
  await arrive(alice, rice, '5kg bag', 2).expect(200);
  const came = await figures();
  assert.deepEqual([came.platform, came.seller], [placed.platform + order.total, placed.seller + order.subtotal]);
  await alice.patch(`${farmA}/orders/${order._id}/status`).set(header).send({ status: 'Packed' }).expect(200);
  await who.agent.post(`/api/orders/${order._id}/cancel`).set(header).expect(409);
  await assign().expect(200);
  assert.match((await who.agent.get(`/api/orders/${order._id}`).expect(200)).body.order.deliveryOtp, /^\d{6}$/);
});

test('GreenFarm records goods for its own products, and the log says who did', async () => {
  const milo = await listing('Milo', [onPreorder(1, 30, { limit: 2, perCustomer: 2 })], true);
  const who = await customer();
  const order = await preorder(who, milo, '1kg bag', 1, 'greenfarm');
  assert.equal((await admin.get('/api/admin/preorders/own').expect(200)).body.orders[0].number, order.number);
  await arrive(admin, milo, '1kg bag', 4, newKey(), '/api/admin').expect(200);
  assert.deepEqual(await counts(milo, '1kg bag'), { stock: 3, availability: 'in-stock', reserved: 1, allocated: 1, held: 0 });
  assert.ok(await PlatformOperation.exists({ action: 'preorder-arrival', 'subject.label': /Milo: 1kg bag: 4 arrived/ }));
});

test('the seller\'s pages and the background check read products on pre-order without trouble at any moment', async () => {
  await assert.doesNotReject(sweepPreorders());
  const orders = (await alice.get(`${farmA}/orders?stage=preorders`).expect(200)).body.orders as { status: string }[];
  assert.ok(orders.length && orders.every((order) => order.status === 'Pre-ordered'));
  // Every order's line and every option's counters agree.
  for (const product of await Product.find({ 'variants.availability': 'pre-order' }).lean()) for (const option of optionsOf(product)) {
    if (!option.preorder) continue;
    const [sum] = await Order.aggregate([{ $match: { status: { $ne: 'Cancelled' } } }, { $unwind: '$preorder.lines' }, { $match: { 'preorder.lines.round': option.preorder.round } },
      { $group: { _id: null, reserved: { $sum: '$preorder.lines.quantity' }, allocated: { $sum: { $cond: ['$preorder.lines.readyAt', '$preorder.lines.quantity', 0] } } } }]);
    assert.deepEqual([option.preorder.reserved, option.preorder.allocated], [sum?.reserved ?? 0, sum?.allocated ?? 0], `${product.name} ${option.label}`);
  }
});
