/**
 * Seller onboarding redesign, GreenFarm's side, through the real API and a temporary MongoDB replica set.
 * Covers the email confirmation step for older accounts, the admin queue (counts, search, filters, sorting, no drafts,
 * read-only operators see masked ID numbers and no actions), short-lived recorded links to private documents,
 * starting a review, requesting changes (only flagged sections become editable, emails name them, resubmission
 * returns to pending), rejection with a required reason, reopening, and approval: one transaction that creates the
 * vendor and owner membership, is idempotent and safe under concurrency, rolls back completely on failure, emails
 * "Your GreenFarm Seller Application Has Been Approved" afterwards and gives immediate dashboard access.
 * Cloudinary and email are replaced by stand-ins.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import cloudinary from '../config/cloudinary.js';
import { connectDatabase } from '../config/database.js';
import { SELLER_AGREEMENTS } from '../config/sellerAgreements.js';
import Category from '../models/Category.js';
import Notification from '../models/Notification.js';
import SellerApplication from '../models/SellerApplication.js';
import UploadedFile from '../models/UploadedFile.js';
import User from '../models/User.js';
import Vendor from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import VendorMembership from '../models/VendorMembership.js';
import type { OutgoingEmail } from '../services/smtp.js';
import { browser } from './agent.js';
import { fakeCloudinary, fillApplication, headers, png, save, sectionData } from './sellerApplicationKit.js';

const outbox: OutgoingEmail[] = [];
const email = { from: 'GreenFarm <sellers@greenfarm.test>', transport: { name: 'memory', send: async (message: OutgoingEmail) => { outbox.push(message); } } };
const rootLogin = { email: 'platform@example.test', password: 'Admin-review-123' };
const app = createApp({
  jwtSecret: randomBytes(48).toString('hex'), email, admin: rootLogin, authLimit: 1000, verifySignUps: false,
  origins: ['https://shop.greenfarm.test'], secureCookies: false, sameSite: 'lax',
});
const admin = browser(app);
const reader = browser(app);
const kofi = browser(app);
const esi = browser(app);
const yaw = browser(app);
let db: MongoMemoryReplSet | undefined;
const ids = { kofi: '', esi: '', yaw: '', kofiApplication: '', esiApplication: '' };
const until = async (check: () => boolean) => { for (let i = 0; i < 50 && !check(); i++) await new Promise((r) => setTimeout(r, 20)); };
const lastCode = (to: string) => outbox.filter((message) => message.to === to && /verification code/.test(message.subject)).at(-1)!.subject.slice(0, 6);
const route = (id: string, action = '') => `/api/admin/seller-applications/${id}${action ? `/${action}` : ''}`;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(db.getUri('greenfarm_seller_review'));
  await Category.create([{ name: 'Fruit', slug: 'fruit' }, { name: 'Vegetables', slug: 'vegetables' }]);
  await admin.post('/api/auth/admin/login').set(headers).send(rootLogin).expect(200);
  for (const [agent, name] of [[kofi, 'kofi'], [esi, 'esi'], [yaw, 'yaw']] as const) {
    const { body } = await agent.post('/api/auth/register').set(headers)
      .send({ fullName: `${name} Mensah`, email: `${name}@example.test`, password: 'Test-review-123' }).expect(201);
    ids[name] = body.user._id;
  }
  // A platform operator who may read applications but not decide them.
  const login = { email: 'reader@example.test', password: 'Temporary-reader-123' };
  await admin.post('/api/admin/administrators').set(headers)
    .send({ fullName: 'Registry Reader', email: login.email, temporaryPassword: login.password, permissions: ['vendors:read'] }).expect(201);
  await reader.post('/api/auth/admin/login').set(headers).send(login).expect(200);
  const chosen = 'Chosen-reader-password-123';
  await reader.patch('/api/admin/account/password').set(headers).send({ currentPassword: login.password, newPassword: chosen, confirmPassword: chosen }).expect(200);
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

/** Confirms the applicant's email with the emailed code (accounts here were created without a sign-up code). */
async function confirmEmail(agent: typeof kofi, address: string) {
  await agent.post('/api/vendors/application/email-code').set(headers).expect(200);
  await agent.post('/api/vendors/application/verify-email').set(headers).send({ code: lastCode(address) }).expect(200);
}

