/**
 * Seller Center Phase C: GreenFarm's review of guided applications, through the real API and a temporary MongoDB
 * replica set. Covers the admin's view of the application (documents listed without storage IDs), short-lived links
 * to private documents (manage permission only, each opening recorded), decision emails to the owner, and a rejected
 * owner updating and resubmitting the same application. Cloudinary and email are replaced by stand-ins.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Writable } from 'node:stream';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import cloudinary from '../config/cloudinary.js';
import { connectDatabase } from '../config/database.js';
import Notification from '../models/Notification.js';
import SellerApplicationDraft from '../models/SellerApplicationDraft.js';
import Vendor from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import VendorMembership from '../models/VendorMembership.js';
import type { OutgoingEmail } from '../services/smtp.js';
import { browser } from './agent.js';

const outbox: OutgoingEmail[] = [];
const email = { from: 'GreenFarm <sellers@greenfarm.test>', transport: { name: 'memory', send: async (message: OutgoingEmail) => { outbox.push(message); } } };
const rootLogin = { email: 'platform@example.test', password: 'Admin-phasec-123' };
const app = createApp({
  jwtSecret: randomBytes(48).toString('hex'), email, admin: rootLogin, authLimit: 1000, verifySignUps: false,
  origins: ['https://shop.greenfarm.test'], secureCookies: false, sameSite: 'lax',
});
const headers = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app);
const reader = browser(app);
const owner = browser(app);
const other = browser(app);
const pdf = Buffer.from('%PDF-1.7\n% test document\n');
const application = {
  businessName: 'Volta Greens', slug: 'volta-greens', businessCategory: 'Produce',
  description: 'Leafy greens and peppers grown near Ho.', businessPhone: '+233 24 123 4567', whatsapp: '0241234567',
  region: 'Volta', city: 'Ho', address: 'Plot 4, Bankoe Road', acceptTerms: true,
};
let db: MongoMemoryReplSet | undefined;
let ownerId: string;
let vendorId: string;

/** Stands in for Cloudinary: private uploads get an ID, signed links are recorded, deletions are listed. */
function fakeCloudinary(t: { mock: typeof test.mock }) {
  const deleted: string[] = [];
  const links: { publicId: string; format: string; options: Record<string, unknown> }[] = [];
  let count = 0;
  t.mock.method(cloudinary, 'config', () => ({ cloud_name: 'test-only' }));
  t.mock.method(cloudinary.uploader, 'upload_stream', (...args: unknown[]) => {
    const options = args[0] as Record<string, unknown>;
    const done = args.at(-1) as (error: null, result: { public_id: string; secure_url: string }) => void;
    const publicId = `${options.folder}/${options.public_id}-${++count}`;
    return new Writable({
      write(_chunk, _encoding, callback) { callback(); },
      final(callback) { done(null, { public_id: publicId, secure_url: `https://res.example.test/${publicId}` }); callback(); },
    });
  });
  t.mock.method(cloudinary.uploader, 'destroy', async (publicId: string) => { deleted.push(publicId); return { result: 'ok' }; });
  t.mock.method(cloudinary.utils, 'private_download_url', (publicId: string, format: string, options: Record<string, unknown>) => {
    links.push({ publicId, format, options });
    return `https://api.example.test/download?signed=${links.length}`;
  });
  return { deleted, links };
}
const until = async (check: () => boolean) => { for (let i = 0; i < 50 && !check(); i++) await new Promise((r) => setTimeout(r, 20)); };

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(db.getUri('greenfarm_seller_review'));
  await admin.post('/api/auth/admin/login').set(headers).send(rootLogin).expect(200);
  async function register(agent: typeof owner, name: string) {
    const { body } = await agent.post('/api/auth/register').set(headers)
      .send({ fullName: `${name} Mensah`, email: `${name}@example.test`, password: 'Test-phasec-123' }).expect(201);
    return body.user._id as string;
  }
  ownerId = await register(owner, 'kofi');
  await register(other, 'esi');
  // A platform operator who may read the registry but not manage it.
  const login = { email: 'reader@example.test', password: 'Temporary-reader-123' };
  await admin.post('/api/admin/administrators').set(headers)
    .send({ fullName: 'Registry Reader', email: login.email, temporaryPassword: login.password, permissions: ['vendors:read'] }).expect(201);
  await reader.post('/api/auth/admin/login').set(headers).send(login).expect(200);
  const chosen = 'Chosen-reader-password-123';
  await reader.patch('/api/admin/account/password').set(headers).send({ currentPassword: login.password, newPassword: chosen, confirmPassword: chosen }).expect(200);
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

