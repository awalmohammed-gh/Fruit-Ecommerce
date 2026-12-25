/**
 * The promotional flyer for boosts on sellers' dashboards (services/boostFlyer.ts), through HTTP against a temporary
 * in-memory replica set. Cloudinary is replaced by a small stand-in: nothing leaves this computer.
 * Covers: who may change it and who gets it; words, buttons and pictures the server refuses; on and off; the version
 * that brings a changed flyer back to sellers who closed it; two windows at once; packages and running boosts untouched.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import sharp from 'sharp';
import { createApp } from '../app.js';
import cloudinary from '../config/cloudinary.js';
import { connectDatabase } from '../config/database.js';
import BoostSettings from '../models/BoostSettings.js';
import PlatformOperation from '../models/PlatformOperation.js';
import Product from '../models/Product.js';
import ProductBoost from '../models/ProductBoost.js';
import StoreBoost from '../models/StoreBoost.js';
import UploadedFile from '../models/UploadedFile.js';
import Vendor from '../models/Vendor.js';
import VendorMembership from '../models/VendorMembership.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const login = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' }, password = 'Test-password-123';
const administration = { phone: '0201234567', address: '12 Market Road', city: 'Accra', region: 'Greater Accra', digitalAddress: 'GA-123-4567' };
const packages = [{ name: 'One week', days: 7, price: 40 }], storePackages = [{ name: 'Store week', days: 7, price: 90 }];
type Agent = ReturnType<typeof browser>;
let database: MongoMemoryReplSet, app: ReturnType<typeof createApp>, admin: Agent, owner: Agent, manager: Agent, lake: mongoose.Types.ObjectId, kale: mongoose.Types.ObjectId;

const words = {
  headline: 'Half price this week', description: 'Boost now & save.', image: '/content/boost-flyer.jpg',
  product: { enabled: true, label: 'Boost a Product' }, store: { enabled: true, label: 'Boost My Store' },
};
const saved = async () => (await admin.get('/api/admin/marketplace/boosts').expect(200)).body.flyer;
const put = (body: object, agent = admin) => agent.put('/api/admin/marketplace/boosts/flyer').set(header).send(body);
/** Saves with the version the page would have seen. */
const save = async (change: object = {}) => put({ ...words, enabled: true, seenUpdatedAt: (await saved()).updatedAt ?? null, ...change });
const flyerFor = async (agent = owner) => (await agent.get('/api/vendors/lake-farm/boosts/summary').expect(200)).body.flyer;
const boostsOn = (enabled = true) => admin.put('/api/admin/marketplace/boosts/settings').set(header).send({ enabled, maxPerSeller: 3, packages, storePackages }).expect(200);

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('boost_flyer'));
  app = createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: login, verifySignUps: false, marketplaceCheckout: true,
    paystack: { secretKey: `sk_test_${randomBytes(16).toString('hex')}`, apiUrl: 'http://127.0.0.1:9' } });
  [admin, owner, manager] = [browser(app), browser(app), browser(app)];
  await admin.post('/api/auth/admin/login').set(header).send(login).expect(200);
  lake = (await Vendor.create({ name: 'Lake Farm', slug: 'lake-farm', status: 'approved', administration }))._id;
  kale = (await Product.create({ name: 'Kale', vendorId: lake, price: 10, stock: 20, description: 'Fresh', image: 'https://example.com/item.png', unit: '1kg', category: 'vegetables-herbs', publicationStatus: 'published', moderationStatus: 'approved' }))._id;
  for (const [agent, name, role] of [[owner, 'esi', 'owner'], [manager, 'kwame', 'manager']] as const) {
    const { user } = (await agent.post('/api/auth/register').set(header).send({ fullName: `${name} Lake`, email: `${name}@example.com`, password }).expect(201)).body;
    await VendorMembership.create({ vendorId: lake, userId: user._id, role, status: 'active' });
  }
});
beforeEach(async () => { await Promise.all([BoostSettings.deleteMany({}), ProductBoost.deleteMany({}), StoreBoost.deleteMany({})]); });
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('every owner gets the flyer as soon as it is on, also before boosts can be bought; never a team member', async () => {
  const before = await flyerFor();
  assert.equal(before.headline, 'Get More Visibility for Your Products and Store', 'boosts are off, and the owner still sees it');
  assert.deepEqual(before.buttons.map((button: { to: string }) => button.to), ['boost', 'boost'], 'the buttons open the Boosts page, which says why');
  await boostsOn();
  const flyer = await flyerFor();
  assert.equal(flyer.headline, 'Get More Visibility for Your Products and Store');
  assert.deepEqual(flyer.buttons, [{ kind: 'product', label: 'Boost a Product', to: 'boost' }, { kind: 'store', label: 'Boost My Store', to: 'boost' }]);
  assert.deepEqual(Object.keys(flyer).sort(), ['buttons', 'description', 'headline', 'image', 'version', 'wide'], 'nothing about who changed it or when');
  assert.equal(await flyerFor(manager), null, 'only the owner can pay');
  await browser(app).get('/api/vendors/lake-farm/boosts/summary').expect(401);
  await Vendor.updateOne({ _id: lake }, { $set: { operationalStatus: 'paused' } });
  assert.equal(await flyerFor(), null, 'a paused business');
  await Vendor.updateOne({ _id: lake }, { $set: { operationalStatus: 'active' } });
  for (const status of ['pending', 'suspended']) {
    await Vendor.updateOne({ _id: lake }, { $set: { status } });
    await owner.get('/api/vendors/lake-farm/boosts/summary').expect(404);
  }
  await Vendor.updateOne({ _id: lake }, { $set: { status: 'approved' } });
});

