/**
 * Delivery pricing (admin page Delivery Fee & Rates), through HTTP against a temporary in-memory database.
 *
 * Covers: how a town typed by a customer is recognised; routes for one shop and for one town, and which one wins; the
 * three pricing methods, at the seller's checkout, the whole-basket checkout, an order placed by staff and the calculator,
 * which must all say the same; a town that isn't delivered; removing a route and adding it back; what is refused, and
 * who may change what: routes are Delivery's work, the main fee is the Super Admin's alone.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { regions } from '../config/regions.js';
import { mainTown, roadKm, townNamed, townNames, townOf } from '../config/towns.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import DeliveryRate from '../models/DeliveryRate.js';
import DeliverySettings from '../models/DeliverySettings.js';
import Order from '../models/Order.js';
import PlatformOperation from '../models/PlatformOperation.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import { browser } from './agent.js';
import { header, saveSettingsPage } from './partners.js';

const login = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({
  jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: login,
  origins: ['https://shop.greenfarm.test'], verifySignUps: false, marketplaceCheckout: true,
});
const admin = browser(app), ama = browser(app), reader = browser(app);
const STORE = String(GREENFARM_VENDOR_ID);
const charges = { feeEnabled: true, deliveryFee: 23, freeDeliveryEnabled: true, freeDeliveryOver: 1000 };
let database: MongoMemoryReplSet;
let lake: string;
let amaId: string;
let avocado: string;
const homes: Record<string, string> = {};

const saveRoute = (body: object) => admin.put('/api/admin/delivery/rates').set(header).send(body);
const settings = (body: object) => saveSettingsPage(admin, 'delivery/settings', { ...charges, ...body });
const routes = async () => (await admin.get('/api/admin/delivery/rates').expect(200)).body.rates as { _id: string; fee: number; town: string }[];
const estimate = async (query: Record<string, string>) => (await admin.get('/api/admin/delivery/estimate').query(query).expect(200)).body.estimate;
const quote = async (home: string) => (await ama.get(`/api/checkout/lake-farm/quote?addressId=${homes[home]}`).expect(200)).body.quote;
/** The fee to one of Ama's addresses, which every way of asking must agree on. */
async function feeTo(home: string, region: string, town = '') {
  const [alone, whole, phone, calculator] = [await quote(home), (await ama.get(`/api/checkout/quote?addressId=${homes[home]}`).expect(200)).body.quote,
    (await admin.post('/api/admin/orders/new/quote').set(header).send({ seller: 'lake-farm', items: [{ productId: avocado, quantity: 2 }], region, city: town }).expect(200)).body.quote,
    await estimate({ seller: lake, toRegion: region, town })];
  assert.deepEqual([whole.now.deliveryFee, phone.deliveryFee, calculator.fee], [alone.deliveryFee, alone.deliveryFee, alone.deliveryFee], `${home}: the same fee everywhere`);
  return alone.deliveryFee as number;
}

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_delivery_pricing'));
  await admin.post('/api/auth/admin/login').set(header).send(login).expect(200);
  lake = String((await Vendor.create({ name: 'Lake Farm', slug: 'lake-farm', status: 'approved', administration: { city: 'Koforidua', region: 'Eastern' } }))._id);
  avocado = String((await Product.create({ name: 'Avocado', description: 'Ripe', image: 'https://example.com/a.png', unit: '1kg', category: 'fruits-vegetables', price: 20, stock: 50,
    vendorId: lake, publicationStatus: 'published', moderationStatus: 'approved' }))._id);
  amaId = (await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.test', password: 'Test-password-123' }).expect(201)).body.user._id;
  for (const [label, city, region] of [['Madina', 'madina, Accra', 'Greater Accra'], ['Osu', 'Osu', 'Greater Accra'], ['Unknown', 'Somewhere New', 'Greater Accra'], ['Ho', 'Ho', 'Volta']] as const) {
    const { addresses } = (await ama.post('/api/addresses').set(header).send({ label, fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Main Street', city, region }).expect(201)).body;
    homes[label] = addresses.find((address: { label: string }) => address.label === label)._id;
  }
  await ama.post('/api/cart').set(header).send({ productId: avocado, quantity: 2 }).expect(200);
});
after(async () => { await mongoose.disconnect(); await database.stop(); });

test('a town is recognised however the customer writes it, and every region has its towns', () => {
  const found = (city: string, region = 'Greater Accra') => townOf(region, city)?.name ?? null;
  assert.deepEqual(['Madina', ' madina ', 'MADINA.', 'Madina, Accra', 'Accra - Madina', 'Spintex Road', 'East Airport', 'Accra'].map((city) => found(city)),
    ['Madina', 'Madina', 'Madina', 'Madina', 'Madina', 'Spintex / East Airport', 'Spintex / East Airport', 'Accra']);
  assert.deepEqual([found('Madina', 'Ashanti'), found('Madinaville'), found(''), townOf('Greater Accra', null)], [null, null, null, null], 'only in its own region, and only the whole name');
  for (const region of regions) {
    assert.ok(townNames[region]!.length >= 5, region);
    assert.equal(mainTown(region).name, townNames[region]![0]);
    for (const name of townNames[region]!) {
      const { lat, lng } = townNamed(region, name)!;
      assert.ok(lat > 4.5 && lat < 11.3 && lng > -3.4 && lng < 1.3, `${name} is in Ghana`);
      assert.equal(townOf(region, name)?.name, name);
    }
  }
  const [accra, kumasi] = [mainTown('Greater Accra'), mainTown('Ashanti')];
  assert.ok(roadKm(accra, kumasi) > 220 && roadKm(accra, kumasi) < 290, 'about 250 km by road');
  assert.equal(roadKm(accra, accra), 1, 'never nothing');
});

test('by route: the most exact route wins, and every checkout and the calculator agree', async () => {
  assert.equal(await feeTo('Madina', 'Greater Accra', 'Madina'), 23, 'no route yet: the standard fee');
  await saveRoute({ fromRegion: 'Eastern', toRegion: 'Greater Accra', fee: 40 }).expect(200);
  assert.equal(await feeTo('Madina', 'Greater Accra', 'Madina'), 40, 'region to region');
  await saveRoute({ fromRegion: 'Eastern', toRegion: 'Greater Accra', town: 'Madina', fee: 35 }).expect(200);
  assert.equal(await feeTo('Madina', 'Greater Accra', 'Madina'), 35, 'region to town');
  await saveRoute({ seller: lake, toRegion: 'Greater Accra', fee: 30 }).expect(200);
  assert.equal(await feeTo('Madina', 'Greater Accra', 'Madina'), 30, 'this shop comes before its region');
  const added = (await saveRoute({ seller: lake, toRegion: 'Greater Accra', town: 'Madina', fee: 25 }).expect(200)).body;
  assert.deepEqual([added.message, added.rate.seller, added.rate.fromRegion, added.rate.toRegion, added.rate.town], ['Delivery rate added', { _id: lake, name: 'Lake Farm' }, null, 'Greater Accra', 'Madina']);
  assert.equal(await feeTo('Madina', 'Greater Accra', 'Madina'), 25, 'this shop to this town');
  assert.equal(await feeTo('Osu', 'Greater Accra', 'Osu'), 30, 'another town keeps the wider route');
  assert.equal(await feeTo('Unknown', 'Greater Accra'), 30, 'so does a town GreenFarm does not know');
  assert.equal(await feeTo('Ho', 'Volta', 'Ho'), 23);
  assert.equal((await estimate({ seller: STORE, toRegion: 'Greater Accra', town: 'Madina' })).fee, 23, "GreenFarm's own store is not in Eastern");
  const { route } = await estimate({ seller: lake, toRegion: 'Greater Accra', town: 'Madina' });
  assert.equal(route, added.rate._id, 'the calculator says which route decided');
  assert.equal((await estimate({ fromRegion: 'Eastern', toRegion: 'Greater Accra', town: 'Madina' })).fee, 35, 'any shop in the region');
});

test('fixed: the standard fee everywhere, with the routes kept; the calculator can try a method first', async () => {
  const ask = { seller: lake, toRegion: 'Greater Accra', town: 'Madina' };
  assert.deepEqual([(await estimate({ ...ask, method: 'fixed' })).fee, (await estimate(ask)).fee], [23, 25], 'trying changes nothing');
  await settings({ method: 'fixed', deliveryFee: 18 }).expect(200);
  assert.equal(await feeTo('Madina', 'Greater Accra', 'Madina'), 18);
  assert.equal((await routes()).length, 4);
  // A page opened before methods existed sends the four old values only: the method stays.
  await settings({ deliveryFee: 19 }).expect(200);
  assert.equal(await feeTo('Madina', 'Greater Accra', 'Madina'), 19);
});

test('by distance: a starting fee and an amount for each kilometre between the two towns', async () => {
  await settings({ method: 'distance', distanceBase: 10, distancePerKm: 0.5 }).expect(200);
  const from = townNamed('Eastern', 'Koforidua')!, km = roadKm(from, townNamed('Greater Accra', 'Madina')!);
  assert.equal(await feeTo('Madina', 'Greater Accra', 'Madina'), 10 + km * 0.5);
  assert.equal((await estimate({ seller: lake, toRegion: 'Greater Accra', town: 'Madina' })).km, km);
  assert.equal(await feeTo('Unknown', 'Greater Accra'), 10 + roadKm(from, mainTown('Greater Accra')) * 0.5, 'an unknown town counts as the main town');
  await settings({ method: 'distance', distanceBase: 900, distancePerKm: 100 }).expect(200);
  assert.equal((await quote('Madina')).deliveryFee, 1000, 'never above the most a fee may be');
  // A shop with no region on file has no distance: the standard fee.
  const nowhere = await Vendor.create({ name: 'Nowhere', slug: 'nowhere', status: 'approved' });
  assert.deepEqual(await estimate({ seller: String(nowhere._id), toRegion: 'Volta' }), { fee: 23, available: true, km: null, route: null, method: 'distance' });
});

test('a town that is not delivered stops the order under every method, and only there', async () => {
  await saveRoute({ seller: lake, toRegion: 'Greater Accra', town: 'Madina', fee: 25, active: false }).expect(200);
  for (const method of ['fixed', 'zone', 'distance']) {
    await settings({ method, distanceBase: 10, distancePerKm: 0.5 }).expect(200);
    const stopped = await quote('Madina');
    assert.deepEqual(stopped.delivery, { available: false, region: 'Madina, Greater Accra' });
    const refused = await ama.post('/api/checkout/orders').set({ ...header, 'Idempotency-Key': `stop-${method}-${randomBytes(8).toString('hex')}` })
      .send({ addressId: homes.Madina, deliveryInstructions: '', expectedTotal: stopped.total }).expect(409);
    assert.match(refused.body.message, /can't deliver Lake Farm's items to Madina, Greater Accra yet/);
    assert.equal((await quote('Osu')).delivery.available, true);
  }
});

test('an order is placed with the fee of its town, by the customer and by staff, and keeps it', async () => {
  await settings({ method: 'zone' }).expect(200);
  await saveRoute({ seller: lake, toRegion: 'Greater Accra', town: 'Madina', fee: 26.5 }).expect(200);
  const { total } = await quote('Madina');
  await ama.post('/api/checkout/orders').set({ ...header, 'Idempotency-Key': `town-${randomBytes(8).toString('hex')}` }).send({ addressId: homes.Madina, deliveryInstructions: '', expectedTotal: total }).expect(201);
  const items = [{ productId: avocado, quantity: 1 }], address = { label: 'Phone order', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Main Street', city: 'Madina', region: 'Greater Accra' };
  const priced = (await admin.post('/api/admin/orders/new/quote').set(header).send({ seller: 'lake-farm', items, region: address.region, city: address.city }).expect(200)).body.quote;
  await admin.post('/api/admin/orders').set({ ...header, 'Idempotency-Key': `phone-${randomBytes(8).toString('hex')}` }).send({ customer: amaId, seller: 'lake-farm', items, address, deliveryInstructions: '', expectedTotal: priced.total }).expect(201);
  await saveRoute({ seller: lake, toRegion: 'Greater Accra', town: 'Madina', fee: 60 }).expect(200);
  assert.deepEqual((await Order.find().select('deliveryFee').lean()).map((order) => order.deliveryFee), [26.5, 26.5]);
});

test('removing a route leaves the next one that fits, keeps the record, and adding it again brings it back', async () => {
  const gone = (await routes()).find((route) => route.fee === 60)!;
  await admin.delete(`/api/admin/delivery/rates/${gone._id}`).set(header).expect(200);
  assert.equal((await estimate({ seller: lake, toRegion: 'Greater Accra', town: 'Madina' })).fee, 30);
  assert.equal((await routes()).some((route) => route._id === gone._id), false);
  await admin.delete(`/api/admin/delivery/rates/${gone._id}`).set(header).expect(404);
  const kept = await DeliveryRate.findById(gone._id).lean();
  assert.deepEqual([kept!.removed, kept!.history.at(-1)!.removed, kept!.history.at(-1)!.by], [true, true, login.email]);
  const back = (await saveRoute({ seller: lake, toRegion: 'Greater Accra', town: 'Madina', fee: 60 }).expect(200)).body;
  assert.deepEqual([back.message, back.rate._id, back.rate.history.length], ['Delivery rate added', gone._id, kept!.history.length + 1]);
  const log = await PlatformOperation.find({ action: 'delivery-rate-saved', 'subject.id': gone._id }).sort({ _id: 1 }).lean();
  assert.equal(log.at(-2)!.status, 'removed');
  assert.equal(log.at(-1)!.subject!.label, 'Lake Farm to Madina, Greater Accra: 60');
});

test('unknown places, shops and methods are refused, and only delivery staff who may change prices can', async () => {
  const good = { toRegion: 'Volta', fee: 20 };
  await saveRoute({ ...good, fromRegion: 'Eastern', town: 'Madina' }).expect(400); // Madina is not in Volta
  await saveRoute({ ...good, fromRegion: 'Eastern', town: { $ne: '' } }).expect(400);
  await saveRoute({ ...good, seller: String(new mongoose.Types.ObjectId()) }).expect(400);
  await saveRoute({ ...good, seller: 'lake' }).expect(400);
  await saveRoute({ ...good, seller: lake, fromRegion: 'Eastern' }).expect(400);
  await saveRoute(good).expect(400);
  await settings({ method: 'weight' }).expect(400);
  await settings({ distancePerKm: 101 }).expect(400);
  await settings({ distanceBase: -1 }).expect(400);
  await admin.get('/api/admin/delivery/estimate').query({ seller: lake, toRegion: 'Volta', method: 'weight' }).expect(400);
  await admin.get('/api/admin/delivery/estimate').query({ seller: lake }).expect(400);

  const first = 'Temporary-reader-123', chosen = 'Chosen-reader-password-123', email = 'prices.reader@example.test';
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Prices Reader', email, temporaryPassword: first, permissions: ['delivery:read'] }).expect(201);
  await reader.post('/api/auth/admin/login').set(header).send({ email, password: first }).expect(200);
  await reader.patch('/api/admin/account/password').set(header).send({ currentPassword: first, newPassword: chosen, confirmPassword: chosen }).expect(200);
  const page = (await reader.get('/api/admin/delivery/rates').expect(200)).body;
  assert.deepEqual(page.sellers.map((seller: { name: string }) => seller.name), ['GreenFarm (Main Store)', 'Lake Farm', 'Nowhere']);
  assert.ok(page.towns['Greater Accra'].includes('Madina'));
  await reader.get('/api/admin/delivery/estimate').query({ seller: lake, toRegion: 'Volta' }).expect(200);
  await reader.delete(`/api/admin/delivery/rates/${page.rates[0]._id}`).set(header).expect(403);
  await ama.get('/api/admin/delivery/estimate').query({ seller: lake, toRegion: 'Volta' }).expect(401);
  await ama.delete(`/api/admin/delivery/rates/${page.rates[0]._id}`).set(header).expect(401);
});

test('Delivery staff set the price of a route, and the main delivery fee is only for the Super Admin', async () => {
  const staff = browser(app), first = 'Temporary-staff-123', chosen = 'Chosen-staff-password-123', email = 'delivery.staff@example.test';
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Delivery Staff', email, temporaryPassword: first, permissions: ['delivery:read', 'delivery:write'] }).expect(201);
  await staff.post('/api/auth/admin/login').set(header).send({ email, password: first }).expect(200);
  await staff.patch('/api/admin/account/password').set(header).send({ currentPassword: first, newPassword: chosen, confirmPassword: chosen }).expect(200);

  const { rate } = (await staff.put('/api/admin/delivery/rates').set(header).send({ seller: lake, toRegion: 'Volta', fee: 45 }).expect(200)).body;
  await staff.delete(`/api/admin/delivery/rates/${rate._id}`).set(header).expect(200);

  // They see the main fee, and every way of changing it is refused.
  const before = await DeliverySettings.findById('delivery').lean();
  const { version, ...now } = (await staff.get('/api/admin/delivery/rates').expect(200)).body.settings;
  assert.equal(now.deliveryFee, before!.deliveryFee);
  for (const change of [{ feeEnabled: false }, { deliveryFee: 0 }, { freeDeliveryEnabled: true, freeDeliveryOver: 0 }, { method: 'fixed' }]) {
    const refused = await staff.put('/api/admin/delivery/settings').set(header).send({ ...charges, ...change, version }).expect(403);
    assert.equal(refused.body.message, 'Only the platform super admin can change the main delivery fee');
  }
  assert.deepEqual(await DeliverySettings.findById('delivery').lean(), before, 'nothing changed');
  await settings({ deliveryFee: 24 }).expect(200);
});
