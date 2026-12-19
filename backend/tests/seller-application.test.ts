/**
 * Seller onboarding redesign, the applicant's side, through the real API and a temporary MongoDB replica set.
 * Covers saving step by step (draft and complete checks, only the section's own fields, owner-only), the business
 * type rules, categories from the category system, identity documents in private storage, the logo and the optional
 * cover picture (5 MB), server-side completeness, submission (reference, shop address claim, admin notice, no second
 * submission, no edits afterwards), the shop address check, older drafts carried over, and discarding a draft.
 * Email delivery is off in this file, so the email confirmation step is not required (see seller-review.test.ts).
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { SELLER_AGREEMENTS, agreementKeys } from '../config/sellerAgreements.js';
import Category from '../models/Category.js';
import Notification from '../models/Notification.js';
import SellerApplication from '../models/SellerApplication.js';
import SellerApplicationDraft from '../models/SellerApplicationDraft.js';
import { freeSlugLike, newReference } from '../controllers/sellerApplicationController.js';
import { browser } from './agent.js';
import { fakeCloudinary, fillApplication, headers, pdf, png, save, sectionData } from './sellerApplicationKit.js';

const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, authLimit: 1000, admin: { email: 'platform@example.test', password: 'Admin-onboard-123' } });
const applicant = browser(app);
const other = browser(app);
const third = browser(app);
const visitor = browser(app);
let db: MongoMemoryReplSet | undefined;
let applicantId: string;
let thirdId: string;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(db.getUri('greenfarm_seller_application'));
  await Category.create([{ name: 'Fruit', slug: 'fruit' }, { name: 'Vegetables', slug: 'vegetables' }, { name: 'Retired', slug: 'retired', isActive: false }]);
  async function register(agent: typeof applicant, name: string) {
    const { body } = await agent.post('/api/auth/register').set(headers)
      .send({ fullName: `${name} Account`, email: `${name}@example.test`, password: 'Test-onboard-123' }).expect(201);
    return body.user._id as string;
  }
  applicantId = await register(applicant, 'applicant');
  await register(other, 'other');
  thirdId = await register(third, 'third');
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

test('the agreements are public, and a new account has no application yet', async () => {
  const { body } = await visitor.get('/api/vendors/application/agreements').expect(200);
  assert.equal(body.agreements.length, SELLER_AGREEMENTS.length);
  assert.ok(body.agreements.every((item: { key: string; version: string; points: string[] }) => item.key && item.version && item.points.length));
  await visitor.get('/api/vendors/application').expect(401);
  assert.deepEqual((await applicant.get('/api/vendors/application').expect(200)).body, { application: null, legacy: null, canStart: true });
});

test('steps save only their own fields: draft checks lengths, Continue checks every rule', async () => {
  const data = sectionData();
  await applicant.put('/api/vendors/application/sections/payments').set(headers).send({ data: {} }).expect(404);
  await applicant.put('/api/vendors/application/sections/account').set(headers).send({ data: {}, step: 9 }).expect(400);
  // Save and exit: a half-typed phone number is fine; unknown fields (status, owner) are ignored.
  const draft = (await applicant.put('/api/vendors/application/sections/account').set(headers)
    .send({ data: { fullName: 'Ama', phone: '024', status: 'approved', userId: new mongoose.Types.ObjectId() }, complete: false, step: 2 }).expect(200)).body.application;
  assert.equal(draft.status, 'draft');
  assert.equal(draft.step, 2);
  assert.equal(draft.account.phone, '024');
  assert.equal(draft.sections.account.complete, false);
  // Continue: the same phone number is refused.
  assert.match((await save(applicant, 'account', { fullName: 'Ama Mensah', phone: '024' }).expect(400)).body.message, /phone/i);
  await save(applicant, 'account', data.account).expect(200);
  await save(applicant, 'business', { ...data.business, name: 'x'.repeat(121) }, false).expect(400);
  await save(applicant, 'location', data.location).expect(200);
  // Saving the business step leaves the location step as it was.
  const after = (await save(applicant, 'business', { name: 'Volta' }, false).expect(200)).body.application;
  assert.equal(after.location.city, 'Ho');
  assert.equal(after.location.digitalAddress, 'VH-0123-4567');
  assert.equal(after.business.name, 'Volta');
  assert.equal(after.nextStep, 2);
  // Another account sees nothing of it.
  assert.equal((await other.get('/api/vendors/application').expect(200)).body.application, null);
  const stored = await SellerApplication.findOne({ userId: applicantId }).lean();
  assert.equal(stored?.status, 'draft');
  assert.ok(stored?.expiresAt);
});

test('business type rules, registration details and categories from the category system', async () => {
  const { business } = sectionData();
  assert.match((await save(applicant, 'business', { ...business, type: 'registered_company', registrationStatus: 'in_progress' }).expect(400)).body.message, /registered company/i);
  assert.match((await save(applicant, 'business', { ...business, registrationNumber: '' }).expect(400)).body.message, /registration number/i);
  assert.match((await save(applicant, 'business', { ...business, type: 'partnership', memberCount: 1 }).expect(400)).body.message, /partners/i);
  assert.match((await save(applicant, 'business', { ...business, tin: '12345' }).expect(400)).body.message, /TIN/);
  assert.match((await save(applicant, 'business', { ...business, description: 'Too short' }).expect(400)).body.message, /20 characters/);
  await save(applicant, 'business', { ...business, slug: 'Bad Slug' }).expect(400);
  const saved = (await save(applicant, 'business', { ...business, type: 'cooperative', memberCount: 12, registrationStatus: 'not_registered', registrationNumber: 'ignored' }).expect(200)).body.application;
  assert.equal(saved.business.memberCount, 12);
  assert.equal(saved.business.registrationNumber, '');
  await save(applicant, 'business', business).expect(200);

  await save(applicant, 'categories', { primary: 'retired' }).expect(400);
  await save(applicant, 'categories', { primary: 'fruit', additional: ['no-such-category'] }).expect(400);
  await save(applicant, 'categories', { primary: 'fruit', additional: Array.from({ length: 11 }, (_, i) => `c${i}`) }).expect(400);
  const categories = (await save(applicant, 'categories', { primary: 'fruit', additional: ['vegetables', 'fruit', 'vegetables'] }).expect(200)).body.application.categories;
  assert.deepEqual(categories.additional, ['vegetables']);
  assert.equal(categories.names.fruit, 'Fruit');
});

test('identity documents are checked, stored privately and replaced; ID numbers must match their type', async (t) => {
  const storage = fakeCloudinary(t);
  const { verification } = sectionData();
  assert.match((await save(applicant, 'verification', { ...verification, idNumber: '12345' }).expect(400)).body.message, /GHA-123456789-0/);
  await save(applicant, 'verification', { ...verification, idType: 'passport', idNumber: 'G1234567' }).expect(200);
  await save(applicant, 'verification', verification).expect(200);

  const upload = (kind: string, file: Buffer, name: string, type: string) =>
    applicant.post(`/api/vendors/application/documents?kind=${kind}`).set(headers).attach('document', file, { filename: name, contentType: type });
  await upload('selfie', png, 'id.png', 'image/png').expect(400);
  await upload('id-front', Buffer.from('not really a png'), 'id.png', 'image/png').expect(400);
  // Documents: at most 10 MB (config/uploadPolicies.ts).
  await upload('id-front', Buffer.concat([pdf, Buffer.alloc(10 * 1024 * 1024)]), 'big.pdf', 'application/pdf').expect(413);
  const first = (await upload('id-front', png, 'front.png', 'image/png').expect(201)).body;
  // check: the malware scan state; without a scanner the document waits privately for one.
  assert.deepEqual(Object.keys(first.document).sort(), ['bytes', 'check', 'format', 'kind', 'name', 'uploadedAt']);
  assert.equal(first.document.check, 'pending');
  assert.equal(storage.uploads[0]!.type, 'authenticated');
  assert.equal(storage.uploads[0]!.folder, `greenfarm/seller-applications/${applicantId}/documents`);
  await upload('id-front', pdf, 'front.pdf', 'application/pdf').expect(201);
  await upload('business-certificate', pdf, 'certificate.pdf', 'application/pdf').expect(201);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(storage.deleted.length, 1, 'the replaced ID is deleted from storage');
  const view = (await applicant.get('/api/vendors/application').expect(200)).body.application;
  assert.deepEqual(view.verification.documents.map((item: { kind: string }) => item.kind).sort(), ['business-certificate', 'id-front']);
  assert.ok(!JSON.stringify(view).includes('seller-applications/'), 'no storage IDs or links reach the browser');
  await applicant.delete('/api/vendors/application/documents/business-certificate').set(headers).expect(200);
});

test('the logo and the optional cover picture are uploaded, replaced and removed', async (t) => {
  const storage = fakeCloudinary(t);
  const image = (field: string, file: Buffer, type = 'image/png') =>
    applicant.post(`/api/vendors/application/${field}`).set(headers).attach('image', file, { filename: `${field}.png`, contentType: type });
  await image('cover', Buffer.from('plain text'), 'text/plain').expect(400);
  // Cover pictures: at most 8 MB (config/uploadPolicies.ts).
  const big = Buffer.concat([png, Buffer.alloc(8 * 1024 * 1024)]);
  assert.match((await image('cover', big).expect(413)).body.message, /maximum allowed upload size/);
  const cover = (await image('cover', png).expect(201)).body.application;
  assert.match(cover.business.cover, /^https:\/\//);
  assert.equal(cover.sections.business.complete, true, 'pictures are optional');
  await image('logo', png).expect(201);
  await image('logo', png).expect(201);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(storage.deleted.length, 1, 'the replaced logo is deleted');
  const removed = (await applicant.delete('/api/vendors/application/cover').set(headers).expect(200)).body.application;
  assert.equal(removed.business.cover, null);
  const stored = await SellerApplication.findOne({ userId: applicantId }).lean();
  assert.ok(stored?.business?.logo?.publicId, 'the logo keeps its storage ID');
});

test('submitting runs every check on the server, then happens once and locks the application', async (t) => {
  fakeCloudinary(t);
  const incomplete = (await applicant.post('/api/vendors/application/submit').set(headers).expect(400)).body;
  assert.equal(incomplete.sections.agreements, 'Read and accept every agreement');
  assert.equal(incomplete.sections.business, null);
  await save(applicant, 'agreements', { accepted: agreementKeys.slice(1) }).expect(400);
  const partial = (await save(applicant, 'agreements', { accepted: agreementKeys.slice(1) }, false).expect(200)).body.application;
  assert.equal(partial.sections.agreements.complete, false);
  const ready = (await save(applicant, 'agreements', { accepted: agreementKeys }).expect(200)).body.application;
  assert.equal(ready.nextStep, 7);
  assert.ok(Object.values(ready.sections).every((section) => (section as { complete: boolean }).complete));

  const attempts = await Promise.all([1, 2].map(() => applicant.post('/api/vendors/application/submit').set(headers)));
  assert.deepEqual(attempts.map((response) => response.status).sort(), [200, 409]);
  const submitted = attempts.find((response) => response.status === 200)!.body;
  assert.match(submitted.message, /^Thank you for applying to become a GreenFarm seller/);
  assert.equal(submitted.application.status, 'pending');
  assert.match(submitted.application.reference, /^GFS-\d{4}-[A-Z2-9]{6}$/);
  assert.deepEqual(submitted.application.editableSections, []);
  const stored = await SellerApplication.findOne({ userId: applicantId }).lean();
  assert.equal(stored?.slugClaim, 'volta-greens');
  assert.equal(stored?.expiresAt, undefined);
  assert.deepEqual(stored?.agreements?.map((item) => item.key), agreementKeys);
  assert.equal(await Notification.countDocuments({ recipient: 'admin', type: 'vendor-application' }), 1);
  await applicant.post('/api/vendors/application/submit').set(headers).expect(409);
  await save(applicant, 'business', sectionData().business).expect(409);
  await applicant.delete('/api/vendors/application').set(headers).expect(409);
});

test('a shop address held by a waiting application can\u2019t be used by anyone else', async () => {
  const check = (await other.get('/api/vendors/application/slug?slug=volta-greens').expect(200)).body;
  assert.equal(check.available, false);
  assert.equal(check.suggestion, 'volta-greens-2', 'a taken address comes with a free one like it');
  assert.equal((await other.get('/api/vendors/application/slug?slug=volta-greens-2').expect(200)).body.available, true);
  const long = 'a'.repeat(60);
  assert.equal(await freeSlugLike(long), `${'a'.repeat(58)}-2`, 'the suggestion stays within 60 characters');
  assert.equal((await other.get('/api/vendors/application/slug?slug=Not%20valid').expect(200)).body.available, false);
  assert.equal((await other.get('/api/vendors/application/slug?slug=greenfarm').expect(200)).body.available, false);
  assert.equal((await other.get('/api/vendors/application/slug?slug=volta-greens-two').expect(200)).body.available, true);
  await save(other, 'business', sectionData().business).expect(409);
});

test('an unfinished draft from the previous form is carried over, and a draft can be discarded', async () => {
  await SellerApplicationDraft.create({
    userId: thirdId, step: 3, expiresAt: new Date(Date.now() + 86400000),
    data: { businessName: 'Old Form Farm', slug: 'old-form-farm', description: 'Saved before the redesign', region: 'Central', city: 'Cape Coast', businessPhone: '0201234567' },
  });
  const carried = (await third.get('/api/vendors/application').expect(200)).body.application;
  assert.equal(carried.business.name, 'Old Form Farm');
  assert.equal(carried.location.city, 'Cape Coast');
  assert.equal(carried.location.businessEmail, 'third@example.test');
  assert.equal(await SellerApplicationDraft.countDocuments({ userId: thirdId }), 0);
  await third.delete('/api/vendors/application').set(headers).expect(200);
  assert.equal((await third.get('/api/vendors/application').expect(200)).body.application, null);
});

test('the kit fills a whole application in order', async (t) => {
  fakeCloudinary(t);
  const view = await fillApplication(other, sectionData('Esi Farm', 'esi-farm'));
  assert.equal(view.nextStep, 7);
});

test('application references are readable, random and unrelated to each other', () => {
  const references = Array.from({ length: 200 }, () => newReference(new Date('2026-12-19T00:00:00Z')));
  for (const reference of references) assert.match(reference, /^GFS-2026-[A-HJ-NP-Z2-9]{6}$/, 'no 0, O, 1 or I');
  assert.equal(new Set(references).size, references.length);
  // Consecutive references share no long common prefix (the old generator only varied the last characters).
  const similar = references.slice(1).filter((reference, index) => reference.slice(0, 13) === references[index]!.slice(0, 13)).length;
  assert.ok(similar < 5, `${similar} consecutive references shared their first four characters`);
});