test('only the Super Admin sees, changes and uploads for the flyer; every change is recorded', async () => {
  const office = browser(app), temporaryPassword = 'Temporary-pass-123', newPassword = 'Permanent-pass-456';
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Office Staff', email: 'office@greenfarm.test', temporaryPassword, permissions: ['marketplace:manage'] }).expect(201);
  await office.post('/api/auth/admin/login').set(header).send({ email: 'office@greenfarm.test', password: temporaryPassword }).expect(200);
  await office.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword, confirmPassword: newPassword }).expect(200);
  const body = { ...words, enabled: true, seenUpdatedAt: null };
  await put(body, office).expect(403);
  await put(body, owner).expect(401);
  await put(body, browser(app)).expect(401);
  assert.equal((await office.get('/api/admin/marketplace/boosts').expect(200)).body.flyer, null);
  const upload = office.post('/api/admin/uploads/image?folder=flyer').set(header).attach('image', await sharp({ create: { width: 900, height: 300, channels: 3, background: '#0a5' } }).png().toBuffer(), 'flyer.png');
  await upload.expect(403);
  assert.equal(await BoostSettings.countDocuments(), 0);

  const { flyer } = (await put(body).expect(200)).body;
  assert.deepEqual([flyer.headline, flyer.version, flyer.updatedBy], ['Half price this week', 2, login.email]);
  const record = await PlatformOperation.findOne({ action: 'boost-flyer-saved' }).sort({ createdAt: -1 }).lean();
  assert.deepEqual([record?.actorEmail, record?.status], [login.email, 'on']);
});

test('off takes it away at once; on again it is the same version, a changed one is a new version', async () => {
  await boostsOn();
  assert.equal((await save()).status, 200);
  const first = await flyerFor();
  assert.deepEqual([first.headline, first.description], [words.headline, words.description]);
  assert.equal((await save({ enabled: false })).status, 200);
  assert.equal(await flyerFor(), null);
  assert.equal((await save({ enabled: true })).status, 200);
  assert.equal((await flyerFor()).version, first.version, 'sellers who closed it are left alone');
  assert.equal((await save({ headline: 'New prices' })).status, 200);
  const next = await flyerFor();
  assert.deepEqual([next.headline, next.version], ['New prices', first.version + 1]);
  assert.equal((await save({ headline: 'New prices', product: { enabled: false, label: 'Boost a Product' }, store: { enabled: true, label: 'Promote my shop' } })).status, 200);
  assert.deepEqual((await flyerFor()).buttons, [{ kind: 'store', label: 'Promote my shop', to: 'boost' }]);
});