test('an account without a confirmed email confirms it with a code before continuing', async () => {
  const { account } = sectionData();
  const first = (await save(kofi, 'account', account, false).expect(200)).body.application;
  assert.equal(first.account.emailVerificationRequired, true);
  assert.equal(first.account.emailVerified, false);
  assert.match((await save(kofi, 'account', account).expect(400)).body.message, /Confirm your email/);
  await kofi.post('/api/vendors/application/verify-email').set(headers).send({ code: '123456' }).expect(400);
  await kofi.post('/api/vendors/application/email-code').set(headers).expect(200);
  await kofi.post('/api/vendors/application/email-code').set(headers).expect(429);
  const code = lastCode('kofi@example.test');
  const wrong = code === '000000' ? '111111' : '000000';
  assert.match((await kofi.post('/api/vendors/application/verify-email').set(headers).send({ code: wrong }).expect(400)).body.message, /4 tries left/);
  const verified = (await kofi.post('/api/vendors/application/verify-email').set(headers).send({ code }).expect(200)).body.application;
  assert.equal(verified.account.emailVerified, true);
  assert.ok((await User.findById(ids.kofi).lean())?.emailVerifiedAt);
  await save(kofi, 'account', account).expect(200);
  // Asking again once verified sends nothing.
  const sent = outbox.length;
  assert.equal((await kofi.post('/api/vendors/application/email-code').set(headers).expect(200)).body.verified, true);
  assert.equal(outbox.length, sent);
});

test('the queue lists submitted applications only, with counts, search, sorting and masked IDs for readers', async (t) => {
  fakeCloudinary(t);
  await fillApplication(kofi, sectionData('Volta Greens', 'volta-greens'));
  await kofi.post('/api/vendors/application/submit').set(headers).expect(200);
  await until(() => outbox.some((message) => /We received your GreenFarm seller application/.test(message.subject)));
  const received = outbox.find((message) => /We received your GreenFarm seller application/.test(message.subject))!;
  assert.equal(received.to, 'kofi@example.test');
  assert.match(received.text, /Thank you for applying to become a GreenFarm seller/);
  assert.match(received.text, /https:\/\/shop\.greenfarm\.test\/sell\/status/);
  await confirmEmail(esi, 'esi@example.test');
  await fillApplication(esi, sectionData('Esi Orchards', 'esi-orchards'));
  await esi.post('/api/vendors/application/submit').set(headers).expect(200);
  await confirmEmail(yaw, 'yaw@example.test'); // yaw keeps a draft

  await esi.get('/api/admin/seller-applications').expect(401);
  const all = (await admin.get('/api/admin/seller-applications').expect(200)).body;
  assert.equal(all.total, 2);
  assert.deepEqual(all.counts, { pending: 2, under_review: 0, changes_requested: 0, approved: 0, rejected: 0, total: 2 });
  assert.equal(all.applications[0].businessName, 'Esi Orchards', 'newest first');
  const oldest = (await admin.get('/api/admin/seller-applications?sort=oldest').expect(200)).body;
  assert.equal(oldest.applications[0].businessName, 'Volta Greens');
  const search = (await admin.get('/api/admin/seller-applications?q=volta').expect(200)).body;
  assert.deepEqual(search.applications.map((row: { businessName: string }) => row.businessName), ['Volta Greens']);
  const byReference = (await admin.get(`/api/admin/seller-applications?q=${search.applications[0].reference}`).expect(200)).body;
  assert.equal(byReference.total, 1);
  await admin.get('/api/admin/seller-applications?status=draft').expect(400);
  ids.kofiApplication = search.applications[0]._id;
  ids.esiApplication = all.applications[0]._id;
  const draftId = String((await SellerApplication.findOne({ userId: ids.yaw }).lean())!._id);
  await admin.get(route(draftId)).expect(404);

  const full = (await admin.get(route(ids.kofiApplication)).expect(200)).body.application;
  assert.equal(full.verification.idNumber, 'GHA-123456789-0');
  assert.deepEqual(full.actions, ['start-review', 'approve', 'request-changes', 'reject']);
  assert.ok(Object.values(full.sections).every((section) => (section as { complete: boolean }).complete));
  assert.equal(full.agreements.length, SELLER_AGREEMENTS.length);
  assert.ok(!JSON.stringify(full).includes('documents/id-front-'), 'no storage IDs');
  const masked = (await reader.get(route(ids.kofiApplication)).expect(200)).body.application;
  assert.equal(masked.verification.idNumber, `${'•'.repeat(11)}89-0`);
  assert.deepEqual(masked.actions, []);
  await reader.post(route(ids.kofiApplication, 'start-review')).set(headers).expect(403);
});

