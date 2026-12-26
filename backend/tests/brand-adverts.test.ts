/**
 * Brand advertising (services/brandAdverts.ts and brandCounts.ts) against an isolated in-memory MongoDB replica set, never the real
 * database: the public request form with its package and its pictures or GIFs, brands, campaigns, who may approve, Finance's
 * confirmation, exact times, room in a place, late money, the audit log, and that shoppers get only the
 * adverts that run now, and the daily totals of views and clicks.
 * Cloudinary is replaced by a stand-in where a picture is sent. Approving requests, paying and renewing: brand-packages.test.ts.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Writable } from 'node:stream';
import { after, before, test, type TestContext } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import sharp from 'sharp';
import { createApp } from '../app.js';
import cloudinary from '../config/cloudinary.js';
import { connectDatabase } from '../config/database.js';
import { requestLimits } from '../config/rateLimits.js';
import Brand from '../models/Brand.js';
import BrandCampaign from '../models/BrandCampaign.js';
import BrandCount from '../models/BrandCount.js';
import BrandEnquiry from '../models/BrandEnquiry.js';
import Category from '../models/Category.js';
import Notification from '../models/Notification.js';
import PlatformOperation from '../models/PlatformOperation.js';
import RateLimit from '../models/RateLimit.js';
import UploadedFile from '../models/UploadedFile.js';
import { campaignState } from '../services/brandAdverts.js';
import { USUAL_PACKAGES } from '../models/BrandSettings.js';
import { countPicture } from '../services/brandCounts.js';
import { fullTimes } from '../services/brandSettings.js';
import { browser } from './agent.js';
import { header } from './partners.js';
import * as fixture from './uploadFixtures.js';

const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
type Agent = ReturnType<typeof browser>;
let app: ReturnType<typeof createApp>, database: MongoMemoryReplSet, admin: Agent, marketing: Agent, finance: Agent, orders: Agent, visitor: Agent;
let brandId = '';

const DAY = 86_400_000;
const onDay = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
const at = (offset: number, hour = '08:00') => `${onDay(offset)}T${hour}`;
const picture = (name: string) => `https://res.cloudinary.com/demo/image/upload/${name}.jpg`;
const brand = { name: 'Golden Oil', contactName: 'Ama Boateng', email: 'ama@goldenoil.test', phone: '0241234567', website: 'https://goldenoil.test', business: 'Cooking oil', notes: 'Met at the fair' };
const campaign = (changes: object = {}) => ({
  brand: brandId, name: 'New year oil', places: ['home-banner', 'home-row'], start: at(-1), days: 11, wideImage: picture('wide'), phoneImage: picture('phone'),
  alt: 'Golden Oil, two litres for less', link: 'https://goldenoil.test/offer', price: 500, ...changes,
});
const enquiry = (changes: object = {}) => ({ company: 'Fresh Milk Ltd', contactName: 'Yaw Osei', email: 'yaw@freshmilk.test', phone: '0201112223', package: 'standard', design: true, start: at(5), days: 14, price: null, message: 'We want to show our new milk.', ...changes });
/** The public form: its answers as JSON, and a picture if there is one. */
type Sent = { bytes: Buffer; name: string; type: string };
const ask = (details: object, file?: Sent, phoneFile?: Sent) => {
  const request = visitor.post('/api/content/brand-enquiries').set(header).field('details', JSON.stringify(details));
  if (file) request.attach('picture', file.bytes, { filename: file.name, contentType: file.type });
  if (phoneFile) request.attach('phonePicture', phoneFile.bytes, { filename: phoneFile.name, contentType: phoneFile.type });
  return request;
};
const settings = '/api/admin/marketplace/brand-settings';
const places = (homeBanner: number, homeRow: number, category: number) => ({ 'home-banner': homeBanner, 'home-row': homeRow, category });
/** The four packages with these prices (none unless said) and this room. */
const prices = (cost: Partial<Record<string, number>> = {}, room = places(10, 10, 10), changes: object = {}) => ({
  packages: USUAL_PACKAGES.map((entry) => ({ ...entry, price: cost[entry.key] ?? 0 })), designFee: cost.design ?? 0, room, ...changes,
});
const savePrices = (agent: Agent, body: object) => agent.put(settings).set(header).send(body);
const base = '/api/admin/marketplace/brand-campaigns', pay = '/api/admin/finance/brand-payments';
const post = (agent: Agent, address: string, body: object = {}) => agent.post(address).set(header).send(body);
const money = (changes: object = {}) => ({ method: 'bank', reference: 'GCB 778812', amount: 500, receivedOn: onDay(0), ...changes });
async function make(changes: object = {}) { return (await post(marketing, base, campaign(changes)).expect(201)).body.campaign as { _id: string; state: string }; }
async function approved(changes: object = {}) {
  const { _id } = await make(changes);
  await post(marketing, `${base}/${_id}/submit`).expect(200);
  await post(admin, `${base}/${_id}/approve`).expect(200);
  return _id;
}
const stateOf = async (id: string) => ((await marketing.get(base).expect(200)).body.campaigns as { _id: string; state: string }[]).find((row) => row._id === id)!.state;