test('words, buttons and pictures the server refuses', async () => {
  const button = words.product;
  for (const [bad, why] of [
    [{ headline: '  ' }, /headline can't be empty/], [{ headline: 'x'.repeat(81) }, /at most 80/], [{ headline: '<b>Sale</b>' }, /plain words/],
    [{ description: '<script>alert(1)</script>' }, /plain words/], [{ description: 'x'.repeat(201) }, /at most 200/], [{ description: 7 }, /can't be empty/],
    [{ product: { ...button, label: 'x'.repeat(25) } }, /at most 24/], [{ product: { label: 'Boost' } }, /on or off/], [{ product: 'yes' }, /./],
    [{ product: { ...button, enabled: false }, store: { ...button, enabled: false } }, /at least one button/],
    [{ enabled: 'yes' }, /on or off/], [{ seenUpdatedAt: 'yesterday' }, /Refresh/],
    ...['https://example.com/other.png', 'javascript:alert(1)', '/content/hero.jpg', { $ne: '' }, null].map((image) => [{ image }, /Upload the picture here first/] as const),
  ] as const) {
    const answer = await save(bad);
    assert.equal(answer.status, 400, JSON.stringify(bad));
    assert.match(answer.body.message, why);
  }
  assert.equal(await BoostSettings.countDocuments(), 0, 'nothing was saved');
  // Links can't be set at all: extra fields are ignored.
  const { flyer } = (await save({ href: 'https://example.com', product: { ...button, to: 'https://example.com' } })).body;
  assert.doesNotMatch(JSON.stringify(flyer), /example\.com/);
});

test('a picture: uploaded to the flyer folder, measured by the server, replaced, removed and back to the default', async (context) => {
  let count = 0;
  context.mock.method(cloudinary, 'config', () => ({ cloud_name: 'test-only' }));
  context.mock.method(cloudinary.uploader, 'upload_stream', (...args: unknown[]) => {
    const [options, done] = args as [{ folder: string; public_id: string }, (error: null, result: object) => void];
    const name = `${options.folder}/${options.public_id}`;
    return { end: () => { count += 1; done(null, { secure_url: `https://res.cloudinary.com/test-only/image/upload/v1/${name}.png`, public_id: name }); } };
  });
  const picture = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#0a5' } }).png().toBuffer();
  const upload = async (width: number, height: number, folder = 'flyer') =>
    (await admin.post(`/api/admin/uploads/image?folder=${folder}`).set(header).attach('image', await picture(width, height), 'flyer.png').expect(201)).body.url as string;
  const wide = await upload(1500, 500), square = await upload(800, 800), tiny = await upload(500, 200), banner = await upload(1500, 500, 'content');
  assert.equal(count, 4);
  assert.deepEqual([(await save({ image: wide })).body.flyer.image, (await saved()).wide], [wide, true]);
  assert.equal((await save({ image: square })).body.flyer.wide, false, 'stands beside the words');
  assert.equal((await save({ image: square, headline: 'Again' })).body.flyer.wide, false, 'kept when only the words change');
  assert.match((await save({ image: tiny })).body.message, /too small/);
  assert.match((await save({ image: banner })).body.message, /Upload the picture here first/);
  await UploadedFile.updateOne({ url: wide }, { $set: { status: 'rejected' } });
  assert.equal((await save({ image: wide })).status, 400, 'a picture that failed its checks');
  assert.equal((await save({ image: '' })).body.flyer.image, '');
  assert.deepEqual([(await save()).body.flyer.image, (await saved()).wide], ['/content/boost-flyer.jpg', true]);
  await admin.post('/api/admin/uploads/image?folder=flyer').set(header).attach('image', Buffer.from('MZ not a picture'), 'flyer.png').expect(400);
});

test('two windows: an old page is refused, and packages and the flyer never undo or block each other', async () => {
  const { settings } = (await boostsOn()).body;
  const { flyer } = (await put({ ...words, enabled: true, seenUpdatedAt: null }).expect(200)).body;
  await put({ ...words, headline: 'Old window', enabled: true, seenUpdatedAt: null }).expect(409);
  await put({ ...words, headline: 'Newer', enabled: true, seenUpdatedAt: flyer.updatedAt }).expect(200);
  await put({ ...words, headline: 'Old window', enabled: false, seenUpdatedAt: flyer.updatedAt }).expect(409);
  assert.deepEqual([(await saved()).headline, (await saved()).enabled], ['Newer', true]);
  // The page with the packages open since before the flyer was saved.
  const again = (await admin.put('/api/admin/marketplace/boosts/settings').set(header).send({ enabled: true, maxPerSeller: 5, packages, storePackages, seenUpdatedAt: settings.updatedAt }).expect(200)).body.settings;
  assert.deepEqual([again.maxPerSeller, 'flyer' in again], [5, false]);
  assert.equal((await saved()).headline, 'Newer');
  assert.equal((await BoostSettings.findById('boost').lean())!.packages.length, 1);

  // The flyer saved first, before any packages: they can still be saved from a page that saw none.
  await BoostSettings.deleteMany({});
  await put({ ...words, enabled: true, seenUpdatedAt: null }).expect(200);
  const list = (await admin.get('/api/admin/marketplace/boosts').expect(200)).body.settings;
  assert.deepEqual([list.enabled, list.packages, list.updatedAt ?? null], [false, [], null]);
  await admin.put('/api/admin/marketplace/boosts/settings').set(header).send({ enabled: true, maxPerSeller: 3, packages, seenUpdatedAt: null }).expect(200);
});

test('with a boost running its button opens the running boosts; it stays when nothing is left to buy; boosts are untouched', async () => {
  await boostsOn();
  const base = { vendorId: lake, package: { name: 'Week', days: 7, price: 40 }, status: 'active' as const, open: true, startsAt: new Date(), endsAt: new Date(Date.now() + 9e7), payment: { method: 'momo' as const, paidAt: new Date() }, by: 'esi@example.com' };
  const boost = await ProductBoost.create({ ...base, product: kale, productName: 'Kale' });
  assert.deepEqual((await flyerFor()).buttons, [{ kind: 'product', label: 'View My Product Boosts', to: 'view' }, { kind: 'store', label: 'Boost My Store', to: 'boost' }]);
  await save({ enabled: false });
  const after = (await owner.get('/api/vendors/lake-farm/boosts/summary').expect(200)).body;
  assert.deepEqual([after.flyer, after.runningCount], [null, 1], 'switching the flyer off leaves the paid boost running');
  assert.equal((await ProductBoost.findById(boost._id).lean())!.status, 'active');
  await save();
  await StoreBoost.create({ ...base, storeName: 'Lake Farm' });
  assert.deepEqual((await flyerFor()).buttons.map((button: { to: string }) => button.to), ['view', 'view'], 'both kinds running: still shown, opening them');
});