test('private documents open only through short links for managers, and every opening is recorded', async (t) => {
  fakeCloudinary(t);
  t.mock.method(cloudinary.utils, 'private_download_url', () => 'https://api.example.test/download?signed=1');
  await reader.get(route(ids.kofiApplication, 'documents/id-front')).expect(403);
  await admin.get(route(ids.kofiApplication, 'documents/business-certificate')).expect(404);
  // Without a scanner the document waits for a malware scan: opening it then needs a confirmation (upload-security tests).
  assert.equal((await admin.get(route(ids.kofiApplication, 'documents/id-front')).expect(409)).body.scan, 'pending');
  await UploadedFile.updateMany({ category: 'verification-document' }, { $set: { status: 'approved' } });
  const link = (await admin.get(route(ids.kofiApplication, 'documents/id-front')).expect(200).expect('Cache-Control', 'no-store')).body;
  assert.equal(link.url, 'https://api.example.test/download?signed=1');
  const history = (await SellerApplication.findById(ids.kofiApplication).lean())!.history;
  assert.equal(history.at(-1)?.action, 'document-viewed');
  assert.equal(history.at(-1)?.actorEmail, rootLogin.email);
});

test('requesting changes unlocks only the flagged sections, and the corrected application returns to review', async () => {
  await admin.post(route(ids.kofiApplication, 'start-review')).set(headers).expect(200);
  // Starting the review again changes nothing.
  assert.equal((await admin.post(route(ids.kofiApplication, 'start-review')).set(headers).expect(200)).body.application.status, 'under_review');
  await admin.post(route(ids.kofiApplication, 'request-changes')).set(headers).send({ sections: [], message: 'Please fix things' }).expect(400);
  await admin.post(route(ids.kofiApplication, 'request-changes')).set(headers).send({ sections: ['location'], message: 'Short' }).expect(400);
  await admin.post(route(ids.kofiApplication, 'request-changes')).set(headers).send({ sections: ['location', 'payments'], message: 'Please fix the address' }).expect(400);
  const requested = (await admin.post(route(ids.kofiApplication, 'request-changes')).set(headers)
    .send({ sections: ['location'], message: 'Please add the GhanaPost GPS address of your farm gate.' }).expect(200)).body.application;
  assert.equal(requested.status, 'changes_requested');
  await admin.post(route(ids.kofiApplication, 'approve')).set(headers).expect(409);
  await until(() => outbox.some((message) => /Action needed/.test(message.subject)));
  const notice = outbox.find((message) => /Action needed/.test(message.subject))!;
  assert.match(notice.text, /- Business address and contact/);
  assert.match(notice.text, /GhanaPost GPS address of your farm gate/);

  const view = (await kofi.get('/api/vendors/application').expect(200)).body.application;
  assert.deepEqual(view.editableSections, ['location']);
  assert.equal(view.changeRequest.message, 'Please add the GhanaPost GPS address of your farm gate.');
  await save(kofi, 'business', sectionData().business).expect(409);
  await kofi.post('/api/vendors/application/logo').set(headers).attach('image', png, { filename: 'logo.png', contentType: 'image/png' }).expect(409);
  await save(kofi, 'location', { ...sectionData().location, digitalAddress: 'VH-0999-1234' }).expect(200);
  const resubmitted = (await kofi.post('/api/vendors/application/submit').set(headers).expect(200)).body.application;
  assert.equal(resubmitted.status, 'pending');
  assert.equal(resubmitted.changeRequest, null);
  assert.deepEqual(resubmitted.history.map((item: { action: string }) => item.action), ['submitted', 'review-started', 'changes-requested', 'resubmitted']);
  await until(() => outbox.some((message) => /updated GreenFarm seller application/.test(message.subject)));
});

test('rejection needs a reason, frees the shop address and can be reopened', async () => {
  await admin.post(route(ids.esiApplication, 'reject')).set(headers).send({ reason: '' }).expect(400);
  const rejected = (await admin.post(route(ids.esiApplication, 'reject')).set(headers).send({ reason: 'We could not verify the ID you uploaded.' }).expect(200)).body.application;
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.decision.reason, 'We could not verify the ID you uploaded.');
  assert.equal((await SellerApplication.findById(ids.esiApplication).lean())?.slugClaim, undefined);
  await until(() => outbox.some((message) => message.to === 'esi@example.test' && /seller application for Esi Orchards/.test(message.subject)));
  const status = (await esi.get('/api/vendors/application').expect(200)).body.application;
  assert.equal(status.decision.reason, 'We could not verify the ID you uploaded.');
  await save(esi, 'verification', sectionData().verification).expect(409);
  await admin.post(route(ids.esiApplication, 'approve')).set(headers).expect(409);
  const reopened = (await admin.post(route(ids.esiApplication, 'reopen')).set(headers).expect(200)).body.application;
  assert.equal(reopened.status, 'under_review');
  assert.equal((await SellerApplication.findById(ids.esiApplication).lean())?.slugClaim, 'esi-orchards');
});