async function operator(mail: string, permissions: string[]) {
  const agent = browser(app), temporaryPassword = 'Temporary-pass-123';
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Office Staff', email: mail, temporaryPassword, permissions }).expect(201);
  await agent.post('/api/auth/admin/login').set(header).send({ email: mail, password: temporaryPassword }).expect(200);
  await agent.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: 'Permanent-pass-456', confirmPassword: 'Permanent-pass-456' }).expect(200);
  return agent;
}

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('brand_adverts'));
  app = createApp({
    jwtSecret: randomBytes(48).toString('hex'), origins: ['https://shop.greenfarm.test'], authLimit: 10_000, secureCookies: false, sameSite: 'lax', admin: adminLogin,
    verifySignUps: false, requestLimits: { ...requestLimits, brandEnquiry: { max: 12, windowMs: 3_600_000 } },
  });
  [admin, visitor] = [browser(app), browser(app)];
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  marketing = await operator('marketing@greenfarm.test', ['marketplace:manage']);
  finance = await operator('finance@greenfarm.test', ['finance:read', 'finance:write']);
  orders = await operator('orders@greenfarm.test', ['orders:read', 'orders:write']);
  await Category.create([{ name: 'Oils', slug: 'oils' }, { name: 'Rice', slug: 'rice' }]);
  await savePrices(admin, prices()).expect(200);
  brandId = (await post(marketing, '/api/admin/marketplace/brands', brand).expect(201)).body.brand._id;
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('a business can ask to advertise; it is only kept, and the owner is told', async () => {
  const sent = (await ask(enquiry({ status: 'closed', handledBy: 'me', picture: picture('mine'), pictureId: 'other/file' })).expect(201)).body;
  assert.deepEqual(Object.keys(sent), ['message'], 'nothing about the record goes back');
  const saved = await BrandEnquiry.findOne().lean();
  assert.deepEqual([saved!.company, saved!.status, saved!.handledBy, saved!.picture, saved!.pictureId, saved!.price], ['Fresh Milk Ltd', 'new', '', '', '', undefined]);
  assert.deepEqual([saved!.startsAt!.toISOString(), saved!.endsAt!.toISOString()], [`${at(5)}:00.000Z`, `${at(19)}:00.000Z`], 'fourteen whole days, to the minute');
  assert.deepEqual([saved!.package, saved!.packageName, saved!.places.join(), saved!.days, saved!.design], ['standard', 'Standard', 'home-row', 14, true]);
  assert.equal(await Notification.countDocuments({ recipient: 'admin', title: 'A brand wants to advertise' }), 1);
  assert.equal(await BrandCampaign.countDocuments(), 0);
  // A program that fills the hidden box gets the same answer, and nothing is kept.
  assert.deepEqual((await ask(enquiry({ fax: '123' })).expect(201)).body, sent);
  assert.equal(await BrandEnquiry.countDocuments(), 1);
  for (const [bad, message] of [
    [{ company: '' }, /Company name is required/], [{ email: 'nope' }, /valid email/], [{ phone: 'abc' }, /valid phone/], [{ message: 'x'.repeat(1501) }, /at most 1500/],
    [{ website: 'javascript:alert(1)' }, /https:\/\//], [{ package: 'gold' }, /Choose a package/], [{ package: undefined }, /Choose a package/], [{ design: 'yes' }, /who makes the picture/], [{ design: false }, /Add your picture/], [{ company: { $gt: '' } }, /isn't valid/],
  ] as const) assert.match((await ask(enquiry(bad)).expect(400)).body.message, message);
  let status = 0;
  for (let tries = 0; tries < 8 && status !== 429; tries += 1) status = (await ask(enquiry({ company: '' }))).status;
  assert.equal(status, 429, 'one address can only send a few');
  await RateLimit.deleteMany({});
});

test('the times a business may ask for', async () => {
  for (const [bad, message] of [
    [{ start: at(1) }, /at least 2 days/], [{ start: at(400) }, /within 365 days/], [{ start: onDay(5) }, /day and time/], [{ start: '2027-02-31T08:00' }, /day and time/], [{ start: `${onDay(5)}T25:00` }, /day and time/],
  ] as const) assert.match((await ask(enquiry(bad)).expect(400)).body.message, message, JSON.stringify(bad));
  await RateLimit.deleteMany({});
  assert.match((await post(visitor, '/api/content/brand-enquiries', enquiry()).expect(400)).body.message, /couldn't be read/);
  assert.equal(await BrandEnquiry.countDocuments(), 1);
});

test('only the Super Admin sets prices; a business sees them and is charged what it saw', async () => {
  const good = prices({ starter: 90, standard: 200.5, full: 900, design: 50 }), with_ = (change: object) => ({ ...good, packages: good.packages.map((entry, index) => index ? entry : { ...entry, ...change }) });
  await savePrices(marketing, good).expect(403);
  await visitor.get(settings).expect(401);
  for (const [bad, message] of [
    [with_({ price: -1 }), /price must be/], [with_({ price: '5' }), /price must be/], [with_({ price: 1.555 }), /price must be/], [with_({ name: ' ' }), /give it a name/], [with_({ places: ['sidebar'] }), /at least one place/],
    [with_({ days: 0 }), /1 to 366 days/], [with_({ key: 'other' }), /Starter package is missing/], [{ ...good, packages: 'x' }, /Send the packages/], [{ ...good, designFee: -5 }, /design fee must be/],
    [{ ...good, room: places(0, 1, 1) }, /from 1 to 10/], [{ ...good, room: places(1.5, 1, 1) }, /from 1 to 10/],
  ] as const) assert.match((await savePrices(admin, bad).expect(400)).body.message, message);
  await savePrices(admin, { ...good, packages: good.packages.map((entry) => ({ ...entry, active: entry.key !== 'premium' })) }).expect(200);
  assert.deepEqual((await marketing.get(settings).expect(200)).body.settings.packages.map((entry: { price: number }) => entry.price), [90, 200.5, 0, 900]);
  const options = (await visitor.get('/api/content/brand-options').expect(200)).body;
  assert.deepEqual(options.packages.map((entry: { key: string; price: number }) => [entry.key, entry.price]), [['starter', 90], ['standard', 200.5], ['full', 900]], 'one that is switched off is not offered');
  assert.deepEqual([options.packages[1], options.designFee], [{ key: 'standard', name: 'Standard', places: ['home-row'], days: 14, price: 200.5, full: [] }, 50]);
  assert.ok(!JSON.stringify(options).includes('@'), 'not who set them');
  // At most one is recommended; brands see which, and saving without it takes the badge away.
  const recommend = (...keys: string[]) => savePrices(admin, { ...good, packages: good.packages.map((entry) => ({ ...entry, recommended: keys.includes(entry.key) })) });
  const badges = async () => (await visitor.get('/api/content/brand-options').expect(200)).body.packages.filter((entry: { recommended?: boolean }) => entry.recommended).map((entry: { key: string }) => entry.key);
  assert.match((await recommend('starter', 'full').expect(400)).body.message, /Only one package can be recommended/);
  await recommend('full').expect(200);
  assert.deepEqual(await badges(), ['full']);
  await savePrices(admin, { ...good, packages: good.packages.map((entry) => ({ ...entry, active: entry.key !== 'premium' })) }).expect(200);
  assert.deepEqual(await badges(), []);
  assert.match((await ask(enquiry({ price: 200.5 })).expect(409)).body.message, /has just changed/, 'the design fee belongs in it');
  assert.match((await ask(enquiry({ price: 250.5, days: 30 })).expect(409)).body.message, /has just changed/);
  await ask(enquiry({ package: 'premium' })).expect(400);
  await ask(enquiry({ company: 'Priced', price: 250.5 })).expect(201);
  await ask(enquiry({ company: 'Unsure', package: '' })).expect(201);
  const rows = (await marketing.get('/api/admin/marketplace/brand-enquiries').expect(200)).body.enquiries as { company: string; price?: number; package: string }[];
  assert.deepEqual(['Priced', 'Unsure'].map((name) => rows.find((row) => row.company === name)).map((row) => [row!.price, row!.package]), [[250.5, 'standard'], [undefined, '']]);
  await savePrices(admin, prices()).expect(200);
  assert.equal((await BrandEnquiry.findOne({ company: 'Priced' }).lean())!.price, 250.5, 'a new price never changes an old request');
  await BrandEnquiry.deleteMany({ company: { $in: ['Priced', 'Unsure'] } });
  await RateLimit.deleteMany({});
});

/** Cloudinary stand-in: keeps what is stored and what is deleted. */
function storage(context: TestContext) {
  const stored: { folder: string; bytes: Buffer }[] = [], deleted: string[] = [];
  context.mock.method(cloudinary, 'config', () => ({ cloud_name: 'demo' }));
  context.mock.method(cloudinary.uploader, 'upload_stream', (...args: unknown[]) => {
    const options = args[0] as { folder: string; public_id: string }, done = args.at(-1) as (error: null, result: object) => void, chunks: Buffer[] = [];
    return new Writable({
      write(chunk: Buffer, _encoding, callback) { chunks.push(chunk); callback(); },
      final(callback) {
        const id = `${options.folder}/${options.public_id}`;
        stored.push({ folder: options.folder, bytes: Buffer.concat(chunks) });
        done(null, { public_id: id, secure_url: picture(id) });
        callback();
      },
    });
  });
  context.mock.method(cloudinary.uploader, 'destroy', async (id: string) => { deleted.push(id); return { result: 'ok' }; });
  return { stored, deleted };
}

test('a request may carry a picture or a GIF, rebuilt here; a GIF still moves', async (context) => {
  const { stored, deleted } = storage(context);
  const gif = { bytes: await fixture.movingGif(60, 40, 5), name: 'offer.gif', type: 'image/gif' };
  const photo = { bytes: fixture.jpeg, name: 'offer.jpg', type: 'image/jpeg' };
  await ask(enquiry({ company: 'With GIF', design: false }), gif).expect(201);
  await ask(enquiry({ company: 'With photo', design: false }), undefined, photo).expect(201);
  const moving = await sharp(stored[0]!.bytes).metadata();
  assert.deepEqual([stored[0]!.folder, moving.format, moving.pages, moving.width, moving.pageHeight ?? moving.height], ['greenfarm/brand-requests', 'webp', 5, 60, 40]);
  assert.deepEqual((await UploadedFile.find().sort({ createdAt: 1 }).lean()).map((file) => [file.owner!.kind, file.category, file.format, file.height]), [['brand', 'brand-picture', 'webp', 40], ['brand', 'brand-picture', 'jpg', 64]], 'the photo is turned upright');
  // Refused files leave nothing behind, and neither do files with a request that isn't in order.
  for (const [file, message] of [
    [{ ...gif, bytes: fixture.exe }, /security checks/], [{ ...gif, name: 'offer.jpg' }, /verify this file/], [{ bytes: fixture.svg, name: 'a.svg', type: 'image/svg+xml' }, /WebP or GIF/],
    [{ ...gif, bytes: await fixture.movingGif(8, 8, 151) }, /at most 150 frames/],
  ] as const) assert.match((await ask(enquiry({ company: 'Bad file' }), file).expect(400)).body.message, message);
  await ask(enquiry({ company: 'Bad file' }), gif, { ...gif, bytes: fixture.exe }).expect(400);
  await ask(enquiry({ company: '' }), gif).expect(400);
  await ask(enquiry({ company: 'A program', fax: 'x' }), gif).expect(201);
  assert.equal(stored.length, 2);
  assert.equal(await BrandEnquiry.countDocuments({ company: /Bad|program/ }), 0);
  // Closing a request deletes its picture, unless a campaign uses it.
  const list = (await marketing.get('/api/admin/marketplace/brand-enquiries').expect(200)).body.enquiries as { _id: string; company: string; picture: string; phonePicture: string; pictureId?: string }[];
  const [withGif, withPhoto] = ['With GIF', 'With photo'].map((name) => list.find((row) => row.company === name)!);
  assert.ok(withGif!.picture.startsWith('https://res.cloudinary.com/demo/') && withGif!.pictureId === undefined);
  await make({ wideImage: withGif!.picture });
  for (const row of [withGif!, withPhoto!]) await marketing.patch(`/api/admin/marketplace/brand-enquiries/${row._id}`).set(header).send({ status: 'closed' }).expect(200);
  assert.equal(deleted.length, 1);
  assert.ok(withPhoto!.phonePicture && !withPhoto!.picture, 'only the phone picture was sent');
  assert.deepEqual([(await BrandEnquiry.findById(withGif!._id).lean())!.picture, (await BrandEnquiry.findById(withPhoto!._id).lean())!.phonePicture], [withGif!.picture, '']);
  // Staff may upload a GIF for an advert, but nowhere else.
  const upload = (folder: string) => marketing.post(`/api/admin/uploads/image?folder=${folder}`).set(header).attach('image', gif.bytes, { filename: gif.name, contentType: gif.type });
  await upload('brands').expect(201);
  assert.match((await upload('content').expect(400)).body.message, /JPG, PNG, or WebP/);
  await BrandEnquiry.deleteMany({ company: /^With/ });
  await BrandCampaign.deleteMany({});
  await RateLimit.deleteMany({});
});

test('staff read and close requests; others cannot', async () => {
  const [row] = (await marketing.get('/api/admin/marketplace/brand-enquiries').expect(200)).body.enquiries;
  const address = `/api/admin/marketplace/brand-enquiries/${row._id}`;
  assert.deepEqual((await admin.get('/api/admin/overview/badges')).body.badges.brandAdverts, { enquiries: 1, toApprove: 0 });
  await marketing.patch(address).set(header).send({ status: 'done' }).expect(400);
  assert.equal((await marketing.patch(address).set(header).send({ status: 'contacted' }).expect(200)).body.enquiry.handledBy, 'marketing@greenfarm.test');
  assert.equal((await admin.get('/api/admin/overview/badges')).body.badges.brandAdverts.enquiries, 0);
  for (const agent of [finance, orders]) await agent.get('/api/admin/marketplace/brand-enquiries').expect(403);
  await visitor.get('/api/admin/marketplace/brand-enquiries').expect(401);
});

test('brands: checked details, no doubles', async () => {
  const address = '/api/admin/marketplace/brands';
  assert.match((await post(marketing, address, { ...brand, name: ' golden   OIL ' }).expect(409)).body.message, /already there/);
  await post(marketing, address, { ...brand, name: 'Other', email: 'x' }).expect(400);
  await post(marketing, address, { ...brand, name: 'Other', website: 'http://plain.test' }).expect(400);
  await post(finance, address, { ...brand, name: 'Other' }).expect(403);
  const changed = (await marketing.put(`${address}/${brandId}`).set(header).send({ ...brand, notes: 'Called back', status: 'suspended', createdBy: 'x@y.z' }).expect(200)).body.brand;
  assert.deepEqual([changed.notes, changed.status, changed.createdBy, changed.key], ['Called back', 'active', 'marketing@greenfarm.test', undefined], 'only the form’s fields are taken');
});

test('a campaign is checked before it is saved', async () => {
  for (const [bad, message] of [
    [{ places: [] }, /where the advert goes/], [{ places: ['checkout'] }, /where the advert goes/], [{ brand: 'x' }, /Choose the brand/], [{ days: 0 }, /1 to 366 days/],
    [{ days: 800 }, /1 to 366 days/], [{ start: '2026-02-31T08:00' }, /day and time/], [{ price: 0 }, /price must be/], [{ price: 10.555 }, /price must be/], [{ price: '500' }, /price must be/],
    [{ link: 'javascript:alert(1)' }, /https:\/\//], [{ link: '//evil.test' }, /https:\/\//], [{ link: 'http://plain.test' }, /https:\/\//], [{ link: 'https://user:pw@evil.test' }, /https:\/\//],
    [{ wideImage: 'http://x.test/a.jpg' }, /HTTPS/], [{ places: ['category'], category: 'nope' }, /category from the list/],
  ] as const) assert.match((await post(marketing, base, campaign(bad)).expect(400)).body.message, message, JSON.stringify(bad));
  const own = await make({ places: ['category', 'home-row'], category: 'oils', link: '/products', status: 'approved', payment: money(), approvedBy: 'me' });
  const saved = (await BrandCampaign.findById(own._id).lean())!;
  assert.deepEqual([saved.status, saved.payment, saved.approvedBy, saved.category, saved.places.join()], ['draft', undefined, '', 'oils', 'home-row,category'], 'status and payment never come from the form');
  assert.equal(saved.endsAt.toISOString(), `${at(10)}:00.000Z`, 'exactly eleven days');
});

test('only the Super Admin approves, and only a finished draft is sent', async () => {
  const { _id } = await make({ wideImage: '', link: '' });
  assert.match((await post(marketing, `${base}/${_id}/submit`).expect(400)).body.message, /Add the wide picture, the link first/);
  await post(admin, `${base}/${_id}/approve`).expect(409);
  await marketing.put(`${base}/${_id}`).set(header).send(campaign()).expect(200);
  assert.equal((await post(marketing, `${base}/${_id}/submit`).expect(200)).body.campaign.state, 'submitted');
  assert.equal(await Notification.countDocuments({ recipient: 'admin', title: 'An advert needs your approval' }), 1);
  await marketing.put(`${base}/${_id}`).set(header).send(campaign()).expect(409);
  assert.match((await post(marketing, `${base}/${_id}/approve`).expect(403)).body.message, /super admin/i);
  await post(marketing, `${base}/${_id}/send-back`, { reason: 'No thank you' }).expect(403);
  await post(admin, `${base}/${_id}/send-back`, { reason: 'no' }).expect(400);
  const back = (await post(admin, `${base}/${_id}/send-back`, { reason: 'The picture is blurred' }).expect(200)).body.campaign;
  assert.deepEqual([back.state, back.history.at(-1).note], ['draft', 'The picture is blurred']);
  await post(marketing, `${base}/${_id}/submit`).expect(200);
  assert.equal((await admin.get('/api/admin/overview/badges')).body.badges.brandAdverts.toApprove, 1);
  assert.equal((await marketing.get('/api/admin/overview/badges')).body.badges.brandAdverts.toApprove, 0, 'only the Super Admin has it to do');
  assert.equal((await post(admin, `${base}/${_id}/approve`).expect(200)).body.campaign.state, 'awaiting-payment');
  await post(admin, `${base}/${_id}/approve`).expect(409);
});

test('it runs only once Finance has confirmed exactly the agreed money', async () => {
  const _id = await approved({ name: 'Paid one' }), confirm = `${pay}/${_id}/confirm`;
  await post(marketing, confirm, money()).expect(403);
  for (const [bad, message] of [
    [{ amount: 499.99 }, /agreed price is GH₵500.00/], [{ amount: 600 }, /agreed price/], [{ reference: 'a' }, /at least 3/], [{ method: 'iou' }, /how the money came/], [{ receivedOn: onDay(2) }, /future/],
  ] as const) assert.match((await post(finance, confirm, money(bad)).expect(400)).body.message, message);
  const draft = await make({ name: 'Not approved' });
  await post(finance, `${pay}/${draft._id}/confirm`, money()).expect(409);
  const paid = (await post(finance, confirm, money({ reference: 'gcb  778812' })).expect(200)).body.campaign;
  assert.deepEqual([paid.state, paid.payment.reference, paid.payment.confirmedBy], ['running', 'GCB 778812', 'finance@greenfarm.test']);
  await post(finance, confirm, money()).expect(409);
  const second = await approved({ name: 'Same number' });
  assert.match((await post(finance, `${pay}/${second}/confirm`, money()).expect(409)).body.message, /already used/);
  // Finance's list holds what they need, not the brand's contact details or the campaign's history.
  const rows = (await finance.get(pay).expect(200)).body.campaigns as Record<string, unknown>[];
  assert.ok(rows.some((row) => row._id === _id) && !rows.some((row) => row._id === draft._id));
  assert.ok(!JSON.stringify(rows).includes(brand.email) && !JSON.stringify(rows).includes(brand.phone) && rows.every((row) => !('history' in row)));
  for (const agent of [marketing, orders]) await agent.get(pay).expect(403);
  // Undone by mistake: stops until it is paid again, and the number can be used again.
  await post(finance, `${pay}/${_id}/undo`, { reason: '' }).expect(400);
  assert.equal((await post(finance, `${pay}/${_id}/undo`, { reason: 'Wrong customer' }).expect(200)).body.campaign.state, 'awaiting-payment');
  assert.equal((await post(finance, `${pay}/${second}/confirm`, money()).expect(200)).body.campaign.state, 'running');
});

test('two confirmations with the same number at once: one wins', async () => {
  const [one, two] = [await approved({ name: 'Race one' }), await approved({ name: 'Race two' })];
  const answers = await Promise.all([one, two].map((id) => post(finance, `${pay}/${id}/confirm`, money({ reference: 'RACE 1' }))));
  assert.deepEqual(answers.map((answer) => answer.status).sort(), [200, 409]);
});

test('changing an approved advert needs approval again, and a paid price is fixed', async () => {
  const id = await approved({ name: 'Change me' });
  await post(finance, `${pay}/${id}/confirm`, money({ reference: 'CHANGE 1' })).expect(200);
  assert.equal(await stateOf(id), 'running');
  await marketing.put(`${base}/${id}`).set(header).send(campaign({ link: 'https://other.test' })).expect(409);
  await post(marketing, `${base}/${id}/reopen`).expect(200);
  assert.equal(await stateOf(id), 'draft', 'it stops at once');
  assert.match((await marketing.put(`${base}/${id}`).set(header).send(campaign({ price: 600 })).expect(409)).body.message, /already paid/);
  await marketing.put(`${base}/${id}`).set(header).send(campaign({ link: 'https://other.test' })).expect(200);
  await post(marketing, `${base}/${id}/submit`).expect(200);
  assert.equal((await post(admin, `${base}/${id}/approve`).expect(200)).body.campaign.state, 'running', 'the payment is still there');
});

test('pausing, suspending the brand and cancelling stop an advert', async () => {
  const id = await approved({ name: 'Stop me' });
  await post(finance, `${pay}/${id}/confirm`, money({ reference: 'STOP 1' })).expect(200);
  await post(marketing, `${base}/${id}/resume`).expect(409);
  assert.equal((await post(marketing, `${base}/${id}/pause`).expect(200)).body.campaign.state, 'paused');
  assert.equal((await post(marketing, `${base}/${id}/resume`).expect(200)).body.campaign.state, 'running');
  const status = (value: string) => marketing.patch(`/api/admin/marketplace/brands/${brandId}/status`).set(header).send({ status: value }).expect(200);
  await status('suspended');
  assert.equal(await stateOf(id), 'brand-suspended');
  await post(marketing, base, campaign()).expect(409);
  await status('active');
  assert.equal(await stateOf(id), 'running');
  await post(marketing, `${base}/${id}/cancel`, { reason: 'The brand asked' }).expect(200);
  assert.equal(await stateOf(id), 'cancelled');
  for (const step of ['reopen', 'resume', 'pause', 'submit']) await post(marketing, `${base}/${id}/${step}`).expect(409);
  assert.ok((await BrandCampaign.findById(id).lean())!.payment, 'the money stays on record');
});

test('late money starts the advert then, with all its days, but only once', async () => {
  await RateLimit.deleteMany({});
  const id = await approved({ name: 'Late', start: at(4), days: 3 });
  await BrandCampaign.updateOne({ _id: id }, { $set: { startsAt: new Date(`${at(-5)}:00Z`), endsAt: new Date(`${at(-2)}:00Z`) } });
  assert.equal(await stateOf(id), 'ended');
  await post(finance, `${pay}/${id}/confirm`, money({ reference: 'LATE 1' })).expect(200);
  const first = (await BrandCampaign.findById(id).lean())!;
  assert.ok(Math.abs(first.startsAt.getTime() - Date.now()) < 60_000 && first.endsAt.getTime() - first.startsAt.getTime() === 3 * DAY);
  await post(finance, `${pay}/${id}/undo`, { reason: 'Checked the wrong line' }).expect(200);
  await post(finance, `${pay}/${id}/confirm`, money({ reference: 'LATE 1' })).expect(200);
  assert.equal((await BrandCampaign.findById(id).lean())!.endsAt.getTime(), first.endsAt.getTime(), 'no extra days');
  assert.match((await post(marketing, `${base}/${id}/move`, { start: at(9) }).expect(409)).body.message, /already started/);
});

test('marketing moves the start of an approved advert; days, price and approval stay', async () => {
  const id = await approved({ name: 'Move me' });
  await post(marketing, `${base}/${id}/move`, { start: at(-1) }).expect(400);
  await post(finance, `${base}/${id}/move`, { start: at(9) }).expect(403);
  const moved = (await post(marketing, `${base}/${id}/move`, { start: at(9, '14:30') }).expect(200)).body.campaign;
  assert.deepEqual([moved.startsAt, moved.endsAt, moved.state, moved.price], [`${at(9, '14:30')}:00.000Z`, `${at(20, '14:30')}:00.000Z`, 'awaiting-payment', 500]);
  assert.equal((await post(finance, `${pay}/${id}/confirm`, money({ reference: 'MOVE 1' })).expect(200)).body.campaign.state, 'scheduled');
  const draft = await make();
  await post(marketing, `${base}/${draft._id}/move`, { start: at(9) }).expect(409);
});

test('a place takes only as many adverts at the same time as it has room for', async () => {
  await RateLimit.deleteMany({});
  await savePrices(admin, prices({}, places(10, 10, 2))).expect(200);
  const one = (changes: object) => ({ places: ['category'], start: at(30), days: 5, ...changes });
  const submit = async (changes: object) => { const { _id } = await make(one(changes)); return { _id, answer: await post(marketing, `${base}/${_id}/submit`) }; };
  const first = await submit({ category: 'oils' }), second = await submit({ category: 'oils', start: at(33) });
  assert.deepEqual([first.answer.status, second.answer.status], [200, 200]);
  assert.match((await submit({ category: 'oils', start: at(32) })).answer.body.message, /category pages place is full/);
  assert.equal((await submit({ category: 'rice', start: at(32) })).answer.status, 200, 'another category has its own room');
  assert.equal((await submit({ category: '', start: at(32) })).answer.status, 409, 'every category includes the full one');
  assert.equal((await submit({ category: 'oils', start: at(35), days: 3 })).answer.status, 200, 'starts the moment the first ends');
  await post(marketing, `${base}/${second._id}/cancel`, { reason: 'Room for others' }).expect(200);
  assert.equal((await submit({ category: 'oils', start: at(32) })).answer.status, 200, 'a cancelled one leaves its room');
  // The public page is told when a place is full, not by whom.
  await savePrices(admin, prices({}, places(1, 10, 10))).expect(200);
  const offered = (await visitor.get('/api/content/brand-options').expect(200)).body.packages as { key: string; full: object[] }[];
  const { full } = offered.find((entry) => entry.key === 'premium')!;
  assert.deepEqual([offered.find((entry) => entry.key === 'full')!.full, offered.find((entry) => entry.key === 'standard')!.full], [full, []], 'a package is full when one of its places is');
  assert.ok(full.length > 0 && full.every((span: object) => Object.keys(span).join() === 'from,to'));
  await savePrices(admin, prices()).expect(200);
  const span = (from: number, to: number) => ({ startsAt: new Date(from), endsAt: new Date(to) }), spans = (rows: ReturnType<typeof span>[], room: number) => fullTimes(rows, room).map(({ from, to }) => [from.getTime(), to.getTime()]);
  assert.deepEqual([spans([span(0, 10), span(5, 15)], 2), spans([span(0, 10), span(10, 20)], 2), spans([span(0, 10), span(10, 20)], 1), spans([], 1)], [[[5, 10]], [], [[0, 20]], []]);
});

test('the times start and stop an advert by themselves', () => {
  const now = new Date('2026-12-22T12:00:00Z'), row = { status: 'approved' as const, startsAt: new Date('2026-12-20T00:00:00Z'), endsAt: new Date('2026-12-25T23:59:59.999Z'), payment: {} };
  const when = (iso: string, change: object = {}, status = 'active') => campaignState({ ...row, ...change }, status, new Date(iso));
  assert.equal(campaignState(row, 'active', now), 'running');
  assert.deepEqual([when('2026-12-19T23:59:59Z'), when('2026-12-20T00:00:00Z'), when('2026-12-25T23:59:59Z'), when('2026-12-26T00:00:00Z')], ['scheduled', 'running', 'running', 'ended']);
  assert.deepEqual([when('2026-12-22T00:00:00Z', { payment: undefined }), when('2026-12-22T00:00:00Z', {}, 'suspended'), when('2026-12-26T00:00:00Z', { status: 'paused' }), when('2026-12-26T00:00:00Z', { status: 'submitted' })],
    ['awaiting-payment', 'brand-suspended', 'ended', 'ended']);
});

test('shoppers get only the adverts that run now, and only what the page draws', async () => {
  await BrandCampaign.deleteMany({});
  const pictures = async () => (await visitor.get('/api/content/brand-pictures').expect(200)).body.pictures as { id: string }[];
  const ids = async () => (await pictures()).map(({ id }) => id);
  const paid = async (reference: string, changes: object = {}) => { const id = await approved(changes); await post(finance, `${pay}/${id}/confirm`, money({ reference })).expect(200); return id; };
  await make(); await approved(); await paid('later', { start: at(3) });
  assert.deepEqual(await ids(), [], 'a draft, an unpaid one and one whose start has not come');
  const first = await paid('one', { places: ['home-banner', 'category'], category: 'oils' }), second = await paid('two');
  assert.deepEqual((await ids()).sort(), [first, second].sort());
  const answer = await visitor.get('/api/content/brand-pictures');
  assert.deepEqual(answer.body.pictures.find(({ id }: { id: string }) => id === first), {
    id: first, brand: brand.name, places: ['home-banner', 'category'], category: 'oils', wideImage: picture('wide'), phoneImage: picture('phone'), alt: 'Golden Oil, two litres for less', link: 'https://goldenoil.test/offer',
  });
  assert.equal(answer.headers['cdn-cache-control'], 'public, max-age=60, stale-while-revalidate=60');
  await post(marketing, `${base}/${first}/pause`).expect(200);
  assert.deepEqual(await ids(), [second], 'a paused one leaves');
  await post(marketing, `${base}/${first}/resume`).expect(200);
  await BrandCampaign.updateOne({ _id: second }, { $set: { startsAt: new Date(Date.now() - 2 * DAY), endsAt: new Date(Date.now() - 1000) } });
  assert.deepEqual(await ids(), [first], 'an ended one leaves by itself');
  await marketing.patch(`/api/admin/marketplace/brands/${brandId}/status`).set(header).send({ status: 'suspended' }).expect(200);
  assert.deepEqual(await ids(), [], 'a suspended brand shows nothing');
  await marketing.patch(`/api/admin/marketplace/brands/${brandId}/status`).set(header).send({ status: 'active' }).expect(200);
  assert.deepEqual(await ids(), [first]);
  await post(finance, `${pay}/${first}/undo`, { reason: 'Wrong payment' }).expect(200);
  assert.deepEqual(await ids(), [], 'without its money it stops');
});

test('views and clicks are daily totals, only for adverts that run, and nothing about the shopper', async () => {
  await BrandCampaign.deleteMany({});
  const id = await approved({ places: ['home-row', 'category'] });
  const phone = 'Mozilla/5.0 (Linux; Android 14) Chrome/140 Mobile';
  const tell = (what: string, place: unknown = 'home-row', campaign = id, agent = phone) => visitor.post(`/api/content/brand-pictures/${campaign}/${what}`).set(header).set('User-Agent', agent).send({ place });
  await tell('seen').expect(204);
  assert.equal(await BrandCount.countDocuments(), 0, 'not paid, so not running: the same answer, nothing counted');
  await post(finance, `${pay}/${id}/confirm`, money({ reference: 'counted' })).expect(200);

  // Twelve first views at once make one total, with none lost.
  await Promise.all(Array.from({ length: 11 }, () => countPicture(id, 'views', { place: 'home-row' }, phone)));
  await tell('seen').expect(204);
  await tell('opened').expect(204); await tell('seen', 'category').expect(204);
  for (const [place, campaign, agent] of [['home-banner'], ['home-row', id, 'Googlebot/2.1'], ['home-row', String(new mongoose.Types.ObjectId())]] as const) await tell('seen', place, campaign, agent).expect(204);
  for (const [place, campaign] of [['sidebar'], [{ $gt: '' }], ['home-row', 'nope']] as const) await tell('seen', place, campaign).expect(400);
  await visitor.post(`/api/content/brand-pictures/${id}/seen`).send({ place: 'home-row' }).expect(403);
  const rows = await BrandCount.find().sort({ place: 1 }).lean();
  assert.deepEqual(rows.map(({ place, views, clicks, day }) => [place, views, clicks, day.toISOString().slice(0, 10)]), [['category', 1, 0, onDay(0)], ['home-row', 12, 1, onDay(0)]]);
  assert.deepEqual(Object.keys(rows[0]!).sort(), ['_id', 'campaign', 'clicks', 'day', 'place', 'views'], 'totals only');

  const results = (await marketing.get(`${base}/${id}/results`).expect(200)).body;
  assert.deepEqual(results, { total: { views: 13, clicks: 1 }, days: [{ day: onDay(0), views: 13, clicks: 1 }], places: [{ place: 'home-row', views: 12, clicks: 1 }, { place: 'category', views: 1, clicks: 0 }] });
  const listed = (await marketing.get(base).expect(200)).body.campaigns[0];
  assert.deepEqual([listed.views, listed.clicks], [13, 1]);
  await finance.get(`${base}/${id}/results`).expect(403); await orders.get(`${base}/${id}/results`).expect(403); await visitor.get(`${base}/${id}/results`).expect(401);
  await marketing.get(`${base}/nope/results`).expect(404);

  // Just after the end it still counts, on the advert's last day; later, or paused, it doesn't.
  const { endsAt } = (await BrandCampaign.findById(id).lean())!;
  const midnight = new Date(Date.UTC(endsAt.getUTCFullYear(), endsAt.getUTCMonth(), endsAt.getUTCDate()));
  await BrandCampaign.updateOne({ _id: id }, { $set: { endsAt: midnight } });
  await countPicture(id, 'views', { place: 'home-row' }, phone, new Date(midnight.getTime() + 60_000));
  await countPicture(id, 'views', { place: 'home-row' }, phone, new Date(midnight.getTime() + 6 * 60_000));
  const last = await BrandCount.find({ campaign: id, day: { $gt: new Date(`${onDay(0)}T00:00:00Z`) } }).lean();
  assert.deepEqual(last.map(({ day, views }) => [day.getTime(), views]), [[midnight.getTime() - DAY, 1]]);
  await post(marketing, `${base}/${id}/pause`).expect(200);
  await tell('seen').expect(204);
  assert.equal((await marketing.get(`${base}/${id}/results`).expect(200)).body.total.views, 14);
});

test('nothing leaks into the other public lists, and every step is in the audit log', async () => {
  for (const address of ['/api/content', '/api/home/sponsored', '/api/content/promotions']) {
    const text = JSON.stringify((await visitor.get(address).expect(200)).body);
    assert.ok(!/golden\s?oil|ama@|0241234567/i.test(text), address);
  }
  const actions = new Set(await PlatformOperation.distinct('action', { action: /^brand-/ }));
  assert.deepEqual([...actions].sort(), ['brand-campaign-saved', 'brand-campaign-status', 'brand-enquiry-updated', 'brand-payment-confirmed', 'brand-payment-undone', 'brand-prices-saved', 'brand-saved', 'brand-status-changed']);
  const log = JSON.stringify(await PlatformOperation.find({ action: /^brand-/ }).lean());
  assert.ok(!log.includes(brand.phone) && !log.includes(brand.email), 'no contact details in the log');
  assert.equal(await Brand.countDocuments(), 1);
});