test('admins see the whole application, and open private documents only through short, recorded links', async (t) => {
  const cloud = fakeCloudinary(t);
  await owner.post('/api/vendors/application/documents?kind=ghana-card').set(headers)
    .attach('document', pdf, { filename: 'card.pdf', contentType: 'application/pdf' }).expect(201);
  vendorId = (await Vendor.findOne({ slug: (await owner.post('/api/vendors/apply').set(headers).send(application).expect(201)).body.vendor.slug }).lean())!._id.toString();

  const detail = (await admin.get(`/api/admin/vendors/${vendorId}`).expect(200)).body;
  assert.equal(detail.vendor.description, application.description);
  assert.equal(detail.administration.region, 'Volta');
  assert.equal(detail.administration.address, 'Plot 4, Bankoe Road');
  assert.equal(detail.administration.whatsapp, '0241234567');
  assert.ok(detail.administration.termsAcceptedAt);
  assert.equal(detail.administration.documents.length, 1);
  assert.deepEqual(Object.keys(detail.administration.documents[0]).sort(), ['bytes', 'format', 'kind', 'name', 'uploadedAt']);
  assert.ok(!JSON.stringify(detail).includes('seller-applications'), 'no storage ID reaches the browser');

  const documentPath = `/api/admin/vendors/${vendorId}/documents/ghana-card`;
  await owner.get(documentPath).expect(401);
  await reader.get(documentPath).expect(403);
  await admin.get(`/api/admin/vendors/${vendorId}/documents/business-certificate`).expect(404);
  await admin.get(`/api/admin/vendors/${vendorId}/documents/passport`).expect(400);
  const link = (await admin.get(documentPath).expect(200)).body;
  assert.match(link.url, /^https:\/\/api\.example\.test\//);
  const expiresIn = new Date(link.expiresAt).getTime() - Date.now();
  assert.ok(expiresIn > 0 && expiresIn <= 5 * 60 * 1000, 'the link works for five minutes at most');
  assert.equal(cloud.links[0]!.options.type, 'authenticated');
  assert.equal(cloud.links[0]!.format, 'pdf');
  const viewed = await VendorActivity.findOne({ vendorId, action: 'platform-document-viewed' }).lean();
  assert.equal(viewed?.actor, rootLogin.email);
  assert.equal(viewed?.documentKind, 'ghana-card');
});

test('document links need file storage to be configured', async () => {
  await admin.get(`/api/admin/vendors/${vendorId}/documents/ghana-card`).expect(503);
});

test('the owner is emailed about a rejection with the note and a link to update the application', async () => {
  outbox.length = 0;
  const statusPath = `/api/admin/vendors/${vendorId}/status`;
  await admin.patch(statusPath).set(headers).send({ status: 'rejected', reason: 'Please add a clearer <b>shop</b> address' }).expect(200);
  await until(() => outbox.length > 0);
  assert.equal(outbox.length, 1);
  const message = outbox[0]!;
  assert.equal(message.to, 'kofi@example.test');
  assert.match(message.subject, /Volta Greens/);
  assert.match(message.text, /Note from GreenFarm: Please add a clearer <b>shop<\/b> address/);
  assert.match(message.text, /https:\/\/shop\.greenfarm\.test\/sell\/apply/);
  assert.ok(message.html.includes('&lt;b&gt;shop&lt;/b&gt;'), 'the note is escaped in the HTML version');
  const notice = await Notification.findOne({ recipient: ownerId, type: 'vendor-application' }).sort({ _id: -1 }).lean();
  assert.equal(notice?.link, '/sell/status');
  assert.match(notice?.message ?? '', /Please add a clearer/);
});

test('a rejected owner updates and resubmits the same application', async (t) => {
  const cloud = fakeCloudinary(t);
  const before = await Vendor.findById(vendorId).select('+administration').lean();
  const firstCard = before!.administration!.documents![0]!.publicId;

  // Someone else can't resubmit it.
  const otherView = (await other.get('/api/vendors/application/draft').expect(200)).body;
  assert.equal(otherView.application, null);

  const opened = (await owner.get('/api/vendors/application/draft').expect(200)).body;
  assert.deepEqual(opened.application, {
    slug: 'volta-greens', name: 'Volta Greens', status: 'rejected', reviewReason: 'Please add a clearer <b>shop</b> address', canResubmit: true,
  });
  assert.equal(opened.draft.step, 2);
  assert.equal(opened.draft.data.businessName, 'Volta Greens');
  assert.equal(opened.draft.data.city, 'Ho');
  assert.equal(opened.draft.data.businessPhone, application.businessPhone);
  assert.deepEqual(opened.draft.documents.map((item: { kind: string }) => item.kind), ['ghana-card']);
  // Its own address is still available to it, and to nobody else.
  assert.equal((await owner.get('/api/vendors/application/slug?slug=volta-greens').expect(200)).body.available, true);
  assert.equal((await other.get('/api/vendors/application/slug?slug=volta-greens').expect(200)).body.available, false);

  // Replacing the submitted card in the draft keeps the stored original until the resubmission replaces it.
  await owner.post('/api/vendors/application/documents?kind=ghana-card').set(headers)
    .attach('document', pdf, { filename: 'new-card.pdf', contentType: 'application/pdf' }).expect(201);
  assert.deepEqual(cloud.deleted, []);
  await owner.put('/api/vendors/application/draft').set(headers).send({ ...application, step: 5, address: '12 Hospital Road, Bankoe' }).expect(200);

  const resubmitted = await owner.post('/api/vendors/apply').set(headers).send({ ...application, address: '12 Hospital Road, Bankoe', businessName: 'Volta Greens Farm' }).expect(200);
  assert.deepEqual(resubmitted.body.vendor, { slug: 'volta-greens', name: 'Volta Greens Farm', status: 'pending' });
  const vendor = await Vendor.findById(vendorId).select('+administration +reviewReason +registrationEmail').lean();
  assert.equal(vendor?.status, 'pending');
  assert.equal(vendor?.reviewReason, undefined);
  assert.equal(vendor?.registrationEmail, 'kofi@example.test');
  assert.equal(vendor?.administration?.email, 'kofi@example.test', 'the registry contact is kept');
  assert.equal(vendor?.administration?.address, '12 Hospital Road, Bankoe');
  assert.equal(vendor?.administration?.documents?.length, 1);
  assert.notEqual(vendor?.administration?.documents?.[0]?.publicId, firstCard);
  assert.equal(await Vendor.countDocuments({ ownerId }), 1, 'the same business, not a second one');
  assert.equal(await VendorMembership.countDocuments({ userId: ownerId, role: 'owner' }), 1);
  assert.equal(await SellerApplicationDraft.countDocuments({ userId: ownerId }), 0);
  assert.equal(await VendorActivity.countDocuments({ vendorId, action: 'resubmitted' }), 1);
  assert.equal(await Notification.countDocuments({ recipient: 'admin', title: 'Seller application resubmitted' }), 1);
  await until(() => cloud.deleted.length > 0);
  assert.deepEqual(cloud.deleted, [firstCard], 'the replaced original is deleted after the resubmission');

  // Pending again: no more changes until GreenFarm decides.
  const after = (await owner.get('/api/vendors/application/draft').expect(200)).body;
  assert.equal(after.draft, null);
  assert.equal(after.application.canResubmit, false);
  await owner.put('/api/vendors/application/draft').set(headers).send({ businessName: 'Again' }).expect(409);
  await owner.post('/api/vendors/apply').set(headers).send(application).expect(409);
});

test('approval, suspension and reinstatement each email the owner', async () => {
  const statusPath = `/api/admin/vendors/${vendorId}/status`;
  outbox.length = 0;
  await admin.patch(statusPath).set(headers).send({ status: 'approved' }).expect(200);
  await until(() => outbox.length > 0);
  assert.match(outbox[0]!.subject, /approved/);
  assert.match(outbox[0]!.text, /https:\/\/shop\.greenfarm\.test\/seller\/volta-greens/);
  await admin.patch(statusPath).set(headers).send({ status: 'suspended', reason: 'Checking complaints' }).expect(200);
  await admin.patch(statusPath).set(headers).send({ status: 'approved' }).expect(200);
  await until(() => outbox.length >= 3);
  assert.deepEqual(outbox.map((message) => message.subject.match(/approved|suspended|again/)?.[0]), ['approved', 'suspended', 'again']);
});

test('the status page shows where the application stands and its whole history, to its owner only', async () => {
  await browser(app).get('/api/vendors/application/status').expect(401);
  const { application, draft } = (await owner.get('/api/vendors/application/status').expect(200)).body;
  assert.equal(draft, null);
  assert.equal(application.status, 'approved');
  assert.equal(application.operationalStatus, 'active');
  assert.equal(application.canResubmit, false);
  assert.ok(application.submittedAt);
  assert.deepEqual(application.history.map((item: { event: string }) => item.event),
    ['submitted', 'rejected', 'resubmitted', 'approved', 'suspended', 'reinstated']);
  assert.ok(application.history.every((item: { at: string }) => !Number.isNaN(Date.parse(item.at))));

  // Someone without an application sees their unfinished draft, if any.
  assert.deepEqual((await other.get('/api/vendors/application/status').expect(200)).body, { application: null, draft: null });
  await other.put('/api/vendors/application/draft').set(headers).send({ step: 3, businessName: 'Esi Fruits' }).expect(200);
  const unfinished = (await other.get('/api/vendors/application/status').expect(200)).body;
  assert.equal(unfinished.application, null);
  assert.equal(unfinished.draft.step, 3);
  assert.ok(unfinished.draft.expiresAt);
});