test('a failed approval leaves nothing behind', async (t) => {
  const failure = t.mock.method(Notification, 'create', async () => { throw new Error('Test notice failure'); });
  try { await admin.post(route(ids.kofiApplication, 'approve')).set(headers).expect(500); } finally { failure.mock.restore(); }
  assert.equal(await Vendor.exists({ slug: 'volta-greens' }), null);
  assert.equal(await VendorMembership.countDocuments({ userId: ids.kofi }), 0);
  assert.equal((await SellerApplication.findById(ids.kofiApplication).lean())?.status, 'pending');
});

test('approval creates the vendor and owner once, emails afterwards and opens the dashboard at once', async () => {
  const slug = 'volta-greens';
  await kofi.get(`/api/vendors/${slug}/products`).expect(404);
  const attempts = await Promise.all([1, 2].map(() => admin.post(route(ids.kofiApplication, 'approve')).set(headers)));
  assert.deepEqual(attempts.map((response) => response.status), [200, 200]);
  assert.deepEqual(attempts.map((response) => response.body.alreadyApproved).sort(), [false, true]);
  assert.equal(await Vendor.countDocuments({ slug }), 1);
  const vendor = await Vendor.findOne({ slug }).select('+ownerId +registrationEmail +administration +applicationId +brandAssets').lean();
  assert.equal(String(vendor?.ownerId), ids.kofi);
  assert.equal(vendor?.status, 'approved');
  assert.equal(vendor?.operationalStatus, 'active');
  assert.ok(vendor?.profileCompletedAt);
  assert.equal(vendor?.businessCategory, 'Fruit');
  assert.deepEqual(vendor?.categories, ['fruit']);
  assert.equal(vendor?.businessType, 'sole_proprietorship');
  assert.equal(vendor?.location, 'Ho, Volta');
  assert.equal(vendor?.administration?.digitalAddress, 'VH-0999-1234');
  assert.equal(vendor?.administration?.verificationStatus, 'verified');
  assert.equal(vendor?.administration?.agreements?.length, SELLER_AGREEMENTS.length);
  assert.equal(vendor?.administration?.documents?.[0]?.kind, 'id-front');
  assert.equal(String(vendor?.applicationId), ids.kofiApplication);
  assert.equal(await VendorMembership.countDocuments({ vendorId: vendor!._id, userId: ids.kofi, role: 'owner', active: true }), 1);
  assert.equal(await VendorActivity.countDocuments({ vendorId: vendor!._id, action: 'created', status: 'approved' }), 1);
  const application = await SellerApplication.findById(ids.kofiApplication).lean();
  assert.equal(application?.status, 'approved');
  assert.equal(String(application?.vendorId), String(vendor!._id));
  assert.equal(application?.decision?.decidedByEmail, rootLogin.email);
  assert.equal(application?.slugClaim, undefined);
  assert.equal(await Notification.countDocuments({ recipient: ids.kofi, title: 'Your seller application has been approved' }), 1);

  await until(() => outbox.some((message) => message.subject === 'Your GreenFarm Seller Application Has Been Approved'));
  const approved = outbox.filter((message) => message.subject === 'Your GreenFarm Seller Application Has Been Approved');
  assert.equal(approved.length, 1, 'one email, even though approval was clicked twice');
  assert.match(approved[0]!.text, /^Hi kofi,\n\nYour GreenFarm seller application for Volta Greens has been successfully reviewed and approved\./);
  assert.match(approved[0]!.text, /Welcome to GreenFarm!/);
  assert.match(approved[0]!.text, /Access Seller Dashboard: https:\/\/shop\.greenfarm\.test\/seller\/volta-greens/);
  assert.match(approved[0]!.html, /Congratulations!/);

  // No further onboarding: the seller's workspace works straight away.
  await kofi.get(`/api/vendors/${slug}/products`).expect(200);
  const mine = (await kofi.get('/api/vendors/mine').expect(200)).body.vendors;
  assert.equal(mine[0].slug, slug);
  assert.ok(mine[0].profileCompletedAt);
  const status = (await kofi.get('/api/vendors/application').expect(200)).body.application;
  assert.deepEqual(status.vendor, { slug, name: 'Volta Greens' });
  // Approved is final.
  await admin.post(route(ids.kofiApplication, 'reject')).set(headers).send({ reason: 'Changed our mind about this one' }).expect(409);
  // A pending applicant still can't reach any seller workspace.
  await esi.get('/api/vendors/esi-orchards/products').expect(404);
});

test('counts follow the decisions', async () => {
  const { counts } = (await admin.get('/api/admin/seller-applications').expect(200)).body;
  assert.deepEqual(counts, { pending: 0, under_review: 1, changes_requested: 0, approved: 1, rejected: 0, total: 2 });
});
